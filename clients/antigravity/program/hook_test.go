package program

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// hookSample は、testdata の、Antigravity が渡したフックの入力の見本（成果物のフォルダと作業のフォルダは t の一時フォルダ）
func hookSample(t *testing.T, name string) Input {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("testdata", name+".json"))
	if err != nil {
		t.Fatal(err)
	}
	in := ReadInput(b)
	in.ArtifactDirectoryPath = t.TempDir()
	in.Cwd = t.TempDir()
	return in
}

// hookCall は、作り物の常駐が受けた呼び出し
type hookCall struct {
	path string
	body map[string]any
}

// promptHook は、部品が新しくないときの話しかけのフック
func promptHook(h Hooks, in Input) []byte { return h.Prompt(in, nil) }

// noRunPorts は、matomezu run の外の口
func noRunPorts() agenthook.RunPorts {
	return agenthook.RunPorts{
		Notify: func(_, _, _ string) {}, Away: func() bool { return false }, Pending: func() bool { return false }, RefreshModes: func() []string { return nil },
		ClearThen: func(_, _ string) {}, Compact: func(string) {},
	}
}

// noGit は、git のリポジトリの外
var noGit = agenthook.GitPorts{
	BranchOnly: func(string) (aiwire.TurnBranch, bool) { return aiwire.TurnBranch{}, false },
	Worktree:   func(string) (aiwire.Worktree, bool) { return aiwire.Worktree{}, false },
}

// fakeHooks は、答え replies（パス → 答えの JSON）を返す作り物の常駐を使う口と、受けた呼び出し
func fakeHooks(replies map[string]string) (Hooks, *[]hookCall) {
	calls := &[]hookCall{}
	return Hooks{
		Ports: agenthook.Ports{
			API: func(path string) agenthook.API {
				return func(body []byte) ([]byte, error) {
					var b map[string]any
					_ = json.Unmarshal(body, &b)
					*calls = append(*calls, hookCall{path, b})
					return []byte(replies[path]), nil
				}
			},
			Git:             noGit,
			Annotations:     func(string) string { return "a note waits" },
			RenameWorkspace: func(dir, name string) {},
			Host:            func() string { return "" },
		},
		Run: noRunPorts(),
	}, calls
}

// injected は、フックの答えが会話に足す文（足さなければ空。Antigravity が読まない項目があれば誤り）
func injected(t *testing.T, out []byte) string {
	t.Helper()
	var a struct {
		InjectSteps []struct {
			SystemMessage struct {
				SystemMessage string `json:"systemMessage"`
			} `json:"systemMessage"`
		} `json:"injectSteps"`
		Decision string `json:"decision"`
		Reason   string `json:"reason"`
	}
	d := json.NewDecoder(bytes.NewReader(out))
	d.DisallowUnknownFields()
	if err := d.Decode(&a); err != nil {
		t.Fatalf("answer %q: %v", out, err)
	}
	var texts []string
	for _, s := range a.InjectSteps {
		texts = append(texts, s.SystemMessage.SystemMessage)
	}
	return strings.Join(texts, "\n")
}

// 見本の入力ごとに、常駐へ知らせる事と、Antigravity に返す答え
func TestHooks(t *testing.T) {
	replies := map[string]string{
		"api/ai/talked":      `{"welcomes":[{"message":"joined","forAi":"you joined"}],"forAi":"a message came"}`,
		"api/ai/handoff-due": `{"text":"go on with the work"}`,
	}
	cases := []struct {
		name   string
		sample string
		edit   func(*Input)
		run    func(Hooks, Input) []byte
		paths  []string
		inject []string // 会話に足す文に入る物（無ければ足さない）
		keep   string   // ターンを続けさせる訳（無ければ続けさせない）
	}{
		{name: "session start", sample: "SessionStart", run: Hooks.Model, paths: []string{"api/ai/model", "api/ai/context-use"}},
		{name: "turn start", sample: "PreInvocation", run: promptHook, paths: []string{"api/ai/model", "api/ai/talked"},
			inject: []string{"a message came", "you joined", "a note waits"}},
		{name: "later call", sample: "PreInvocation-later", run: promptHook, paths: []string{"api/ai/model"}},
		{name: "subagent turn", sample: "PreInvocation", edit: func(in *Input) { in.ConversationID = "child" }, run: promptHook},
		{name: "tool used", sample: "PostToolUse", run: Hooks.ContextUse, paths: []string{"api/ai/context-use"}},
		{name: "subagent tool used", sample: "PostToolUse", edit: func(in *Input) { in.ConversationID = "child" }, run: Hooks.ContextUse, paths: []string{"api/ai/context-use"}},
		{name: "turn end", sample: "Stop", run: Hooks.Stop, paths: []string{"api/ai/work-title", "api/ai/context-use", "api/ai/handoff-due"}, keep: "go on with the work"},
		{name: "kept turn end", sample: "Stop", edit: func(in *Input) { in.ContinuationActive = true }, run: Hooks.Stop,
			paths: []string{"api/ai/work-title", "api/ai/context-use", aiwire.RefreshReadyPath}},
		{name: "cancelled turn end", sample: "Stop", edit: func(in *Input) { in.TerminationReason = "USER_CANCELED" }, run: Hooks.Stop,
			paths: []string{"api/ai/work-title", "api/ai/context-use"}},
	}
	for _, c := range cases {
		in := hookSample(t, c.sample)
		if c.edit != nil {
			c.edit(&in)
		}
		h, calls := fakeHooks(replies)
		out := c.run(h, in)
		var paths []string
		for _, call := range *calls {
			paths = append(paths, call.path)
			if call.body["sessionId"] != in.RootConversationID {
				t.Errorf("%s: %s named %v, want the root conversation %s", c.name, call.path, call.body["sessionId"], in.RootConversationID)
			}
		}
		if !slices.Equal(paths, c.paths) {
			t.Errorf("%s: called %q, want %q", c.name, paths, c.paths)
		}
		text := injected(t, out)
		for _, want := range c.inject {
			if !strings.Contains(text, want) {
				t.Errorf("%s: injected %q, want %q in it", c.name, text, want)
			}
		}
		if len(c.inject) == 0 && text != "" {
			t.Errorf("%s: injected %q", c.name, text)
		}
		var keep struct {
			Decision string `json:"decision"`
			Reason   string `json:"reason"`
		}
		_ = json.Unmarshal(out, &keep)
		if keep.Reason != c.keep || (c.keep != "") != (keep.Decision == "continue") {
			t.Errorf("%s: answer %s, want to keep going for %q", c.name, out, c.keep)
		}
	}
}

// 常駐に知らせる中身: モデル・ツールの呼び出し・ターンの終わり（コンテキストの量は読めないと送る）
func TestHookBodies(t *testing.T) {
	h, calls := fakeHooks(nil)
	h.Model(hookSample(t, "SessionStart"))
	h.ContextUse(hookSample(t, "PostToolUse"))
	h.Stop(hookSample(t, "Stop"))
	want := []struct {
		path, key string
		value     any
	}{
		{"api/ai/model", "model", "gemini-4-neon"},
		{"api/ai/context-use", "contextUse", "unknown"},
		{"api/ai/context-use", "event", "tool-used"},
		{"api/ai/context-use", "event", "turn-ended"},
	}
	for _, w := range want {
		found := false
		for _, c := range *calls {
			if c.path == w.path && c.body[w.key] == w.value {
				found = true
			}
		}
		if !found {
			t.Errorf("no %s with %s %v in %v", w.path, w.key, w.value, *calls)
		}
	}
	for _, c := range *calls {
		if tool, _ := c.body["tool"].(string); c.body["event"] == "tool-used" && tool != "call_2239625466172557115" {
			t.Errorf("tool key = %q, want call_2239625466172557115", tool)
		}
	}
}

// サブエージェントの会話のツールは、一番上の会話のツールとして、量を読まずに伝える
func TestSubagentTool(t *testing.T) {
	h, calls := fakeHooks(nil)
	in := hookSample(t, "PostToolUse")
	in.ConversationID = "child"
	h.ContextUse(in)
	if len(*calls) != 1 {
		t.Fatalf("calls %v", *calls)
	}
	body := (*calls)[0].body
	if _, read := body["contextUse"]; read || body["event"] != "tool-used" || body["sessionId"] != in.RootConversationID {
		t.Errorf("body %v", body)
	}
}

// 常駐が立っていない間は、モデルを書き留めず、立ったあとの呼び出しで知らせる
func TestModelAfterServerStarts(t *testing.T) {
	in := hookSample(t, "SessionStart")
	down := Hooks{Ports: agenthook.Ports{API: func(string) agenthook.API { return nil }, Annotations: func(string) string { return "" }, Host: func() string { return "" }}, Run: noRunPorts()}
	down.Model(in)
	h, calls := fakeHooks(nil)
	later := hookSample(t, "PreInvocation-later")
	later.ArtifactDirectoryPath = in.ArtifactDirectoryPath
	h.Prompt(later, nil)
	if len(*calls) != 1 || (*calls)[0].path != "api/ai/model" {
		t.Errorf("calls %v", *calls)
	}
}

// 同じモデルなら、ターンの途中の呼び出しでは知らせ直さず、次のターンの頭では知らせ直す（常駐が起動し直して忘れていることがある）
func TestModelOnlyWhenChanged(t *testing.T) {
	h, calls := fakeHooks(nil)
	in := hookSample(t, "SessionStart")
	h.Model(in)
	later := hookSample(t, "PreInvocation-later")
	later.ArtifactDirectoryPath = in.ArtifactDirectoryPath
	h.Prompt(later, nil)
	later.ModelName = "gemini-4-neon-low"
	h.Prompt(later, nil)
	next := hookSample(t, "PreInvocation")
	next.ArtifactDirectoryPath, next.ModelName = in.ArtifactDirectoryPath, later.ModelName
	h.Prompt(next, nil)
	var models []any
	for _, c := range *calls {
		if c.path == "api/ai/model" {
			models = append(models, c.body["model"], c.body["effort"])
		}
	}
	if !slices.Equal(models, []any{"gemini-4-neon", "high", "gemini-4-neon", "low", "gemini-4-neon", "low"}) {
		t.Errorf("models %v", models)
	}
}

// 常駐が立っていなければ、どのフックも何も足さない答えを返す
func TestHooksWithoutServer(t *testing.T) {
	h := Hooks{Ports: agenthook.Ports{API: func(string) agenthook.API { return nil }, Annotations: func(string) string { return "" }, Host: func() string { return "" }}, Run: noRunPorts()}
	for name, run := range map[string]func(Hooks, Input) []byte{
		"SessionStart": Hooks.Model, "PreInvocation": promptHook, "PostToolUse": Hooks.ContextUse, "Stop": Hooks.Stop,
	} {
		if out := run(h, hookSample(t, name)); !bytes.Equal(out, Empty) {
			t.Errorf("%s: %q", name, out)
		}
	}
}

// 部品の行を読めなかったときは、会話の始まりとターンの頭の呼び出しでだけ原因を会話に足す
func TestPartFailed(t *testing.T) {
	for _, c := range []struct {
		sample string
		inject bool
	}{{"SessionStart", true}, {"PreInvocation", true}, {"PreInvocation-later", false}, {"PostToolUse", false}, {"Stop", false}} {
		if got := injected(t, PartFailed(hookSample(t, c.sample), "update matomezu")); (got == "update matomezu") != c.inject || (!c.inject && got != "") {
			t.Errorf("%s: %q", c.sample, got)
		}
	}
}

// matomezu run の中では、フックが出来事を知らせる: ターンの頭は turn、続く呼び出しとツールは tool、会話の始まりは session。
// ターンの終わりの idle は、AI を続けさせないときだけ知らせる（続けさせたターンは動いている）
func TestHooksTellRun(t *testing.T) {
	cases := []struct {
		name    string
		sample  string
		run     func(Hooks, Input) []byte
		handoff string
		want    []string
	}{
		{"turn start", "PreInvocation", promptHook, "", []string{"turn"}},
		{"later call", "PreInvocation-later", promptHook, "", []string{"tool"}},
		{"conversation start", "SessionStart", Hooks.Model, "", []string{"session"}},
		{"tool used", "PostToolUse", Hooks.ContextUse, "", []string{"tool"}},
		{"turn end", "Stop", Hooks.Stop, "", []string{"idle"}},
		{"turn kept going", "Stop", Hooks.Stop, `{"text":"go on with the work"}`, nil},
	}
	for _, c := range cases {
		h, _ := fakeHooks(map[string]string{"api/ai/handoff-due": c.handoff})
		var told []string
		h.Run.Notify = func(event, session, _ string) {
			if session == "" {
				t.Errorf("%s: %s without the session", c.name, event)
			}
			told = append(told, event)
		}
		c.run(h, hookSample(t, c.sample))
		if !slices.Equal(told, c.want) {
			t.Errorf("%s: told %v, want %v", c.name, told, c.want)
		}
	}
}

// CLI（matomezu run）では prompt が clear/compact を名乗り、stop で refresh-due に応じて typeAfterClear / typeCompact を呼ぶ。
// matomezu run が頼みを待っている（pending）ときは handoff-due も refresh-due も呼ばない
func TestCLIRefreshAndCompact(t *testing.T) {
	inPrompt := hookSample(t, "PreInvocation")
	h, calls := fakeHooks(map[string]string{"api/ai/talked": `{}`})
	h.Run.RefreshModes = func() []string { return []string{aiwire.RefreshClear, aiwire.RefreshCompact} }
	h.Prompt(inPrompt, nil)
	foundModes := false
	for _, c := range *calls {
		if c.path == "api/ai/talked" {
			modes, _ := c.body["refreshModes"].([]any)
			if len(modes) == 2 && modes[0] == aiwire.RefreshClear && modes[1] == aiwire.RefreshCompact {
				foundModes = true
			}
		}
	}
	if !foundModes {
		t.Fatalf("talked did not send refreshModes: %v", *calls)
	}

	// clear
	var cleared string
	hClear, _ := fakeHooks(map[string]string{"api/ai/refresh-due": `{"mode":"clear","text":"matomezu: refreshed"}`})
	hClear.Run.RefreshModes = func() []string { return []string{aiwire.RefreshClear} }
	hClear.Run.ClearThen = func(_, text string) { cleared = text }
	hClear.Stop(hookSample(t, "Stop"))
	if cleared != "matomezu: refreshed" {
		t.Fatalf("cleared = %q", cleared)
	}

	// compact
	compactedCalled := false
	hCompact, _ := fakeHooks(map[string]string{"api/ai/refresh-due": `{"mode":"compact"}`})
	hCompact.Run.RefreshModes = func() []string { return []string{aiwire.RefreshCompact} }
	hCompact.Run.Compact = func(string) { compactedCalled = true }
	hCompact.Stop(hookSample(t, "Stop"))
	if !compactedCalled {
		t.Fatal("compact was not called")
	}

	// matomezu run が頼みを待っていれば handoff-due も refresh-due も呼ばない
	hPending, pCalls := fakeHooks(map[string]string{"api/ai/handoff-due": `{"text":"keep"}`, "api/ai/refresh-due": `{"mode":"clear","text":"x"}`})
	hPending.Run.Pending = func() bool { return true }
	hPending.Run.RefreshModes = func() []string { return []string{aiwire.RefreshClear} }
	hPending.Run.ClearThen = func(_, _ string) { t.Fatal("clearThen should not run while pending") }
	hPending.Stop(hookSample(t, "Stop"))
	for _, c := range *pCalls {
		if c.path == "api/ai/handoff-due" || c.path == "api/ai/refresh-due" {
			t.Fatalf("unexpected %s while pending", c.path)
		}
	}
}

// /compact 完了の Stop（TERMINAL_CUSTOM_HOOK + 新規 CHECKPOINT）で compacted を常駐に、RunEventCompacted と RunEventIdle をこの順で matomezu run に通知し
// （ターンの頭のフックで動いている事になっているので、手が空いたと知らせないと、次のターンが終わるまで文を打てない）、
// 次の PreInvocation（ターン頭・途中とも）で新規 CHECKPOINT を検知して参加文を 1 度だけ注入する
func TestCheckpointCompactedFlow(t *testing.T) {
	dir := t.TempDir()
	tp := filepath.Join(dir, "transcript_full.jsonl")
	if err := os.WriteFile(tp, []byte("{\"step_index\":4,\"type\":\"CHECKPOINT\"}\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	stopIn := hookSample(t, "Stop")
	stopIn.ArtifactDirectoryPath = dir
	stopIn.TranscriptPath = tp
	stopIn.TerminationReason = "TERMINAL_CUSTOM_HOOK"

	h, calls := fakeHooks(map[string]string{"api/ai/compacted": `{"text":"rejoined after compact"}`})
	var runEvents []string
	h.Run.Notify = func(ev, _, _ string) { runEvents = append(runEvents, ev) }
	h.Stop(stopIn)
	if !slices.Equal(runEvents, []string{RunEventCompacted, RunEventIdle}) {
		t.Fatalf("runEvents = %v", runEvents)
	}
	sawCompacted := false
	for _, c := range *calls {
		if c.path == "api/ai/compacted" {
			sawCompacted = true
		}
	}
	if !sawCompacted {
		t.Fatalf("stop did not call api/ai/compacted: %v", *calls)
	}

	// 次の PreInvocation-later（ターン途中自動コンパクト相当）でも 1 度だけ参加文を注入し、2 回目は繰り返さない
	later := hookSample(t, "PreInvocation-later")
	later.ArtifactDirectoryPath = dir
	later.TranscriptPath = tp
	h2, _ := fakeHooks(map[string]string{"api/ai/compacted": `{"text":"rejoined after compact"}`})
	if out := injected(t, h2.Prompt(later, nil)); !strings.Contains(out, "rejoined after compact") {
		t.Fatalf("first PreInvocation after checkpoint = %q", out)
	}
	if out := injected(t, h2.Prompt(later, nil)); out != "" {
		t.Fatalf("second PreInvocation should not duplicate compacted text, got %q", out)
	}
}

// 会話のコンパクトのコマンドのターンは、利用者が話しかけたと知らせず、待つ文も使わずに次のターンへ残す
func TestCompactTurnIsNotATalk(t *testing.T) {
	dir := t.TempDir()
	in := hookSample(t, "PreInvocation")
	in.ArtifactDirectoryPath = dir
	in.LastUserInput = "/compact"
	HoldWorktreeNotice(dir, "held notice")
	h, calls := fakeHooks(map[string]string{"api/ai/talked": `{}`})
	var runEvents []string
	h.Run.Notify = func(ev, _, _ string) { runEvents = append(runEvents, ev) }
	if out := h.Prompt(in, nil); !bytes.Equal(out, Empty) || len(*calls) != 0 {
		t.Fatalf("out = %s, calls = %v", out, *calls)
	}
	if !slices.Equal(runEvents, []string{RunEventTurn}) {
		t.Fatalf("runEvents = %v", runEvents)
	}
	in.LastUserInput = "/compact is a command, right?"
	if out := injected(t, h.Prompt(in, nil)); !strings.Contains(out, "held notice") || !slices.ContainsFunc(*calls, func(c hookCall) bool { return c.path == "api/ai/talked" }) {
		t.Fatalf("next turn = %q, calls = %v", out, *calls)
	}
}

// ファイルを編集したツールのあと、編集先の worktree を常駐に知らせ、答えの文を次のモデルの呼び出しで 1 度だけ会話に足す
// （ターンの頭なら、常駐がターンの始まりに渡す文の後ろに。サブエージェントの会話でも足す）
func TestWorktreeEditNotice(t *testing.T) {
	repo := t.TempDir()
	h, calls := fakeHooks(map[string]string{
		"api/ai/worktree-edit": `{"notice":"another AI works here"}`,
		"api/ai/talked":        `{"forAI":"turn started"}`,
	})
	h.Git.Worktree = func(dir string) (aiwire.Worktree, bool) { return aiwire.Worktree{Local: "worktree of " + dir}, true }
	edit := hookSample(t, "PostToolUse-edit_file")
	edit.Cwd = repo
	edit.ToolCall.Args = []byte(`{"Path":"` + filepath.ToSlash(filepath.Join(repo, "a.txt")) + `","Target":"a","Replacement":"b"}`)
	if got := injected(t, h.ContextUse(edit)); got != "" {
		t.Fatalf("PostToolUse injected %q", got)
	}
	var told []hookCall
	for _, c := range *calls {
		if c.path == "api/ai/worktree-edit" {
			told = append(told, c)
		}
	}
	if len(told) != 1 || told[0].body["sessionId"] != edit.RootConversationID || told[0].body["edit"].(map[string]any)["local"] != "worktree of "+repo {
		t.Fatalf("told %v", told)
	}

	later := hookSample(t, "PreInvocation-later")
	later.ArtifactDirectoryPath = edit.ArtifactDirectoryPath
	if got := injected(t, h.Prompt(later, nil)); got != "another AI works here" {
		t.Fatalf("later invocation injected %q", got)
	}

	h.ContextUse(edit)
	start := hookSample(t, "PreInvocation")
	start.ArtifactDirectoryPath = edit.ArtifactDirectoryPath
	if got := injected(t, h.Prompt(start, nil)); !strings.HasPrefix(got, "turn started") || !strings.HasSuffix(got, "another AI works here") {
		t.Fatalf("turn start injected %q", got)
	}

	h.ContextUse(edit)
	child := later
	child.ConversationID = "child"
	if got := injected(t, h.Prompt(child, nil)); got != "another AI works here" {
		t.Fatalf("subagent invocation injected %q", got)
	}
}

// 入口が渡す知らせ（PermNotice）は、ターンの頭の呼び出しでだけ会話に足す
func TestPermNoticeAtTheTurnStart(t *testing.T) {
	h, _ := fakeHooks(map[string]string{"api/ai/talked": `{}`})
	h.Annotations = func(string) string { return "" }
	h.PermNotice = func() string { return "status-501" }
	for sample, want := range map[string]string{"PreInvocation": "status-501", "PreInvocation-later": ""} {
		if got := injected(t, h.Prompt(hookSample(t, sample), nil)); got != want {
			t.Errorf("%s: %q", sample, got)
		}
	}
}
