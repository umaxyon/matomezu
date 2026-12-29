package desktop

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"testing"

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
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			f := &fakeDaemon{list: c.list, refuse: c.refuse}
			var closed []bool
			var folders []string
			k := &Wakes{
				Daemon:   f.serve(t),
				Decorate: func(in []string) TurnDecoration { folders = in; return TurnDecoration{"mark": true} },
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

// 起こしたターンがまだ並んでいる間は、同じ会話を重ねて起こさない
func TestWakesDoNotPileUp(t *testing.T) {
	t.Parallel()
	session := map[string]any{"lastEventId": "7"}
	f := &fakeDaemon{list: listing(map[string]map[string]any{"C": session})}
	k := &Wakes{Daemon: f.serve(t), Decorate: func([]string) TurnDecoration { return nil }}
	for i, queued := range [][]string{nil, {"T"}, {"O"}} {
		session["queuedTurnIds"] = queued
		if got, _ := k.Deliver(aiwire.WakeOut{Session: "C"}); got != agentio.Woken {
			t.Fatalf("%d: %q", i, got)
		}
	}
	if len(f.sent) != 2 {
		t.Fatalf("sent %d times, want 2", len(f.sent))
	}
	if _, has := f.sent[0]["requestContextDecoration"]; has {
		t.Error("an empty decoration was sent")
	}
}

// 開かれていない会話の知らせは預け、開かれたら 1 度だけ流し直させる
func TestWakesHoldUntilOpened(t *testing.T) {
	t.Parallel()
	c := map[string]any{}
	f := &fakeDaemon{list: listing(map[string]map[string]any{"C": c, "D": {"lastEventId": "3"}, "E": {"lastEventId": "0"}})}
	var again []string
	k := &Wakes{Daemon: f.serve(t), Again: func(w aiwire.WakeOut) { again = append(again, w.ID) }}
	hold := func(id string) {
		t.Helper()
		if _, held := k.Deliver(aiwire.WakeOut{Line: 1, ID: id, Session: "C"}); !held {
			t.Fatal("not held")
		}
	}
	hold("5")
	if got := k.Opened(); !slices.Equal(got, []string{"D"}) || again != nil {
		t.Fatalf("before: open %v, again %v", got, again)
	}
	c["lastEventId"] = "1"
	for range 2 {
		if got := k.Opened(); !slices.Equal(got, []string{"C", "D"}) || !slices.Equal(again, []string{"5"}) {
			t.Fatalf("after: open %v, again %v", got, again)
		}
	}
	delete(c, "lastEventId")
	hold("6")
	k.Connected() // つなぎ直したら、常駐が流し直す
	c["lastEventId"] = "1"
	if k.Opened(); !slices.Equal(again, []string{"5"}) {
		t.Errorf("after reconnecting: again %v", again)
	}
}

func TestWakesCloseWhenTheAppIsLost(t *testing.T) {
	t.Parallel()
	down := true
	f := &fakeDaemon{list: func(w http.ResponseWriter, r *http.Request) {
		if down {
			refuseWith(http.StatusServiceUnavailable, "")(w, r)
			return
		}
		listing(nil)(w, r)
	}}
	var closed []bool
	k := &Wakes{Daemon: f.serve(t), Closed: func(unsupported bool, _ error) { closed = append(closed, unsupported) }}
	look := func(times int) {
		for range times {
			k.Opened()
		}
	}
	look(wakeLost - 1)
	down = false
	look(1) // 1 度届けば、数え直す
	down = true
	look(wakeLost - 1)
	if k.Done() {
		t.Fatal("closed too early")
	}
	if look(1); !k.Done() || !slices.Equal(closed, []bool{false}) {
		t.Fatalf("done %v, closed %v", k.Done(), closed)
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
		if got := wakesOn(c.system, c.version); got != c.want {
			t.Errorf("%s %s: %v", c.system, c.version, got)
		}
	}
}

func TestWakeRoute(t *testing.T) {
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
	r := WakeRoute{File: filepath.Join(t.TempDir(), "wake.json"), Home: home}
	alive := func(pid string) bool { return pid == "42" }
	running := func(want bool, when string) {
		t.Helper()
		if r.Running(alive) != want {
			t.Errorf("%s: running = %v", when, !want)
		}
	}
	version("99.0.0")
	running(false, "with no note")
	if r.Ready() != WakeProven() {
		t.Error("a new version is not ready")
	}
	_ = r.Open("42")
	running(true, "open")
	_ = r.Open("7")
	running(false, "after the process is gone")
	_ = r.Open("42")
	_ = r.Close(false)
	running(false, "closed")
	if r.Ready() != WakeProven() {
		t.Error("not ready again after the app was lost")
	}
	_ = r.Close(true)
	if r.Ready() {
		t.Error("ready for a version that does not know the call")
	}
	version("99.0.1")
	if r.Ready() != WakeProven() {
		t.Error("not ready for the next version")
	}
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
		{"no folder", nil, true}, {"a plain folder", []string{plain}, true},
		{"a permissions file in one of them", []string{plain, ruled}, false}, {"a folder that cannot be read here", []string{"vscode-remote://ssh/x"}, false},
	} {
		if got := WakeDecoration(home, appData, c.folders); (got != nil) != c.want {
			t.Errorf("%s: %v", c.name, got)
		}
	}
}

func TestMoltenDir(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ system, home, appData, want string }{
		{"windows", "h", "a", filepath.Join("a", "Cursor", "molten")},
		{"windows", "h", "", ""},
		{"darwin", "h", "", filepath.Join("h", "Library", "Application Support", "Cursor", "molten")},
		{"linux", "h", "", ""},
		{"darwin", "", "", ""},
	} {
		if got := moltenDir(c.system, c.home, c.appData); got != c.want {
			t.Errorf("%+v: %q", c, got)
		}
	}
}
