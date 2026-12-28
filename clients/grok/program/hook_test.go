package program

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// noGit は、git のリポジトリの外
var noGit = agenthook.GitPorts{
	BranchOnly: func(string) (aiwire.TurnBranch, bool) { return aiwire.TurnBranch{}, false },
	Worktree:   func(string) (aiwire.Worktree, bool) { return aiwire.Worktree{}, false },
}

// fakeHooks は、答え replies（パス → 答えの JSON）を返す作り物の常駐と matomezu run を使う口と、受けた事の並び
func fakeHooks(t *testing.T, replies map[string]string) (Hooks, *[]string) {
	did := &[]string{}
	add := func(s string) { *did = append(*did, s) }
	return Hooks{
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
			Git:             noGit,
			Annotations:     func(string) string { return "" },
			RenameWorkspace: func(string, string) {},
			Host:            func() string { return "42" },
		},
		Run: agenthook.RunPorts{
			Notify:       func(event, session, _ string) { add("run " + event + " " + session) },
			Pending:      func() bool { return false },
			RefreshModes: func() []string { return []string{aiwire.RefreshClear, aiwire.RefreshCompact} },
			ClearThen:    func(session, text string) { add("clear " + session + " " + text) },
			Compact:      func(session string) { add("compact " + session) },
		},
		Held: Held{Dir: t.TempDir()},
	}, did
}

func input(s string) Input { return ReadInput([]byte(s)) }

// 話しかけのフックで受けた文は、次に使ったツールのあとか、使わなければターンの終わりに 1 度だけ渡す。ほかの会話には渡さない
func TestHandsTheHeldText(t *testing.T) {
	const talk = `{"forAi":"from matomezu"}`
	tool := func(session string) Input {
		return input(`{"hook_event_name":"PostToolUse","sessionId":"` + session + `","toolName":"read_file"}`)
	}
	stop := input(`{"hook_event_name":"Stop","reason":"end_turn","sessionId":"A"}`)
	talked := func(h Hooks) {
		h.Prompt(input(`{"hook_event_name":"UserPromptSubmit","sessionId":"A","prompt":"hi"}`), nil)
	}

	h, _ := fakeHooks(t, map[string]string{"api/ai/talked": talk})
	talked(h)
	if got := h.ContextUse(tool("B")); got != nil {
		t.Errorf("another conversation got %s", got)
	}
	if got := string(h.ContextUse(tool("A"))); !strings.Contains(got, `"additionalContext":"from matomezu"`) {
		t.Errorf("after a tool: %s", got)
	}
	if got := h.Stop(stop); got != nil {
		t.Errorf("handed twice: %s", got)
	}

	h, did := fakeHooks(t, map[string]string{"api/ai/talked": talk})
	talked(h)
	if got := string(h.Stop(stop)); !strings.Contains(got, `"decision":"block"`) || !strings.Contains(got, "from matomezu") {
		t.Errorf("at the end of the turn: %s", got)
	}
	if slices.Contains(*did, "run idle A") {
		t.Errorf("told idle while the turn goes on: %q", *did)
	}

	// 利用者が中断した・失敗した・会話を閉じる終わりでは続けさせず、次に渡せるまで持つ
	h, _ = fakeHooks(t, map[string]string{"api/ai/talked": talk})
	talked(h)
	for _, end := range []string{`"StopCancelled"`, `"StopFailure"`, `"Stop","reason":"shutdown"`, `"Stop","reason":"channel_closed"`} {
		if got := h.Stop(input(`{"hook_event_name":` + end + `,"sessionId":"A"}`)); got != nil {
			t.Errorf("%s: %s", end, got)
		}
	}
	if got := string(h.ContextUse(tool("A"))); !strings.Contains(got, "from matomezu") {
		t.Errorf("lost by the interruption: %q", got)
	}
}

// 知らせで始まったターンだという文は、そのターンに使ったツールのあとにだけ渡す（ターンを続けさせず、次のターンへ残さない）
func TestTellsAWokenTurnOnlyInTheTurn(t *testing.T) {
	woken, _ := json.Marshal(map[string]string{"forAi": aiwire.WokenText})
	prompt := input(`{"hook_event_name":"UserPromptSubmit","sessionId":"A","prompt":"hi"}`)
	tool := input(`{"hook_event_name":"PostToolUse","sessionId":"A","toolName":"read_file"}`)
	replies := map[string]string{"api/ai/talked": string(woken)}
	h, _ := fakeHooks(t, replies)
	h.Prompt(prompt, nil)
	if got := string(h.ContextUse(tool)); !strings.Contains(got, "started by a matomezu notice") {
		t.Errorf("after a tool: %q", got)
	}
	h.Prompt(prompt, nil)
	if got := h.Stop(input(`{"hook_event_name":"Stop","reason":"end_turn","sessionId":"A"}`)); got != nil {
		t.Errorf("at the end of the turn: %s", got)
	}
	replies["api/ai/talked"] = `{}`
	h.Prompt(prompt, nil)
	if got := h.ContextUse(tool); got != nil {
		t.Errorf("in the next turn: %s", got)
	}
}

// 1 度に渡せる長さを超えた文は、残りを次のフックで渡す
func TestHandsALongTextInParts(t *testing.T) {
	h, _ := fakeHooks(t, nil)
	long := strings.Repeat("a", TextMost) + "END"
	h.Hold("A", long)
	first, second := h.Take("A"), h.Take("A")
	if first+second != long || len(first) > TextMost || h.Take("A") != "" {
		t.Errorf("parts of %d and %d", len(first), len(second))
	}
	h.Hold("../A", "x")
	if got := h.Take("../A"); got != "" {
		t.Errorf("a session id outside the folder: %q", got)
	}
}

func TestHooksTellMatomezuAndRun(t *testing.T) {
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
		h, did := fakeHooks(t, nil)
		h.ContextUse(input(c.in))
		if got := strings.Join(*did, "|"); got != strings.Join(c.want, "|") {
			t.Errorf("%s: %q, want %q", c.name, *did, c.want)
		}
	}
}

func TestTellsTheReopenedSessionWithoutAModel(t *testing.T) {
	h, did := fakeHooks(t, nil)
	h.Model(input(`{"hook_event_name":"SessionStart","sessionId":"A","source":"load"}`))
	if want := []string{"run session A", "model"}; !slices.Equal(*did, want) {
		t.Errorf("did %q, want %q", *did, want)
	}
	h, did = fakeHooks(t, nil)
	h.Model(input(`{"hook_event_name":"SessionStart","sessionId":"A","subagentType":"explore"}`))
	if len(*did) != 0 {
		t.Errorf("told of a subagent: %q", *did)
	}
}

// ターンの終わり: 作業名・コンテキストの量・引き継ぎの順に常駐へ伝えて訊き、続けさせないときだけ matomezu run に知らせてからリフレッシュリクエストを頼む
func TestStopOrder(t *testing.T) {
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
		h, did := fakeHooks(t, map[string]string{aiwire.HandoffDuePath: c.handoff, aiwire.RefreshDuePath: c.refresh})
		h.Stop(input(c.in))
		if !slices.Equal(*did, c.want) {
			t.Errorf("%s: %q, want %q", c.name, *did, c.want)
		}
	}
}

func TestStopRefreshes(t *testing.T) {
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
		h, did := fakeHooks(t, due)
		h.Run.Pending = func() bool { return c.pending }
		h.Stop(input(c.in))
		if got := slices.Contains(*did, "clear A go on"); got != c.clears {
			t.Errorf("%s: %q", c.name, *did)
		}
	}
	h, did := fakeHooks(t, map[string]string{"api/ai/handoff-due": `{"text":"write the notes"}`, "api/ai/refresh-due": due["api/ai/refresh-due"]})
	if got := string(h.Stop(input(`{"hook_event_name":"Stop","reason":"end_turn","sessionId":"A"}`))); !strings.Contains(got, "write the notes") || slices.Contains(*did, "clear A go on") {
		t.Errorf("handoff: %s, %q", got, *did)
	}
}

// 編集の知らせは、編集の前のフックで渡す。サブエージェントの編集は、一番上の親の会話の物として、サブエージェントの物だと添えて知らせる
func TestTellsAboutTheWorktreeBeforeAnEdit(t *testing.T) {
	repo := t.TempDir()
	h, _ := fakeHooks(t, nil)
	h.Git.Worktree = func(dir string) (aiwire.Worktree, bool) { return aiwire.Worktree{Local: dir}, true }
	var told []string
	h.API = func(string) agenthook.API {
		return func(body []byte) ([]byte, error) {
			var b struct{ SessionID, Subagent string }
			_ = json.Unmarshal(body, &b)
			told = append(told, b.SessionID+"/"+b.Subagent)
			return []byte(`{"notice":"another AI is here"}`), nil
		}
	}
	h.Subagent(input(`{"hook_event_name":"SubagentStart","sessionId":"A","subagentId":"C","subagentType":"explore"}`))
	h.Subagent(input(`{"hook_event_name":"SubagentStart","sessionId":"C","subagentId":"D","subagentType":"explore"}`))
	path, _ := json.Marshal(filepath.Join(repo, "a.go"))
	for _, c := range []struct{ session, kind, want string }{{"A", "", "A/"}, {"C", "explore", "A/C"}, {"D", "explore", "A/D"}, {"X", "explore", ""}} {
		told = nil
		got := string(h.Edit(input(`{"hook_event_name":"PreToolUse","sessionId":"` + c.session + `","subagentType":"` + c.kind + `","toolName":"search_replace","toolInput":{"file_path":` + string(path) + `}}`)))
		if strings.Join(told, "|") != c.want || strings.Contains(got, "another AI is here") != (c.want != "") {
			t.Errorf("%s: told %q, answered %q", c.session, told, got)
		}
	}
}

// フックは、会話の記録から読んだ量を常駐に送る。コンパクトの直後には前の量を消す
func TestHooksSendTheContextUse(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	t.Setenv("GROK_HOME", "")
	terminal := filepath.Join(home, ".grok", "sessions", "work", "A")
	if err := os.MkdirAll(terminal, 0o700); err != nil {
		t.Fatal(err)
	}
	for name, text := range map[string]string{
		"updates.jsonl": `{"params":{"update":{"sessionUpdate":"tool_call"},"_meta":{"totalTokens":16037}}}` + "\n",
		"signals.json":  `{"contextWindowTokens":256000}`,
	} {
		if err := os.WriteFile(filepath.Join(terminal, name), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	var sent []string
	h, _ := fakeHooks(t, nil)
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
	h.ContextUse(input(`{"hook_event_name":"PostToolUse","sessionId":"A","toolName":"read_file"}`))
	h.ContextUse(input(`{"hook_event_name":"PostCompact","sessionId":"A"}`))
	h.Stop(input(`{"hook_event_name":"Stop","reason":"end_turn","sessionId":"A"}`))
	const read = `{"used":16037,"aiScale":256000}`
	if want := []string{read, `"unknown"`, read}; !slices.Equal(sent, want) {
		t.Errorf("sent %q, want %q", sent, want)
	}
}

// 常駐が立っていなくても、フックは落ちずに終わる
func TestHooksWithoutServer(t *testing.T) {
	h, _ := fakeHooks(t, nil)
	h.API = func(string) agenthook.API { return nil }
	h.Prompt(input(`{"sessionId":"S","hook_event_name":"UserPromptSubmit","prompt":"hi"}`), nil)
	h.Model(input(`{"sessionId":"S","hook_event_name":"SessionStart"}`))
	for name, got := range map[string][]byte{
		"edit": h.Edit(input(`{"sessionId":"S","hook_event_name":"PreToolUse","toolName":"search_replace","toolInput":{"file_path":"a.txt"}}`)),
		"stop": h.Stop(input(`{"sessionId":"S","hook_event_name":"Stop","reason":"end_turn"}`)),
	} {
		if len(got) != 0 {
			t.Errorf("%s answered without a server: %s", name, got)
		}
	}
	h.ContextUse(input(`{"sessionId":"S","hook_event_name":"PostToolUse","toolName":"read_file"}`))
}
