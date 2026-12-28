package main

import (
	"database/sql"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agenthook"
	grokdesktop "github.com/umaxyon/matomezu/clients/grok/desktop"
	grokprogram "github.com/umaxyon/matomezu/clients/grok/program"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// fakeGrok は、答え replies（パス → 答えの JSON）を返す作り物の常駐と matomezu run を使う口と、受けた事の並び
func fakeGrok(t *testing.T, replies map[string]string) (grokHooks, *[]string) {
	did := &[]string{}
	add := func(s string) { *did = append(*did, s) }
	return grokHooks{
		Ports: agenthook.Ports{
			API: func(path string) agenthook.API {
				return func(body []byte) ([]byte, error) {
					var b struct {
						Event string `json:"event"`
					}
					_ = json.Unmarshal(body, &b)
					add(strings.TrimSpace(strings.TrimPrefix(path, "api/ai/") + " " + b.Event))
					return []byte(replies[path]), nil
				}
			},
			Git:             liveGit(),
			Annotations:     func(string) string { return "" },
			RenameWorkspace: func(string, string) {},
			Host:            func() string { return "42" },
		},
		run: agenthook.RunPorts{
			Notify:       func(event, session, _ string) { add("run " + event + " " + session) },
			Pending:      func() bool { return false },
			RefreshModes: func() []string { return []string{aiwire.RefreshClear, aiwire.RefreshCompact} },
			ClearThen:    func(session, text string) { add("clear " + session + " " + text) },
			Compact:      func(session string) { add("compact " + session) },
		},
		grokHeld: grokHeld{t.TempDir()},
	}, did
}

func grokIn(s string) grokprogram.Input { return grokprogram.ReadInput([]byte(s)) }

// 話しかけのフックで受けた文は、次に使ったツールのあとか、使わなければターンの終わりに 1 度だけ渡す。ほかの会話には渡さない
func TestGrokHandsTheHeldText(t *testing.T) {
	const talk = `{"forAi":"from matomezu"}`
	tool := func(session string) grokprogram.Input {
		return grokIn(`{"hook_event_name":"PostToolUse","sessionId":"` + session + `","toolName":"read_file"}`)
	}
	stop := grokIn(`{"hook_event_name":"Stop","reason":"end_turn","sessionId":"A"}`)
	talked := func(h grokHooks) {
		h.prompt(grokIn(`{"hook_event_name":"UserPromptSubmit","sessionId":"A","prompt":"hi"}`), nil)
	}

	h, _ := fakeGrok(t, map[string]string{"api/ai/talked": talk})
	talked(h)
	if got := h.contextUse(tool("B")); got != nil {
		t.Errorf("another conversation got %s", got)
	}
	if got := string(h.contextUse(tool("A"))); !strings.Contains(got, `"additionalContext":"from matomezu"`) {
		t.Errorf("after a tool: %s", got)
	}
	if got := h.stop(stop); got != nil {
		t.Errorf("handed twice: %s", got)
	}

	h, did := fakeGrok(t, map[string]string{"api/ai/talked": talk})
	talked(h)
	if got := string(h.stop(stop)); !strings.Contains(got, `"decision":"block"`) || !strings.Contains(got, "from matomezu") {
		t.Errorf("at the end of the turn: %s", got)
	}
	if slices.Contains(*did, "run idle A") {
		t.Errorf("told idle while the turn goes on: %q", *did)
	}

	// 利用者が中断した・失敗した・会話を閉じる終わりでは続けさせず、次に渡せるまで持つ
	h, _ = fakeGrok(t, map[string]string{"api/ai/talked": talk})
	talked(h)
	for _, end := range []string{`"StopCancelled"`, `"StopFailure"`, `"Stop","reason":"shutdown"`, `"Stop","reason":"channel_closed"`} {
		if got := h.stop(grokIn(`{"hook_event_name":` + end + `,"sessionId":"A"}`)); got != nil {
			t.Errorf("%s: %s", end, got)
		}
	}
	if got := string(h.contextUse(tool("A"))); !strings.Contains(got, "from matomezu") {
		t.Errorf("lost by the interruption: %q", got)
	}
}

// 知らせで始まったターンだという文は、そのターンに使ったツールのあとにだけ渡す（ターンを続けさせず、次のターンへ残さない）
func TestGrokTellsAWokenTurnOnlyInTheTurn(t *testing.T) {
	woken, _ := json.Marshal(map[string]string{"forAi": aiwire.WokenText})
	prompt := grokIn(`{"hook_event_name":"UserPromptSubmit","sessionId":"A","prompt":"hi"}`)
	tool := grokIn(`{"hook_event_name":"PostToolUse","sessionId":"A","toolName":"read_file"}`)
	replies := map[string]string{"api/ai/talked": string(woken)}
	h, _ := fakeGrok(t, replies)
	h.prompt(prompt, nil)
	if got := string(h.contextUse(tool)); !strings.Contains(got, "started by a matomezu notice") {
		t.Errorf("after a tool: %q", got)
	}
	h.prompt(prompt, nil)
	if got := h.stop(grokIn(`{"hook_event_name":"Stop","reason":"end_turn","sessionId":"A"}`)); got != nil {
		t.Errorf("at the end of the turn: %s", got)
	}
	replies["api/ai/talked"] = `{}`
	h.prompt(prompt, nil)
	if got := h.contextUse(tool); got != nil {
		t.Errorf("in the next turn: %s", got)
	}
}

// 1 度に渡せる長さを超えた文は、残りを次のフックで渡す
func TestGrokHandsALongTextInParts(t *testing.T) {
	h, _ := fakeGrok(t, nil)
	long := strings.Repeat("a", grokprogram.TextMost) + "END"
	h.hold("A", long)
	first, second := h.take("A"), h.take("A")
	if first+second != long || len(first) > grokprogram.TextMost || h.take("A") != "" {
		t.Errorf("parts of %d and %d", len(first), len(second))
	}
	h.hold("../A", "x")
	if got := h.take("../A"); got != "" {
		t.Errorf("a session id outside the folder: %q", got)
	}
}

func TestGrokHooksTellMatomezuAndRun(t *testing.T) {
	cases := []struct {
		name, in string
		want     []string
	}{
		{"a tool", `{"hook_event_name":"PostToolUse","sessionId":"A","toolName":"read_file"}`, []string{"run tool A", "context-use tool-used"}},
		{"a permission", `{"hook_event_name":"Notification","notificationType":"permission_prompt","sessionId":"A"}`, []string{"run ask A", "context-use permission-asked"}},
		{"settled", `{"hook_event_name":"Notification","notificationType":"idle_prompt","sessionId":"A"}`, []string{"run idle A", "context-use turn-ended"}},
		{"another notification", `{"hook_event_name":"Notification","notificationType":"task_complete","sessionId":"A"}`, nil},
		{"compacted", `{"hook_event_name":"PostCompact","sessionId":"A"}`, []string{"run compacted A", "compacted", "context-use"}},
		{"a tool of a subagent", `{"hook_event_name":"PostToolUse","sessionId":"C","subagentType":"explore"}`, nil},
	}
	for _, c := range cases {
		h, did := fakeGrok(t, nil)
		h.contextUse(grokIn(c.in))
		if got := strings.Join(*did, "|"); got != strings.Join(c.want, "|") {
			t.Errorf("%s: %q, want %q", c.name, *did, c.want)
		}
	}
}

func TestGrokTellsTheReopenedSessionWithoutAModel(t *testing.T) {
	h, did := fakeGrok(t, nil)
	h.model(grokIn(`{"hook_event_name":"SessionStart","sessionId":"A","source":"load"}`))
	if want := []string{"run session A", "model"}; !slices.Equal(*did, want) {
		t.Errorf("did %q, want %q", *did, want)
	}
	h, did = fakeGrok(t, nil)
	h.model(grokIn(`{"hook_event_name":"SessionStart","sessionId":"A","subagentType":"explore"}`))
	if len(*did) != 0 {
		t.Errorf("told of a subagent: %q", *did)
	}
}

// ターンの終わり: 作業名・コンテキストの量・引き継ぎの順に常駐へ伝えて訊き、続けさせないときだけ matomezu run に知らせてからリフレッシュリクエストを頼む
func TestGrokStopOrder(t *testing.T) {
	const end = `{"hook_event_name":"Stop","reason":"end_turn","sessionId":"A"}`
	const handoff = `{"text":"write the notes"}`
	for _, c := range []struct {
		name, in, handoff, refresh string
		want                       []string
	}{
		{"clears", end, "", `{"mode":"clear","text":"go on"}`, []string{"work-title", "context-use turn-ended", "handoff-due", "run idle A", "refresh-due", "clear A go on"}},
		{"compacts", end, "", `{"mode":"compact"}`, []string{"work-title", "context-use turn-ended", "handoff-due", "run idle A", "refresh-due", "compact A"}},
		{"goes on", end, handoff, "", []string{"work-title", "context-use turn-ended", "handoff-due"}},
		{"went on once", `{"hook_event_name":"Stop","reason":"end_turn","sessionId":"A","stopHookActive":true}`, handoff, "", []string{"work-title", "context-use turn-ended", "run idle A", "refresh-due"}},
		{"interrupted", `{"hook_event_name":"StopCancelled","sessionId":"A"}`, handoff, "", []string{"work-title", "context-use turn-ended", "run idle A"}},
	} {
		h, did := fakeGrok(t, map[string]string{aiwire.HandoffDuePath: c.handoff, aiwire.RefreshDuePath: c.refresh})
		h.stop(grokIn(c.in))
		if !slices.Equal(*did, c.want) {
			t.Errorf("%s: %q, want %q", c.name, *did, c.want)
		}
	}
}

func TestGrokStopRefreshes(t *testing.T) {
	due := map[string]string{"api/ai/refresh-due": `{"mode":"` + aiwire.RefreshClear + `","text":"go on"}`}
	for _, c := range []struct {
		name, in string
		pending  bool
		clears   bool
	}{
		{"the end of a turn", `{"hook_event_name":"Stop","reason":"end_turn","sessionId":"A"}`, false, true},
		{"closing", `{"hook_event_name":"Stop","reason":"shutdown","sessionId":"A"}`, false, false},
		{"interrupted", `{"hook_event_name":"StopCancelled","sessionId":"A"}`, false, false},
		{"already asked", `{"hook_event_name":"Stop","reason":"end_turn","sessionId":"A"}`, true, false},
		{"a subagent", `{"hook_event_name":"Stop","reason":"end_turn","sessionId":"C","subagentType":"explore"}`, false, false},
	} {
		h, did := fakeGrok(t, due)
		h.run.Pending = func() bool { return c.pending }
		h.stop(grokIn(c.in))
		if got := slices.Contains(*did, "clear A go on"); got != c.clears {
			t.Errorf("%s: %q", c.name, *did)
		}
	}
	h, did := fakeGrok(t, map[string]string{"api/ai/handoff-due": `{"text":"write the notes"}`, "api/ai/refresh-due": due["api/ai/refresh-due"]})
	if got := string(h.stop(grokIn(`{"hook_event_name":"Stop","reason":"end_turn","sessionId":"A"}`))); !strings.Contains(got, "write the notes") || slices.Contains(*did, "clear A go on") {
		t.Errorf("handoff: %s, %q", got, *did)
	}
}

func TestGrokRefusesJoinOutsideRun(t *testing.T) {
	for _, c := range []struct {
		name    string
		args    []string
		outside bool
		refused bool
	}{
		{"in matomezu run", []string{"grok", "--no-leader"}, false, false},
		{"outside", []string{"grok"}, true, true},
		{"one turn in matomezu run", []string{"grok", "-p", "hi"}, false, true},
	} {
		if got := grokRefuseJoin(c.args, c.outside)("S1"); (got != nil) != c.refused {
			t.Errorf("%s: %v", c.name, got)
		}
	}
}

func TestGrokPluginStatus(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "installed-plugins", "grok-1")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "plugin.json"), []byte(`{"name":"matomezu","version":"1.2.3"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	list, _ := json.Marshal(map[string]any{"plugins": []any{map[string]any{"name": "matomezu", "path": dir, "enabled": true}}})
	if v, enabled, err := grokPluginStatus(list); v != "1.2.3" || !enabled || err != nil {
		t.Errorf("installed: %q %v %v", v, enabled, err)
	}
	if v, _, err := grokPluginStatus([]byte(`{"plugins":[]}`)); v != "" || err != nil {
		t.Errorf("none: %q %v", v, err)
	}
}

// 編集の知らせは、編集の前のフックで渡す。サブエージェントの編集は、一番上の親の会話の物として、サブエージェントの物だと添えて知らせる
func TestGrokTellsAboutTheWorktreeBeforeAnEdit(t *testing.T) {
	repo := t.TempDir()
	if out, err := exec.Command("git", "-C", repo, "init", "-q").CombinedOutput(); err != nil {
		t.Fatalf("%s: %v", out, err)
	}
	h, _ := fakeGrok(t, nil)
	var told []string
	h.API = func(string) agenthook.API {
		return func(body []byte) ([]byte, error) {
			var b struct{ SessionID, Subagent string }
			_ = json.Unmarshal(body, &b)
			told = append(told, b.SessionID+"/"+b.Subagent)
			return []byte(`{"notice":"another AI is here"}`), nil
		}
	}
	h.subagent(grokIn(`{"hook_event_name":"SubagentStart","sessionId":"A","subagentId":"C","subagentType":"explore"}`))
	h.subagent(grokIn(`{"hook_event_name":"SubagentStart","sessionId":"C","subagentId":"D","subagentType":"explore"}`))
	path, _ := json.Marshal(filepath.Join(repo, "a.go"))
	for _, c := range []struct{ session, kind, want string }{{"A", "", "A/"}, {"C", "explore", "A/C"}, {"D", "explore", "A/D"}, {"X", "explore", ""}} {
		told = nil
		got := string(h.edit(grokIn(`{"hook_event_name":"PreToolUse","sessionId":"` + c.session + `","subagentType":"` + c.kind + `","toolName":"search_replace","toolInput":{"file_path":` + string(path) + `}}`)))
		if strings.Join(told, "|") != c.want || strings.Contains(got, "another AI is here") != (c.want != "") {
			t.Errorf("%s: told %q, answered %q", c.session, told, got)
		}
	}
}

// 端末版とデスクトップ版のフックは、それぞれの会話の記録から読んだ量を常駐に送る。端末版は、コンパクトの直後には前の量を消す
func TestGrokHooksSendTheContextUse(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	t.Setenv("GROK_HOME", "")
	terminal := filepath.Join(home, ".grok", "sessions", "work", "A")
	desktop := filepath.Join(home, ".grok", "agent-host-daemon", "sessions", "A")
	for _, dir := range []string{terminal, desktop} {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			t.Fatal(err)
		}
	}
	for name, text := range map[string]string{
		"updates.jsonl": `{"params":{"update":{"sessionUpdate":"tool_call"},"_meta":{"totalTokens":16037}}}` + "\n",
		"signals.json":  `{"contextWindowTokens":256000}`,
	} {
		if err := os.WriteFile(filepath.Join(terminal, name), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	db, err := sql.Open("sqlite", filepath.Join(desktop, "session.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	// 根: 長さ 2 の JSON「{}」と、項目 5（量 300・上限 1000）
	root := []byte{2, 0, 0, 0, '{', '}', 5<<3 | 2, 6, 1 << 3, 0xac, 2, 2 << 3, 0xe8, 7}
	for _, q := range []struct {
		text string
		args []any
	}{
		{"CREATE TABLE ItemTable (key TEXT, value BLOB)", nil},
		{"CREATE TABLE cursorDiskKV (key TEXT, value BLOB)", nil},
		{"INSERT INTO ItemTable VALUES ('agentHost:sessionManifest', ?)", []any{`{"manifestVersion":2,"latestRootBlobIdHex":"ab"}`}},
		{"INSERT INTO cursorDiskKV VALUES ('agentKv:blob:ab', ?)", []any{root}},
	} {
		if _, err := db.Exec(q.text, q.args...); err != nil {
			t.Fatal(err)
		}
	}

	var sent []string
	h, _ := fakeGrok(t, nil)
	h.API = func(path string) agenthook.API {
		return func(body []byte) ([]byte, error) {
			var b struct {
				ContextUse json.RawMessage `json:"contextUse"`
			}
			_ = json.Unmarshal(body, &b)
			if path == "api/ai/context-use" {
				sent = append(sent, string(b.ContextUse))
			}
			return nil, nil
		}
	}
	h.contextUse(grokIn(`{"hook_event_name":"PostToolUse","sessionId":"A","toolName":"read_file"}`))
	h.contextUse(grokIn(`{"hook_event_name":"PostCompact","sessionId":"A"}`))
	h.stop(grokIn(`{"hook_event_name":"Stop","reason":"end_turn","sessionId":"A"}`))
	d := desktopHooks{Ports: h.Ports, grokHeld: h.grokHeld}
	d.postTool(grokdesktop.ReadInput([]byte(`{"hook_event_name":"postToolUse","conversation_id":"A","tool_name":"Read"}`)))
	d.stop(grokdesktop.ReadInput([]byte(`{"hook_event_name":"stop","conversation_id":"A","status":"completed"}`)))
	const inTerminal, inDesktop = `{"used":16037,"aiScale":256000}`, `{"used":300,"aiScale":1000}`
	if want := []string{inTerminal, `"unknown"`, inTerminal, inDesktop, inDesktop}; !slices.Equal(sent, want) {
		t.Errorf("sent %q, want %q", sent, want)
	}
}

// 常駐が立っていなくても、フックは落ちずに終わる
func TestGrokHooksWithoutServer(t *testing.T) {
	h, _ := fakeGrok(t, nil)
	h.API = func(string) agenthook.API { return nil }
	h.prompt(grokIn(`{"sessionId":"S","hook_event_name":"UserPromptSubmit","prompt":"hi"}`), nil)
	h.model(grokIn(`{"sessionId":"S","hook_event_name":"SessionStart"}`))
	for name, got := range map[string][]byte{
		"edit": h.edit(grokIn(`{"sessionId":"S","hook_event_name":"PreToolUse","toolName":"search_replace","toolInput":{"file_path":"a.txt"}}`)),
		"stop": h.stop(grokIn(`{"sessionId":"S","hook_event_name":"Stop","reason":"end_turn"}`)),
	} {
		if len(got) != 0 {
			t.Errorf("%s answered without a server: %s", name, got)
		}
	}
	h.contextUse(grokIn(`{"sessionId":"S","hook_event_name":"PostToolUse","toolName":"read_file"}`))
}
