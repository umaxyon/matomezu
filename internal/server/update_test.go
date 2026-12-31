package server

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"path/filepath"
	"reflect"
	"slices"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/storage"
)

// fakeLatest は、答え latest・newer・err を返し、呼ばれた数を数える口
func fakeLatest(latest string, newer bool, err error) (LatestFunc, *int) {
	calls := 0
	return func(context.Context) (string, bool, error) {
		calls++
		return latest, newer, err
	}, &calls
}

func TestCheckUpdateTellsTheWindows(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	latest, _ := fakeLatest("1.1.0", true, nil)
	h.SetUpdateCheck("1.0.0", latest)
	if s := h.UpdateStatus(); s.State != UpdateUnchecked || s.Version != "1.0.0" {
		t.Fatalf("before = %+v", s)
	}
	w := h.Join("")
	<-w.ch // hello
	s, _ := h.CheckUpdate(context.Background())
	if s.State != UpdateNewer || s.Latest != "1.1.0" || s.CheckedAt == "" {
		t.Fatalf("after = %+v", s)
	}
	e := <-w.ch
	var told UpdateStatus
	if err := json.Unmarshal(e.data, &told); e.name != "update-status" || err != nil || !reflect.DeepEqual(told, s) {
		t.Fatalf("told %s %s", e.name, e.data)
	}
}

// 更新の様子の知らせは、窓の出入りと重なっても窓の並びを h.mu で守る（go test -race で留める）
func TestUpdateStatusIsToldUnderTheLockWhileWindowsComeAndGo(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	latest, _ := fakeLatest("1.1.0", true, nil)
	h.SetUpdateCheck("1.0.0", latest)
	done := make(chan struct{})
	go func() {
		defer close(done)
		for range 200 {
			h.Leave(h.Join("").conn)
		}
	}()
	for range 200 {
		h.CheckUpdate(context.Background())
	}
	<-done
}

// 聞けなかった確かめは、頼んだかによらず前の結果（新しい版）を残す。利用者が頼んだときだけ誤りを返す
func TestAFailedCheckKeepsTheLastResult(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	ok, _ := fakeLatest("1.1.0", true, nil)
	h.SetUpdateCheck("1.0.0", ok)
	h.CheckUpdate(context.Background())
	failing, _ := fakeLatest("", false, errors.New("offline"))
	h.latest = failing
	h.CheckUpdateIfOn(context.Background())
	if s := h.UpdateStatus(); s.State != UpdateNewer {
		t.Fatalf("the server's own check that failed changed the state: %+v", s)
	}
	if s, err := h.CheckUpdate(context.Background()); err == nil || s.State != UpdateNewer || s.Latest != "1.1.0" {
		t.Fatalf("the user's check that failed = %+v, %v", s, err)
	}
}

func TestTheServerChecksOnlyWhenTheSettingAllowsAndNotForDevBuilds(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	latest, calls := fakeLatest("1.0.0", false, nil)
	h.SetUpdateCheck("1.0.0", latest)
	h.CheckUpdateIfOn(context.Background())
	if *calls != 1 {
		t.Fatalf("checked %d times with the default setting", *calls)
	}
	if out, err := h.Perform(performOne("@matomezu/base:settings-set", json.RawMessage(`{"values":{"@matomezu/base:update-check":false}}`), nil)); err != nil || !out.OK {
		t.Fatalf("settings-set = %+v, %v", out, err)
	}
	h.CheckUpdateIfOn(context.Background())
	if *calls != 1 {
		t.Fatal("checked after the user turned it off")
	}
	h.CheckUpdate(context.Background())
	if *calls != 2 {
		t.Fatal("did not check when the user asked")
	}
	h.SetUpdateCheck("dev", nil)
	if s, _ := h.CheckUpdate(context.Background()); s.State != UpdateDev {
		t.Fatalf("dev = %+v", s)
	}
}

// waitRun は、画面から版を上げる様子が want になるまで待つ
func waitRun(t *testing.T, w <-chan event, want string) UpdateStatus {
	t.Helper()
	for {
		select {
		case e := <-w:
			var s UpdateStatus
			if e.name == "update-status" && json.Unmarshal(e.data, &s) == nil && s.Run == want {
				return s
			}
		case <-time.After(5 * time.Second):
			t.Fatalf("the windows were not told %q", want)
		}
	}
}

// 口が無い・新しい版が無いと上げず、上げている間は重ねて上げない。上げられなければ failed を知らせ、もう一度上げられる
func TestRunUpdateTellsTheWindowsAndRunsOnce(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	latest, _ := fakeLatest("1.1.0", true, nil)
	h.SetUpdateCheck("1.0.0", latest)
	h.CheckUpdate(context.Background())
	if h.RunUpdate() {
		t.Fatal("ran without a way to update")
	}
	end := make(chan error)
	h.SetUpdateRun(UpdateRun{Run: func() error { return <-end }, Log: func() (string, error) { return "npm error", nil }})
	w := h.Join("")
	if !h.RunUpdate() || h.RunUpdate() {
		t.Fatal("an update runs once at a time")
	}
	waitRun(t, w.ch, UpdateRunRunning)
	end <- errors.New("npm failed")
	waitRun(t, w.ch, UpdateRunFailed)
	if log, err := h.UpdateLog(); log != "npm error" || err != nil {
		t.Fatalf("log = %q, %v", log, err)
	}
	// 誤り無く終わっても、この常駐が動いたままで新しい版があるなら、上がっていない
	if !h.RunUpdate() {
		t.Fatal("cannot run again after a failure")
	}
	end <- nil
	waitRun(t, w.ch, UpdateRunFailed)
}

// 新しい版で立った常駐は、update が伝えた失敗を窓に出し、最新でももう一度上げられる。update が全部できれば消える
func TestAFailureToldAfterTheRestart(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	latest, _ := fakeLatest("1.1.0", false, nil)
	h.SetUpdateCheck("1.1.0", latest)
	h.CheckUpdate(context.Background())
	h.NoteUpdateEnded(true)
	if s := h.UpdateStatus(); s.Run != "" {
		t.Fatalf("without a way to update = %+v", s)
	}
	end := make(chan error)
	h.SetUpdateRun(UpdateRun{Run: func() error { return <-end }, Log: func() (string, error) { return "", nil }})
	w := h.Join("")
	h.NoteUpdateEnded(true)
	waitRun(t, w.ch, UpdateRunFailed)
	h.NoteUpdateEnded(false)
	waitRun(t, w.ch, UpdateRunReady)
	h.NoteUpdateEnded(true)
	if !h.RunUpdate() {
		t.Fatal("cannot run again after a failure")
	}
	h.NoteUpdateEnded(true)
	if s := h.UpdateStatus(); s.Run != UpdateRunRunning {
		t.Fatalf("while running = %+v", s)
	}
	end <- nil
	waitRun(t, w.ch, UpdateRunReady)
}

func TestRunUpdateNeedsANewerVersion(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	latest, _ := fakeLatest("1.0.0", false, nil)
	h.SetUpdateCheck("1.0.0", latest)
	h.SetUpdateRun(UpdateRun{Run: func() error { return nil }, Log: func() (string, error) { return "", nil }})
	h.CheckUpdate(context.Background())
	if h.RunUpdate() {
		t.Fatal("ran without a newer version")
	}
}

// 止まったフックは、同じ所の同じ AI のプログラムのフックが動くか、コマンドが動いたと知らせるまで、更新の様子に出る（もう一方の OS のフックでは消えない）
func TestStoppedHooksAreShownUntilTheyRun(t *testing.T) {
	t.Parallel()
	store, err := storage.OpenSQLite(filepath.Join(t.TempDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { store.Close() })
	s, hub := newServerOn(t, Options{Panes: NewPaneTabs()}, store)
	of := aiwire.HooksOf{Program: "codex", Space: "here"}
	tell := func(path string, body any) {
		t.Helper()
		b, _ := json.Marshal(body)
		if code, out := send(t, http.MethodPost, s.URL+"/"+path, string(b), map[string]string{"Authorization": "Bearer secret"}); code != http.StatusOK {
			t.Fatalf("%s = %d %s", path, code, out)
		}
	}
	talked := func(hooks *aiwire.HooksOf) {
		t.Helper()
		tell(aiwire.TalkedPath, aiwire.TalkedRequest{TalkedSession: aiwire.TalkedSession{TalkedCandidates: aiwire.TalkedCandidates{SessionID: "S"}}, Hooks: hooks})
	}
	want := func(step string, programs ...string) {
		t.Helper()
		if got := hub.UpdateStatus().HooksStopped; !slices.Equal(got, programs) {
			t.Fatalf("%s: stopped = %v, want %v", step, got, programs)
		}
	}
	tell(aiwire.UpdateHooksPath, aiwire.HooksState{HooksOf: of, Stopped: true})
	want("told", "codex")
	talked(nil)
	talked(&aiwire.HooksOf{Program: "codex", Space: "there"})
	want("other hooks ran", "codex")
	talked(&of)
	want("the hooks ran")
	tell(aiwire.UpdateHooksPath, aiwire.HooksState{HooksOf: of, Stopped: true})
	tell(aiwire.UpdateHooksPath, aiwire.HooksState{HooksOf: of})
	want("the command trusted them")
}
