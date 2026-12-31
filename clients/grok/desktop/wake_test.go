package desktop

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/clients/agentio"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// listing は、会話の一覧の代わり（会話の id → 項目。id を名指されたら、その会話だけを答える）
func listing(sessions map[string]map[string]any) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			ID string `json:"sessionId"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		all := []any{}
		for id, s := range sessions {
			if body.ID == "" || body.ID == id {
				one := map[string]any{"sessionId": id, "status": sessionIdle, "requestedModel": map[string]any{"modelId": "grok-4.7"}}
				for k, v := range s {
					one[k] = v
				}
				all = append(all, one)
			}
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"sessions": all})
	}
}

func refuseWith(status int, body string) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}
}

func TestWakesDeliver(t *testing.T) {
	t.Parallel()
	open := map[string]map[string]any{"C": {"lastEventId": "7", "workspace": map[string]any{"workspacePaths": []string{"/work"}}}}
	unknown, busy := refuseWith(http.StatusNotFound, ""), refuseWith(http.StatusServiceUnavailable, `{"code":"unavailable"}`)
	for _, c := range []struct {
		name         string
		list, refuse http.HandlerFunc
		want         agentio.Result
		held         bool
		sent         int
		closed       []bool // Closed に渡った unsupported
	}{
		{"open", listing(open), nil, agentio.Woken, false, 1, nil},
		{"not opened", listing(map[string]map[string]any{"C": {}}), nil, "", true, 0, nil},
		{"no such conversation", listing(nil), nil, agentio.Absent, false, 0, nil},
		{"no answer for now", busy, nil, agentio.Failed, false, 0, nil},
		{"the list is an unknown call", unknown, nil, agentio.Failed, false, 0, []bool{true}},
		{"sending fails for now", listing(open), busy, agentio.Failed, false, 0, nil},
		{"sending is an unknown call", listing(open), unknown, agentio.Failed, false, 0, []bool{true}},
		{"in a turn", listing(map[string]map[string]any{"C": {"lastEventId": "7", "status": sessionRunning}}), nil, agentio.Failed, false, 0, nil},
		{"a turn waits to start", listing(map[string]map[string]any{"C": {"lastEventId": "7", "queuedTurnIds": []string{"T"}}}), nil, agentio.Failed, false, 0, nil},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			f := &fakeDaemon{list: c.list, refuse: c.refuse}
			var closed []bool
			var folders []string
			k := &Wakes{
				Daemon:   f.serve(t),
				Decorate: func(in []string) TurnDecoration { folders = in; return TurnDecoration{"mark": true} },
				Failing:  func(error) {},
				Closed:   func(unsupported bool, _ error) { closed = append(closed, unsupported) },
			}
			for range 2 { // 使えないと分かっても、伝えるのは 1 度だけ
				if got, held := k.Deliver(aiwire.WakeOut{Line: 1, ID: "2", Session: "C"}); got != c.want || held != c.held {
					t.Fatalf("Deliver = %q, held %v", got, held)
				}
			}
			if len(f.sent) != 2*c.sent || !slices.Equal(closed, c.closed) || k.Done() != (len(c.closed) > 0) {
				t.Fatalf("sent %d, closed %v, done %v", len(f.sent), closed, k.Done())
			}
			if c.sent == 0 {
				return
			}
			got := f.sent[0]
			message := got["action"].(map[string]any)["userMessageAction"].(map[string]any)["userMessage"].(map[string]any)
			_, emptied := got["baseHistory"]
			if got["sessionId"] != "C" || message["text"] != aiwire.WakeCallText || emptied || got["requestedModel"] == nil ||
				got["turnOptions"].(map[string]any)["hostFiresTurnHooks"] != true ||
				got["requestContextDecoration"].(map[string]any)["mark"] != true || !slices.Equal(folders, []string{"/work"}) {
				t.Errorf("sent %v (folders %v)", got, folders)
			}
		})
	}
}

// 開かれていない会話の知らせは預け、開かれたら、届くまで流し直しを頼む。しまった会話は、開いている会話に入れない
func TestWakesHoldUntilOpened(t *testing.T) {
	t.Parallel()
	c := map[string]any{}
	f := &fakeDaemon{list: listing(map[string]map[string]any{"C": c, "D": {"lastEventId": "3"}, "E": {"lastEventId": "0"},
		"F": {"lastEventId": "3", "marks": map[string]any{"isArchived": true}}})}
	var again []string
	lost := true
	k := &Wakes{Daemon: f.serve(t), Again: func(w aiwire.WakeOut) error {
		again = append(again, w.ID)
		if lost {
			return errors.New("matomezu is not running")
		}
		return nil
	}}
	if _, held := k.Deliver(aiwire.WakeOut{Line: 1, ID: "5", Session: "C"}); !held {
		t.Fatal("not held")
	}
	if got := k.LookOpened(); !slices.Equal(got, []string{"D"}) || again != nil {
		t.Fatalf("before: open %v, again %v", got, again)
	}
	c["lastEventId"] = "1"
	for i, want := range [][]string{{"5"}, {"5", "5"}, {"5", "5"}} {
		if got := k.LookOpened(); !slices.Equal(got, []string{"C", "D"}) || !slices.Equal(again, want) {
			t.Fatalf("after %d: open %v, again %v", i, got, again)
		}
		lost = false
	}
}

// 失敗が続いたら、アプリに頼むのをやめる（1 度うまくいけば数え直す。短い間に重なった失敗ではやめない）
func TestWakesCloseWhenFailuresGoOn(t *testing.T) {
	t.Parallel()
	bad, start := errors.New("no answer"), time.Now()
	type step struct {
		after time.Duration
		err   error
	}
	for _, c := range []struct {
		name  string
		steps []step
		told  int
		done  bool
	}{
		{"many at once", []step{{0, bad}, {1, bad}, {2, bad}, {failMost - 1, bad}}, 1, false},
		{"long but few", []step{{0, bad}, {failMost, bad}}, 1, false},
		{"going on", []step{{0, bad}, {1, bad}, {failMost, bad}, {failMost + 1, bad}}, 1, true},
		{"one success between", []step{{0, bad}, {1, bad}, {2, nil}, {failMost, bad}, {failMost + 1, bad}, {failMost + 2, bad}}, 2, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			told, closed := 0, 0
			k := &Wakes{Failing: func(error) { told++ }, Closed: func(unsupported bool, _ error) {
				if closed++; unsupported {
					t.Error("closed as unsupported")
				}
			}}
			for _, s := range c.steps {
				k.count(&k.sendFails, s.err, start.Add(s.after))
			}
			if told != c.told || k.Done() != c.done || (closed == 1) != c.done {
				t.Errorf("told %d times, done %v, closed %d times", told, k.Done(), closed)
			}
		})
	}
}

// 会話の読み取りの失敗は、会話を読めれば数え直す。起こす頼みの失敗は、間に起こさずに終わった回があっても、起こせるまで数え続ける
func TestWakesDeliverCountsAgain(t *testing.T) {
	t.Parallel()
	busy := refuseWith(http.StatusServiceUnavailable, `{"code":"unavailable"}`)
	open := listing(map[string]map[string]any{"C": {"lastEventId": "7"}})
	running := listing(map[string]map[string]any{"C": {"lastEventId": "7", "status": sessionRunning}})
	for _, c := range []struct {
		name         string
		look, send   int // 前から続いている失敗の数
		refuse       http.HandlerFunc
		between, now http.HandlerFunc
		done         bool
	}{
		{"read between", failTries - 1, 0, nil, running, busy, false},
		{"no such conversation between", failTries - 1, 0, nil, listing(nil), busy, false},
		{"reading goes on failing", failTries - 2, 0, nil, busy, busy, true},
		{"waking goes on failing around a turn", 0, failTries - 1, busy, running, open, true},
		{"woken between", 0, failTries - 1, nil, open, busy, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			f := &fakeDaemon{list: c.between, refuse: c.refuse}
			since := time.Now().Add(-failMost)
			k := &Wakes{
				Daemon:    f.serve(t),
				Decorate:  func([]string) TurnDecoration { return nil },
				Failing:   func(error) {},
				Closed:    func(bool, error) {},
				lookFails: failing{since: since, times: c.look},
				sendFails: failing{since: since, times: c.send},
			}
			w := aiwire.WakeOut{Line: 1, ID: "2", Session: "C"}
			k.Deliver(w)
			if k.Done() {
				t.Fatal("done too early")
			}
			f.list = c.now
			k.Deliver(w)
			if k.Done() != c.done {
				t.Errorf("done %v", k.Done())
			}
		})
	}
}

func TestWakesOn(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		system, version string
		want            bool
	}{
		{"windows", "3.36.16", true}, {"windows", "3.36.4", false}, {"darwin", "3.36.4", true}, {"darwin", "3.35.9", false},
		{"linux", "3.36.19", false}, {"windows", "", false},
	} {
		if got := provenWakes.has(c.system, c.version); got != c.want {
			t.Errorf("%s %s: %v", c.system, c.version, got)
		}
	}
}

func TestWakeNote(t *testing.T) {
	t.Parallel()
	home := t.TempDir()
	version := func(v string) {
		if err := os.MkdirAll(appDir(home), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(appDir(home), "daemon.json"), []byte(`{"cursorVersion":"`+v+`"}`), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	r := WakeNote{File: filepath.Join(t.TempDir(), "wake.json"), Home: home}
	alive := func(pid string) bool { return pid == "42" }
	waking := func(want bool, when string) {
		t.Helper()
		if since, got := r.Waking(alive); got != want || got && time.Since(since) > time.Minute {
			t.Errorf("%s: waking = %v since %v", when, got, since)
		}
	}
	ready := func(want bool, when string) {
		t.Helper()
		if r.readyOn("windows") != want {
			t.Errorf("%s: ready = %v", when, !want)
		}
	}
	version("99.0.0")
	waking(false, "with no note")
	ready(true, "a new version")
	_ = r.Open("7")
	waking(false, "after the process is gone")
	_ = r.Open("42")
	waking(true, "open")
	_ = r.Close("7", false)
	waking(true, "after an older process closed")
	_ = r.Close("42", false)
	waking(false, "closed")
	ready(true, "after the app was lost")
	_ = r.Close("42", true)
	ready(false, "a version that does not know the call")
	version("99.0.1")
	ready(true, "the next version")
}

func TestWakeDecoration(t *testing.T) {
	t.Parallel()
	home, appData, plain, ruled := t.TempDir(), t.TempDir(), t.TempDir(), t.TempDir()
	for path, text := range map[string]string{
		filepath.Join(appData, "Cursor", "molten", "run-modes.json"):      `{"mode":"smart_auto"}`,
		filepath.Join(appData, "Cursor", "molten", "hosted-account.json"): `{"teamIds":[]}`,
		filepath.Join(ruled, ".cursor", "permissions.json"):               `{}`,
	} {
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	for _, c := range []struct {
		name    string
		folders []string
		want    bool
	}{
		{"a plain folder", []string{plain}, true},
		{"a permissions file in one of them", []string{plain, ruled}, true}, {"a folder that cannot be read here", []string{"vscode-remote://ssh/x"}, false},
	} {
		if got := WakeDecoration(home, appData, c.folders); (got != nil) != c.want {
			t.Errorf("%s: %v", c.name, got)
		}
	}
}
