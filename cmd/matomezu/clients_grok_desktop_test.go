package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/alecthomas/kong"
	"github.com/umaxyon/matomezu/clients/agenthook"
	grokdesktop "github.com/umaxyon/matomezu/clients/grok/desktop"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// testDesktopHooks は、常駐の代わりに answers（POST の path → 答え）を使う口
func testDesktopHooks(t *testing.T, answers map[string]string) desktopHooks {
	return desktopHooks{
		grokHeld: grokHeld{t.TempDir()},
		Ports: agenthook.Ports{
			Git:         liveGit(),
			Annotations: func(string) string { return "" },
			API: func(path string) agenthook.API {
				return func([]byte) ([]byte, error) {
					if a, ok := answers[path]; ok {
						return []byte(a), nil
					}
					return []byte("{}"), nil
				}
			},
		},
	}
}

func TestDesktopPromptAsksForTheWatch(t *testing.T) {
	h := testDesktopHooks(t, map[string]string{"api/ai/talked": `{"forAi":"hello from matomezu"}`, aiwire.WatchDuePath: `{"due":true}`})
	got := string(h.prompt(grokdesktop.Input{ConversationID: "C"}, nil))
	for _, want := range []string{"additional_context", "hello from matomezu", grokdesktop.WatchCommand} {
		if !strings.Contains(got, want) {
			t.Errorf("%q is missing: %s", want, got)
		}
	}
	if got := h.postTool(grokdesktop.Input{ConversationID: "C"}); !strings.Contains(string(got), grokdesktop.WatchCommand) {
		t.Errorf("after a tool: %s", got)
	}
}

func TestDesktopSubagentCallsCountAsTheParent(t *testing.T) {
	h := testDesktopHooks(t, nil)
	h.prompt(grokdesktop.Input{ConversationID: "P"}, nil)
	in := grokdesktop.ReadInput([]byte(`{"conversation_id":"S","generation_id":"P","tool_name":"MCP:view","tool_input":{"matomezu_call":{}}}`))
	if got := string(h.preTool(in)); !strings.Contains(got, `"sessionId":"P"`) || !strings.Contains(got, `"own":"S"`) {
		t.Errorf("view: %s", got)
	}
	in.ToolName = "MCP:join"
	if got := string(h.preTool(in)); !strings.Contains(got, `"deny"`) {
		t.Errorf("join: %s", got)
	}
	in.ToolInput = []byte(`{}`)
	if got := h.preTool(in); got != nil {
		t.Errorf("another MCP's join: %s", got)
	}
}

// 会話のコンパクトのあと、参加を伝える文を、次のツールのあとに 1 度だけ渡し直す
func TestDesktopCompactHandsTheJoinedTextAgain(t *testing.T) {
	h := testDesktopHooks(t, map[string]string{"api/ai/compacted": `{"text":"you joined matomezu"}`})
	api, told := h.API, ""
	h.API = func(path string) agenthook.API {
		return func(b []byte) ([]byte, error) {
			if path == "api/ai/compacted" {
				told = string(b)
			}
			return api(path)(b)
		}
	}
	in := grokdesktop.Input{ConversationID: "C"}
	if got := h.preCompact(in); got != nil {
		t.Errorf("preCompact: %s", got)
	}
	if !strings.Contains(told, `"phase":"starting"`) {
		t.Errorf("told = %s", told)
	}
	if got := string(h.postTool(in)); !strings.Contains(got, "you joined matomezu") {
		t.Errorf("after a tool: %s", got)
	}
	if got := h.postTool(in); got != nil {
		t.Errorf("given twice: %s", got)
	}
}

// 使わないならアプリの部品を外し、使うなら、名指したときだけ訊いて入れ直す
func TestAppChange(t *testing.T) {
	for name, c := range map[string]struct {
		app, had, enabled, named, yes   bool
		wantPut, wantRemoved, wantAsked bool
		wantFailed                      bool
		wantOut                         string
	}{
		"disable takes it out":           {app: true, had: true, named: true, wantRemoved: true, wantOut: "matomezu plugin enable grok"},
		"disable without the part":       {app: true, named: true},
		"enable asks and puts it back":   {app: true, enabled: true, named: true, yes: true, wantAsked: true, wantPut: true, wantOut: "what to allow"},
		"enable, answered no":            {app: true, enabled: true, named: true, wantAsked: true, wantFailed: true},
		"enable for every AI only tells": {app: true, enabled: true, yes: true, wantOut: "matomezu plugin enable grok"},
		"enable with the part there":     {app: true, had: true, enabled: true, named: true, yes: true},
		"no app":                         {enabled: true, named: true, yes: true},
	} {
		t.Run(name, func(t *testing.T) {
			put, removed, asked := false, false, false
			app := &aiApp{
				title: "the app", then: "what to allow", exists: func() bool { return c.app }, installed: func() bool { return c.had },
				install: func() error { put = true; return nil }, remove: func() (bool, error) { removed = c.had; return c.had, nil },
			}
			var out bytes.Buffer
			err := app.change(&out, c.enabled, c.named, "grok", func(string) bool { asked = true; return c.yes })
			if put != c.wantPut || removed != c.wantRemoved || asked != c.wantAsked || (err != nil) != c.wantFailed {
				t.Errorf("put %v, removed %v, asked %v, err %v", put, removed, asked, err)
			}
			if got := out.String(); (c.wantOut == "") != (got == "") || !strings.Contains(got, c.wantOut) {
				t.Errorf("out: %q", got)
			}
		})
	}
	if err := (*aiApp)(nil).change(io.Discard, true, true, "claude", nil); err != nil {
		t.Error(err)
	}
}

func TestAppTakeOutTellsItsFailure(t *testing.T) {
	broken := &aiApp{title: "the app", remove: func() (bool, error) { return false, errors.New("unreadable") }}
	if text, err := broken.takeOut(); text != "" || err == nil {
		t.Errorf("%q, %v", text, err)
	}
	if got := broken.afterRemove(); len(got) != 1 || !strings.Contains(got[0], "unreadable") {
		t.Errorf("after remove: %v", got)
	}
}

// ターンの終わり: コンテキストの量・作業名・引き継ぎの順に常駐へ伝えて訊き、続けさせないときだけリフレッシュを始めてよいと伝える。途中で止まったターンは量だけを伝える
func TestDesktopStopOrder(t *testing.T) {
	for _, c := range []struct {
		name, handoff string
		in            grokdesktop.Input
		want          []string
	}{
		{"completed", "", grokdesktop.Input{Status: "completed"}, []string{"context-use turn-ended", "work-title", "handoff-due", "refresh-ready"}},
		{"goes on", `{"text":"write the notes"}`, grokdesktop.Input{Status: "completed"}, []string{"context-use turn-ended", "work-title", "handoff-due"}},
		{"went on once", `{"text":"write the notes"}`, grokdesktop.Input{Status: "completed", LoopCount: 1}, []string{"context-use turn-ended", "work-title", "refresh-ready"}},
		{"aborted", "", grokdesktop.Input{Status: "aborted"}, []string{"context-use turn-ended"}},
	} {
		live, did := fakeGrok(t, map[string]string{aiwire.HandoffDuePath: c.handoff})
		c.in.ConversationID, c.in.Event = "C", "stop"
		live.RenameSession = func(_, _ string) {}
		desktopHooks{Ports: live.Ports, grokHeld: live.grokHeld}.stop(c.in)
		if !slices.Equal(*did, c.want) {
			t.Errorf("%s: %q, want %q", c.name, *did, c.want)
		}
	}
}

func TestDesktopStopKeepsTheTurnOnce(t *testing.T) {
	h := testDesktopHooks(t, nil)
	h.hold("C", "waiting text")
	for _, in := range []grokdesktop.Input{{Status: "aborted"}, {Status: "completed", LoopCount: 1}} {
		in.ConversationID, in.Event = "C", "stop"
		if got := h.stop(in); got != nil {
			t.Errorf("%+v: %s", in, got)
		}
	}
	if got := string(h.stop(grokdesktop.Input{ConversationID: "C", Event: "stop", Status: "completed"})); !strings.Contains(got, "waiting text") {
		t.Errorf("completed: %s", got)
	}
}

// 続けさせずに終わるターンだけ、watch が会話のコンパクトを始めてよいと伝える
func TestDesktopStopTellsReady(t *testing.T) {
	for _, c := range []struct {
		name string
		held string
		in   grokdesktop.Input
		want int
	}{
		{"completed", "", grokdesktop.Input{Status: "completed"}, 1},
		{"kept once", "", grokdesktop.Input{Status: "completed", LoopCount: 1}, 1},
		{"goes on", "waiting text", grokdesktop.Input{Status: "completed"}, 0},
		{"aborted", "", grokdesktop.Input{Status: "aborted"}, 0},
	} {
		h := testDesktopHooks(t, nil)
		api, ready := h.API, 0
		h.API = func(path string) agenthook.API {
			if path == aiwire.RefreshReadyPath {
				return func([]byte) ([]byte, error) { ready++; return nil, nil }
			}
			return api(path)
		}
		if c.held != "" {
			h.hold("C", c.held)
		}
		c.in.ConversationID, c.in.Event = "C", "stop"
		h.stop(c.in)
		if ready != c.want {
			t.Errorf("%s: ready %d times, want %d", c.name, ready, c.want)
		}
	}
}

// 失敗の種類ごとの結果と、呼び出しを知らない daemon では、そのやり方の名乗りだけを下ろしてつなぎ直すこと
func TestDesktopRefresher(t *testing.T) {
	t.Setenv("MATOMEZU_HOME", t.TempDir())
	both := []grokdesktop.Refresh{grokdesktop.RefreshClear, grokdesktop.RefreshCompact}
	for _, c := range []struct {
		name    string
		err     error
		want    refreshResult
		refused bool
	}{
		{"done", nil, refreshDone, false},
		{"cut short", grokdesktop.ErrShortened, refreshShortened, false},
		{"failed", errors.New("no"), refreshFailed, false},
		{"another message is ahead", grokdesktop.ErrOthersMessage, refreshOvertaken, false},
		{"started without clearing", fmt.Errorf("%w: it ended", grokdesktop.ErrNotCleared), refreshFailed, true},
		{"unknown conversation", &grokdesktop.DaemonError{Status: 404, Code: "not_found"}, refreshFailed, false},
		{"unknown call", &grokdesktop.DaemonError{Status: 404}, refreshFailed, true},
	} {
		for i, mode := range []string{aiwire.RefreshClear, aiwire.RefreshCompact} {
			asked := ""
			other := func(context.Context, string) error { t.Errorf("%s, %s: asked the other way", c.name, mode); return nil }
			ask := map[grokdesktop.Refresh]desktopRefresh{both[0]: other, both[1]: other}
			ask[both[i]] = func(_ context.Context, text string) error {
				asked = text
				return c.err
			}
			r := newDesktopRefresher(func(context.Context) ([]grokdesktop.Refresh, error) { return both, nil }, ask)
			if got := r.modes(); !slices.Equal(got, []string{aiwire.RefreshClear, aiwire.RefreshCompact}) {
				t.Fatalf("%s: modes = %v", c.name, got)
			}
			if got := r.do(t.Context(), aiwire.WatchRefresh{Session: "C", Mode: mode, Text: "go on"}); got != c.want || asked != "go on" {
				t.Errorf("%s, %s: %s (asked with %q), want %s", c.name, mode, got, asked, c.want)
			}
			if slices.Contains(r.modes(), mode) == c.refused || len(r.modes()) == 0 || (len(r.relink) == 1) != c.refused {
				t.Errorf("%s, %s: modes = %v, relink = %d", c.name, mode, r.modes(), len(r.relink))
			}
		}
	}
	compactOnly := map[grokdesktop.Refresh]desktopRefresh{grokdesktop.RefreshCompact: func(context.Context, string) error { return nil }}
	if got := newDesktopRefresher(func(context.Context) ([]grokdesktop.Refresh, error) { return both, nil }, compactOnly).modes(); !slices.Equal(got, []string{aiwire.RefreshCompact}) {
		t.Errorf("modes with only one way to ask = %v", got)
	}
	none := func(context.Context) ([]grokdesktop.Refresh, error) { return nil, grokdesktop.ErrNoRefresh }
	if got := newDesktopRefresher(none, nil).modes(); got != nil {
		t.Errorf("modes without the daemon = %v", got)
	}
}

// 結果は、届くまで知らせ直し、届いたらやめる
func TestTellRunning(t *testing.T) {
	for _, c := range []struct{ arrives, want int }{{1, 1}, {3, 3}, {1000, tellRunningTries}} {
		told := 0
		tellRunning(func() bool { told++; return told >= c.arrives }, 0)
		if told != c.want {
			t.Errorf("arrives at %d: told %d times, want %d", c.arrives, told, c.want)
		}
	}
}

func TestWakingDelivererEndsAfterItsMost(t *testing.T) {
	var out bytes.Buffer
	d := &wakingDeliverer{out: &out, most: 2}
	for i := range 2 {
		if d.enough() {
			t.Fatalf("enough after %d", i)
		}
		if got := d.deliver(aiwire.WakeOut{Text: "secret"}); got != aiwire.WakeWoken {
			t.Fatal(got)
		}
	}
	lines := strings.Split(strings.TrimSpace(out.String()), "\n")
	if !d.enough() || len(lines) != 2 || lines[0] != aiwire.WakeCallText || !strings.Contains(lines[1], "start it again") || strings.Contains(out.String(), "secret") {
		t.Errorf("%q", lines)
	}
}

// 初回の接続が遅れたら一度だけ案内し、つながった後は通常どおりに起こす。
func TestDesktopWatchWaiting(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var out bytes.Buffer
		d := &wakingDeliverer{out: &out, most: 2}
		d.waitForConnection()
		time.Sleep(30*time.Second - time.Nanosecond)
		synctest.Wait()
		d.mu.Lock()
		early := out.String()
		d.mu.Unlock()
		if early != "" {
			t.Fatal(early)
		}
		time.Sleep(time.Nanosecond)
		synctest.Wait()
		line := out.String()
		if !strings.HasPrefix(line, "matomezu:") || strings.Count(line, "\n") != 1 || !strings.Contains(line, grokdesktop.WatchCommand) || !strings.Contains(line, "Command Allowlist") || d.enough() {
			t.Fatal(line)
		}
		time.Sleep(2 * time.Minute)
		synctest.Wait()
		if out.String() != line {
			t.Fatal(out.String())
		}
		d.connected(context.Background(), nil)
		if d.deliver(aiwire.WakeOut{}) != aiwire.WakeWoken || !d.enough() || out.String() != line+aiwire.WakeCallText+" "+watchEndsText+"\n" {
			t.Fatal(out.String())
		}
	})
}

// 接続が済んだとき、先に知らせを受けたとき、途中で終了したときは案内しない。
func TestDesktopWatchStopsWaiting(t *testing.T) {
	for _, event := range []string{"connected", "notice", "closed"} {
		t.Run(event, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				var out bytes.Buffer
				d := &wakingDeliverer{out: &out, most: 2}
				d.waitForConnection()
				time.Sleep(time.Second)
				want := ""
				switch event {
				case "connected":
					d.connected(context.Background(), nil)
				case "notice":
					d.deliver(aiwire.WakeOut{})
					want = aiwire.WakeCallText + "\n"
				case "closed":
					d.close()
				}
				time.Sleep(time.Minute)
				synctest.Wait()
				if out.String() != want {
					t.Fatalf("got %q, want %q", out.String(), want)
				}
			})
		})
	}
}

func TestInstallWithApp(t *testing.T) {
	missing := errors.New("grok was not found")
	for _, c := range []struct {
		name                string
		terminal, app, had  bool
		installedOnly, yes  bool
		wantPut, wantFailed bool
	}{
		{name: "nothing here", wantFailed: true},
		{name: "terminal only", terminal: true},
		{name: "app only, yes", app: true, yes: true, wantPut: true},
		{name: "app only, no", app: true, wantFailed: true},
		{name: "update does not add", terminal: true, app: true, installedOnly: true, yes: true},
		{name: "update refreshes", app: true, had: true, installedOnly: true, wantPut: true},
	} {
		t.Run(c.name, func(t *testing.T) {
			put, ran := false, false
			app := &aiApp{title: "the app", exists: func() bool { return c.app }, installed: func() bool { return c.had }, install: func() error { put = true; return nil }, then: "what to allow"}
			var out bytes.Buffer
			var terminal func() error
			if c.terminal {
				terminal = func() error { ran = true; return nil }
			}
			err := installWithApp(app, terminal, missing, func() error {
				return app.put(&out, c.installedOnly, "install", func(string) bool { return c.yes })
			})
			if put != c.wantPut || ran != c.terminal || (err != nil) != c.wantFailed {
				t.Errorf("put %v, terminal %v, err %v", put, ran, err)
			}
			if told := strings.Contains(out.String(), "what to allow"); told != (c.wantPut && !c.installedOnly) {
				t.Errorf("told what to allow: %v", told)
			}
		})
	}
}

// アプリの部品の知らないフックの行は、アプリの形で、話しかけのフックにだけ直し方を渡し、終わりの値を 0 にする
func TestDesktopUnknownHookLine(t *testing.T) {
	parser, err := kong.New(&cli{}, cliOptions()...)
	if err != nil {
		t.Fatal(err)
	}
	_, call := partArgs(parser.Model, []string{"grok", "desktop", "hook", "x-future", "--y"})
	if !call.hook || !call.app || len(call.skipped) != 1 {
		t.Fatalf("%+v", call)
	}
	if m := call.mismatch("x"); m.Remove != "matomezu plugin remove grok" {
		t.Errorf("remove = %q", m.Remove)
	}
	for data, want := range map[string]string{
		`{"conversation_id":"C","hook_event_name":"beforeSubmitPrompt"}`: "additional_context",
		`{"conversation_id":"C","hook_event_name":"preToolUse"}`:         "",
	} {
		var out bytes.Buffer
		answerGrokPartFailed(&out, []byte(data), "how to fix")
		if got := out.String(); (want == "") != (got == "") || !strings.Contains(got, want) {
			t.Errorf("%s: %s", data, got)
		}
	}
}

// 作業フォルダを移して作り直された会話: 話しかけの無いまま続くので、最初のツールのフックから、記録にある自分の join の link で参加を引き継がせる。
// 移るまで頼み直し、移ったら参加を伝える文を渡して、もう頼まない。その会話のサブエージェントは、親の会話として見分ける
func TestDesktopMovedConversationAsksToBeCarried(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	transcript := filepath.Join(home, ".grok", "agent-host-daemon", "projects", "c-work", "agent-transcripts", "C", "C.jsonl")
	if err := os.MkdirAll(filepath.Dir(transcript), 0o700); err != nil {
		t.Fatal(err)
	}
	const record = `{"role":"assistant","message":{"content":[{"type":"tool_use","name":"CallDynamicTool","input":{"namespace":"plugin-matomezu-matomezu-app","toolName":"join","arguments":{"model":"Grok","link":"L1"}}}]}}
{"role":"assistant","message":{"content":[{"type":"tool_use","name":"CallDynamicTool","input":{"namespace":"another","toolName":"join","arguments":{"link":"L2"}}}]}}
{"role":"user","message":{"content":[{"type":"text","text":"\"toolName\":\"join\",\"arguments\":{\"link\":\"L3\"}"}]}}
`
	answer := `{"joined":"none"}`
	var asked []string
	h := testDesktopHooks(t, nil)
	h.API = func(path string) agenthook.API {
		return func(body []byte) ([]byte, error) {
			var ask struct {
				SessionID  string   `json:"sessionId"`
				Candidates []string `json:"candidates"`
				Moved      bool     `json:"moved"`
			}
			if path != "api/ai/talked" || json.Unmarshal(body, &ask) != nil || !ask.Moved {
				return []byte("{}"), nil
			}
			asked = append(asked, ask.SessionID+" "+strings.Join(ask.Candidates, ","))
			return []byte(answer), nil
		}
	}
	in := grokdesktop.Input{ConversationID: "C", ToolName: "Shell"}
	h.preTool(in)
	if len(asked) != 0 {
		t.Fatalf("asked before the transcript is there: %v", asked)
	}
	if err := os.WriteFile(transcript, []byte(record), 0o600); err != nil {
		t.Fatal(err)
	}
	h.preTool(in)
	if err := os.Remove(transcript); err != nil {
		t.Fatal(err)
	}
	answer = `{"joined":"held","carried":"you are still joined"}`
	if got := string(h.postTool(in)); !strings.Contains(got, "you are still joined") {
		t.Errorf("after a tool: %s", got)
	}
	h.preTool(in)
	h.preTool(grokdesktop.Input{ConversationID: "S", GenerationID: "C", ToolName: "Shell"})
	if got := strings.Join(asked, " | "); got != "C L1 | C L1" {
		t.Errorf("asked = %s", got)
	}
}

// 常駐が立っていなくても、フックは落ちずに終わる（作り直された会話の、書き留めた link があっても。link は残し、常駐が立ってから頼む）
func TestDesktopHooksWithoutServer(t *testing.T) {
	h := testDesktopHooks(t, nil)
	h.API = func(string) agenthook.API { return nil }
	links := filepath.Join(h.held, "C"+linksSuffix)
	if err := os.WriteFile(links, []byte("L1"), 0o600); err != nil {
		t.Fatal(err)
	}
	in := grokdesktop.Input{ConversationID: "C"}
	for name, run := range map[string]func() []byte{
		"session-start": func() []byte { return h.sessionStart(in) },
		"prompt":        func() []byte { return h.prompt(in, nil) },
		"pre-tool":      func() []byte { return h.preTool(in) },
		"post-tool":     func() []byte { return h.postTool(in) },
		"pre-compact":   func() []byte { return h.preCompact(in) },
		"stop":          func() []byte { return h.stop(in) },
	} {
		if got := string(run()); strings.Contains(got, "additional_context") {
			t.Errorf("%s: %s", name, got)
		}
	}
	if _, err := os.Stat(links); err != nil {
		t.Errorf("the links are gone: %v", err)
	}
}

// 作業フォルダを移すツールの前に行き先を書き留め、作り直された会話の最初のツールのフックが、前の会話を名指して参加を引き継がせる。
// 届かなければ頼み直し、移ったら参加を伝える文と watch の動かし方を渡す。利用者が同じフォルダで始めた会話と、サブエージェントは引き継がない
func TestDesktopMoveNamesTheConversationItLeft(t *testing.T) {
	answer := "{}"
	var asked []string
	h := testDesktopHooks(t, nil)
	h.API = func(path string) agenthook.API {
		return func(body []byte) ([]byte, error) {
			var ask struct {
				SessionID string `json:"sessionId"`
				Replaces  string `json:"replaces"`
				Woken     bool   `json:"woken"`
			}
			if path != "api/ai/talked" || json.Unmarshal(body, &ask) != nil || ask.Replaces == "" {
				return []byte("{}"), nil
			}
			asked = append(asked, fmt.Sprint(ask.SessionID, "<", ask.Replaces, " ", ask.Woken))
			return []byte(answer), nil
		}
	}
	h.prompt(grokdesktop.Input{ConversationID: "OLD"}, nil)
	move := grokdesktop.Input{ConversationID: "OLD", ToolName: "MCP:move_agent_to_root", ToolInput: json.RawMessage(`{"rootPath":"C:\\wk\\new"}`)}
	h.preTool(move)
	in := func(session, generation string) grokdesktop.Input {
		return grokdesktop.Input{ConversationID: session, GenerationID: generation, ToolName: "Shell", WorkspaceRoots: []string{`c:\wk\new`}}
	}
	h.prompt(in("USER", ""), nil)
	h.preTool(in("USER", ""))
	h.preTool(in("SUB", "OLD"))
	if len(asked) != 0 {
		t.Fatalf("carried into another conversation: %v", asked)
	}
	h.preTool(in("NEW", ""))
	answer = `{"joined":"held","carried":"you are still joined"}`
	h.preTool(in("NEW", ""))
	if got := string(h.postTool(in("NEW", ""))); !strings.Contains(got, "you are still joined") || !strings.Contains(got, grokdesktop.WatchCommand) {
		t.Errorf("after a tool: %s", got)
	}
	h.preTool(in("NEW", ""))
	h.preTool(in("LATER", ""))
	if got := strings.Join(asked, " | "); got != "NEW<OLD true | NEW<OLD true" {
		t.Errorf("asked = %s", got)
	}
	h.preTool(move)
	h.prompt(grokdesktop.Input{ConversationID: "OLD"}, nil)
	h.preTool(in("AFTER", ""))
	if len(asked) != 2 {
		t.Errorf("carried though the user went on in the old conversation: %v", asked)
	}
	stayed, _ := json.Marshal(grokdesktop.Moving{From: "OLD", To: `C:\wk\new`, At: time.Now().Add(-time.Minute)})
	if err := os.WriteFile(h.movingFile("OLD"), stayed, 0o600); err != nil {
		t.Fatal(err)
	}
	h.preTool(grokdesktop.Input{ConversationID: "OLD", ToolName: "Shell"})
	h.preTool(in("AFTER", ""))
	if len(asked) != 2 {
		t.Errorf("carried though the old conversation went on: %v", asked)
	}
}

// 起こす知らせの watch を動かすよう伝えるかを訊くとき、利用者が話しかけたターンの始まりだけ talked を添える
func TestDesktopWatchDueTellsWhetherTheUserTalked(t *testing.T) {
	var asked []string
	h := testDesktopHooks(t, nil)
	h.API = func(path string) agenthook.API {
		return func(body []byte) ([]byte, error) {
			if path == aiwire.WatchDuePath {
				asked = append(asked, string(body))
			}
			return []byte("{}"), nil
		}
	}
	in := grokdesktop.Input{ConversationID: "C", ToolName: "Shell"}
	h.prompt(in, nil)
	h.postTool(in)
	if got := strings.Join(asked, " "); got != `{"sessionId":"C","talked":true} {"sessionId":"C","talked":false}` {
		t.Errorf("asked = %s", got)
	}
}

func TestDesktopSessionName(t *testing.T) {
	answers := map[string]string{
		aiwire.WorkTitlePath: `{"sessionTitle":"room first","workTitle":"first room"}`,
		aiwire.TalkedPath:    `{"sessionTitle":"room next","forAi":"still delivered"}`,
	}
	h := testDesktopHooks(t, answers)
	var names []string
	h.RenameSession = func(id, title string) { names = append(names, id+" "+title) }
	join := grokdesktop.Input{ConversationID: "C", ToolName: "MCP:join"}
	h.postTool(join)
	if out := h.prompt(grokdesktop.Input{ConversationID: "C"}, nil); !strings.Contains(string(out), "still delivered") {
		t.Fatal(string(out))
	}
	h.postTool(grokdesktop.Input{ConversationID: "child", GenerationID: "C", ToolName: "MCP:join"})
	h.postTool(grokdesktop.Input{ConversationID: "C", ToolName: "Read"})
	answers[aiwire.WorkTitlePath] = `{"sessionTitle":"room done"}`
	stop := grokdesktop.Input{ConversationID: "C", Event: "stop", Status: "completed"}
	h.stop(stop)
	answers[aiwire.WorkTitlePath] = `{"sessionTitle":"","workTitle":"ignored"}`
	answers[aiwire.TalkedPath] = answers[aiwire.WorkTitlePath]
	h.postTool(join)
	h.prompt(join, nil)
	h.stop(stop)
	if !slices.Equal(names, []string{"C room first", "C room next", "C room done"}) {
		t.Fatal(names)
	}
}
