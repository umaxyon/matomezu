package main

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/clients/agenthook"
	agyhub "github.com/umaxyon/matomezu/clients/antigravity/hub"
	agyprogram "github.com/umaxyon/matomezu/clients/antigravity/program"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/home"
)

// agySample は、clients/antigravity/program/testdata の、Antigravity が渡したフックの入力の見本（成果物のフォルダと作業のフォルダは t の一時フォルダ）
func agySample(t *testing.T, name string) agyprogram.Input {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("..", "..", "clients", "antigravity", "program", "testdata", name+".json"))
	if err != nil {
		t.Fatal(err)
	}
	in := agyprogram.ReadInput(b)
	in.ArtifactDirectoryPath = t.TempDir()
	in.Cwd = t.TempDir()
	return in
}

// agyCall は、作り物の常駐が受けた呼び出し
type agyCall struct {
	path string
	body map[string]any
}

// agyPrompt は、部品が新しくないときの話しかけのフック
func agyPrompt(h agyHooks, in agyprogram.Input) []byte { return h.prompt(in, nil) }

// noRunPorts は、matomezu run の外の口
func noRunPorts() agenthook.RunPorts {
	return agenthook.RunPorts{
		Notify: func(_, _, _ string) {}, Away: func() bool { return false }, Pending: func() bool { return false }, RefreshModes: func() []string { return nil },
		ClearThen: func(_, _ string) {}, Compact: func(string) {},
	}
}

// fakeAgyHooks は、答え replies（パス → 答えの JSON）を返す作り物の常駐を使う口と、受けた呼び出し
func fakeAgyHooks(replies map[string]string) (agyHooks, *[]agyCall) {
	calls := &[]agyCall{}
	return agyHooks{
		Ports: agenthook.Ports{
			API: func(path string) agenthook.API {
				return func(body []byte) ([]byte, error) {
					var b map[string]any
					_ = json.Unmarshal(body, &b)
					*calls = append(*calls, agyCall{path, b})
					return []byte(replies[path]), nil
				}
			},
			Git:             liveGit(),
			Annotations:     func(string) string { return "a note waits" },
			RenameWorkspace: func(dir, name string) {},
			Host:            func() string { return "" },
		},
		run: noRunPorts(),
	}, calls
}

// agyInjected は、フックの答えが会話に足す文（足さなければ空。Antigravity が読まない項目があれば誤り）
func agyInjected(t *testing.T, out []byte) string {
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
func TestAntigravityHooks(t *testing.T) {
	replies := map[string]string{
		"api/ai/talked":      `{"welcomes":[{"message":"joined","forAi":"you joined"}],"forAi":"a message came"}`,
		"api/ai/handoff-due": `{"text":"go on with the work"}`,
	}
	cases := []struct {
		name   string
		sample string
		edit   func(*agyprogram.Input)
		run    func(agyHooks, agyprogram.Input) []byte
		paths  []string
		inject []string // 会話に足す文に入る物（無ければ足さない）
		keep   string   // ターンを続けさせる訳（無ければ続けさせない）
	}{
		{name: "session start", sample: "SessionStart", run: agyHooks.model, paths: []string{"api/ai/model", "api/ai/context-use"}},
		{name: "turn start", sample: "PreInvocation", run: agyPrompt, paths: []string{"api/ai/model", "api/ai/talked"},
			inject: []string{"a message came", "you joined", "a note waits"}},
		{name: "later call", sample: "PreInvocation-later", run: agyPrompt, paths: []string{"api/ai/model"}},
		{name: "subagent turn", sample: "PreInvocation", edit: func(in *agyprogram.Input) { in.ConversationID = "child" }, run: agyPrompt},
		{name: "tool used", sample: "PostToolUse", run: agyHooks.contextUse, paths: []string{"api/ai/context-use"}},
		{name: "subagent tool used", sample: "PostToolUse", edit: func(in *agyprogram.Input) { in.ConversationID = "child" }, run: agyHooks.contextUse, paths: []string{"api/ai/context-use"}},
		{name: "turn end", sample: "Stop", run: agyHooks.stop, paths: []string{"api/ai/work-title", "api/ai/context-use", "api/ai/handoff-due"}, keep: "go on with the work"},
		{name: "kept turn end", sample: "Stop", edit: func(in *agyprogram.Input) { in.ContinuationActive = true }, run: agyHooks.stop,
			paths: []string{"api/ai/work-title", "api/ai/context-use", aiwire.RefreshReadyPath}},
		{name: "cancelled turn end", sample: "Stop", edit: func(in *agyprogram.Input) { in.TerminationReason = "USER_CANCELED" }, run: agyHooks.stop,
			paths: []string{"api/ai/work-title", "api/ai/context-use"}},
	}
	for _, c := range cases {
		in := agySample(t, c.sample)
		if c.edit != nil {
			c.edit(&in)
		}
		h, calls := fakeAgyHooks(replies)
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
		text := agyInjected(t, out)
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
func TestAntigravityHookBodies(t *testing.T) {
	h, calls := fakeAgyHooks(nil)
	h.model(agySample(t, "SessionStart"))
	h.contextUse(agySample(t, "PostToolUse"))
	h.stop(agySample(t, "Stop"))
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
func TestAntigravitySubagentTool(t *testing.T) {
	h, calls := fakeAgyHooks(nil)
	in := agySample(t, "PostToolUse")
	in.ConversationID = "child"
	h.contextUse(in)
	if len(*calls) != 1 {
		t.Fatalf("calls %v", *calls)
	}
	body := (*calls)[0].body
	if _, read := body["contextUse"]; read || body["event"] != "tool-used" || body["sessionId"] != in.RootConversationID {
		t.Errorf("body %v", body)
	}
}

// 常駐が立っていない間は、モデルを書き留めず、立ったあとの呼び出しで知らせる
func TestAntigravityModelAfterServerStarts(t *testing.T) {
	in := agySample(t, "SessionStart")
	down := agyHooks{Ports: agenthook.Ports{API: func(string) agenthook.API { return nil }, Annotations: func(string) string { return "" }, Host: func() string { return "" }}, run: noRunPorts()}
	down.model(in)
	h, calls := fakeAgyHooks(nil)
	later := agySample(t, "PreInvocation-later")
	later.ArtifactDirectoryPath = in.ArtifactDirectoryPath
	h.prompt(later, nil)
	if len(*calls) != 1 || (*calls)[0].path != "api/ai/model" {
		t.Errorf("calls %v", *calls)
	}
}

// 同じモデルなら、ターンの途中の呼び出しでは知らせ直さず、次のターンの頭では知らせ直す（常駐が起動し直して忘れていることがある）
func TestAntigravityModelOnlyWhenChanged(t *testing.T) {
	h, calls := fakeAgyHooks(nil)
	in := agySample(t, "SessionStart")
	h.model(in)
	later := agySample(t, "PreInvocation-later")
	later.ArtifactDirectoryPath = in.ArtifactDirectoryPath
	h.prompt(later, nil)
	later.ModelName = "gemini-4-neon-low"
	h.prompt(later, nil)
	next := agySample(t, "PreInvocation")
	next.ArtifactDirectoryPath, next.ModelName = in.ArtifactDirectoryPath, later.ModelName
	h.prompt(next, nil)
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
func TestAntigravityHooksWithoutServer(t *testing.T) {
	h := agyHooks{Ports: agenthook.Ports{API: func(string) agenthook.API { return nil }, Annotations: func(string) string { return "" }, Host: func() string { return "" }}, run: noRunPorts()}
	for name, run := range map[string]func(agyHooks, agyprogram.Input) []byte{
		"SessionStart": agyHooks.model, "PreInvocation": agyPrompt, "PostToolUse": agyHooks.contextUse, "Stop": agyHooks.stop,
	} {
		if out := run(h, agySample(t, name)); !bytes.Equal(out, agyprogram.Empty) {
			t.Errorf("%s: %q", name, out)
		}
	}
}

// 部品の行を読めなかったときは、会話の始まりとターンの頭の呼び出しでだけ原因を会話に足す
func TestAntigravityPartFailed(t *testing.T) {
	for _, c := range []struct {
		sample string
		inject bool
	}{{"SessionStart", true}, {"PreInvocation", true}, {"PreInvocation-later", false}, {"PostToolUse", false}, {"Stop", false}} {
		var out bytes.Buffer
		writeAgyPartFailed(&out, agySample(t, c.sample), "update matomezu")
		if got := agyInjected(t, out.Bytes()); (got == "update matomezu") != c.inject || (!c.inject && got != "") {
			t.Errorf("%s: %q", c.sample, got)
		}
	}
}

// 開発の実行ファイルへ起動し直した子は、標準入力でなく、親が読んで環境変数に入れた入力を読む
func TestStdinAgyInputFromParent(t *testing.T) {
	t.Setenv(agyHookInputEnv, `{"hookEventName":"PreInvocation","conversationId":"c1","invocationNum":2}`)
	in := stdinAgyInput()
	if in.HookEventName != "PreInvocation" || in.ConversationID != "c1" || in.InvocationNum != 2 {
		t.Fatalf("got %+v", in)
	}
}

// matomezu run の中では、フックが出来事を知らせる: ターンの頭は turn、続く呼び出しとツールは tool、会話の始まりは session。
// ターンの終わりの idle は、AI を続けさせないときだけ知らせる（続けさせたターンは動いている）
func TestAntigravityHooksTellRun(t *testing.T) {
	cases := []struct {
		name    string
		sample  string
		run     func(agyHooks, agyprogram.Input) []byte
		handoff string
		want    []string
	}{
		{"turn start", "PreInvocation", agyPrompt, "", []string{"turn"}},
		{"later call", "PreInvocation-later", agyPrompt, "", []string{"tool"}},
		{"conversation start", "SessionStart", agyHooks.model, "", []string{"session"}},
		{"tool used", "PostToolUse", agyHooks.contextUse, "", []string{"tool"}},
		{"turn end", "Stop", agyHooks.stop, "", []string{"idle"}},
		{"turn kept going", "Stop", agyHooks.stop, `{"text":"go on with the work"}`, nil},
	}
	for _, c := range cases {
		h, _ := fakeAgyHooks(map[string]string{"api/ai/handoff-due": c.handoff})
		var told []string
		h.run.Notify = func(event, session, _ string) {
			if session == "" {
				t.Errorf("%s: %s without the session", c.name, event)
			}
			told = append(told, event)
		}
		c.run(h, agySample(t, c.sample))
		if !slices.Equal(told, c.want) {
			t.Errorf("%s: told %v, want %v", c.name, told, c.want)
		}
	}
}

// 許可が足りなければ訊いてから書き、断られたら書かずに直し方を返す。足りていれば訊かない
func TestAgyAllowTools(t *testing.T) {
	f := agyprogram.SharedAllows(t.TempDir())
	if got := agyAllowTools(f, func(string) bool { return false }); got != agyprogram.AllowFixText {
		t.Fatalf("refused: %q", got)
	}
	if _, err := os.Stat(f.Path); err == nil {
		t.Fatal("wrote the settings though refused")
	}
	// 訊いている間にアプリが書いた物は残る
	app := func(question string) bool {
		if !strings.Contains(question, f.Path) {
			t.Errorf("the question does not name the file: %q", question)
		}
		_ = os.MkdirAll(filepath.Dir(f.Path), 0o755)
		return os.WriteFile(f.Path, []byte(`{"plugins":{"by-app":{}}}`), 0o600) == nil
	}
	if got := agyAllowTools(f, app); got != agyprogram.AllowedText {
		t.Fatalf("allowed: %q", got)
	}
	if data, _ := os.ReadFile(f.Path); !strings.Contains(string(data), "by-app") {
		t.Fatalf("lost what the app wrote: %s", data)
	}
	asked := false
	if got := agyAllowTools(f, func(string) bool { asked = true; return true }); got != "" || asked {
		t.Fatalf("again: %q asked=%v", got, asked)
	}
}

// プラグインを外すと、書いた許可を消したファイルだけを伝え、読めない設定は触らずに直し方を伝える
func TestAgyForgetTools(t *testing.T) {
	dir := t.TempDir()
	shared, cli := agyprogram.SharedAllows(dir), agyprogram.CLIAllows(dir)
	if got := agyForgetTools(shared, cli); len(got) != 0 {
		t.Fatalf("nothing written: %q", got)
	}
	agyAllowTools(shared, func(string) bool { return true })
	_ = os.MkdirAll(filepath.Dir(cli.Path), 0o755)
	_ = os.WriteFile(cli.Path, []byte(`{broken`), 0o600)
	got := agyForgetTools(shared, cli)
	if len(got) != 2 || !strings.HasPrefix(got[0], "removed") || !strings.Contains(got[1], cli.Path) || !strings.HasPrefix(got[1], "could not") {
		t.Fatalf("told %q", got)
	}
	if data, _ := os.ReadFile(cli.Path); string(data) != "{broken" {
		t.Fatalf("changed the settings it could not read: %s", data)
	}
}

// Antigravity の MCP は、選んだセッションの終わりを名乗り、呼び出しの _meta で会話を運ぶ
func TestAntigravityMCP(t *testing.T) {
	c := antigravityMCP("program", "/work")
	if c.SessionEndsWith != "program" || !c.sessions || c.DevDir != "/work" || !slices.Equal(c.MetaSession, agyprogram.MetaSession) || c.metaOwn != agyprogram.MetaOwnSession {
		t.Fatalf("%+v", c)
	}
	if antigravityMCP("", "/work").SessionEndsWith != "" {
		t.Fatal("named the end of the session")
	}
}

// CLI では matomezu run が知らせを渡す。Windows の実行ファイル名でもサイドカーは待つ
func TestAntigravitySidecarWatches(t *testing.T) {
	for _, c := range []struct {
		host, name string
		watch      bool
	}{
		{"", "", false},
		{"42", "agy", false},
		{"42", "agy.exe", false},
		{"42", "AGY.EXE", false},
		{"42", "language_server_windows_x64.exe", true},
	} {
		if got := antigravitySidecarWatches(c.host, c.name); got != c.watch {
			t.Errorf("host %q name %q: watch = %v, want %v", c.host, c.name, got, c.watch)
		}
	}
}

// サイドカーが検出した許可待ちの始まり・終わりを POST /api/ai/context-use に送る
func TestPostAgyPermission(t *testing.T) {
	var bodies []map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/ai/context-use" {
			t.Errorf("path = %s", r.URL.Path)
		}
		var b map[string]any
		_ = json.NewDecoder(r.Body).Decode(&b)
		bodies = append(bodies, b)
		_, _ = w.Write([]byte(`{}`))
	}))
	defer srv.Close()
	s := &home.Server{URL: srv.URL + "/"}
	postAgyPermission(s, "42", "conv-1", aiwire.EventPermissionAsked, "call_1")
	postAgyPermission(s, "42", "conv-1", aiwire.EventPermissionAnswered, "")
	if len(bodies) != 2 {
		t.Fatalf("bodies = %v", bodies)
	}
	if bodies[0]["sessionId"] != "conv-1" || bodies[0]["event"] != aiwire.EventPermissionAsked || bodies[0]["tool"] != "call_1" || bodies[0]["host"] != "42" {
		t.Fatalf("asked = %v", bodies[0])
	}
	if _, hasTool := bodies[1]["tool"]; hasTool || bodies[1]["event"] != aiwire.EventPermissionAnswered {
		t.Fatalf("answered = %v", bodies[1])
	}
}

// 開発ビルドでは、非公開の口の壊れを 1 度だけターンの頭で AI に伝え、回復または別の壊れで再び伝えられるようにする
func TestAgyPermBrokenNoticeAndLog(t *testing.T) {
	dir := t.TempDir()
	err1 := agyhub.HubError{HubVersion: "hub-2.43.0", Endpoint: "GetSteps", Kind: "status-501"}
	logAgyPerm(dir, "broken: "+err1.String())
	rawLog, err := os.ReadFile(filepath.Join(dir, agyPermLogFile))
	if err != nil || !strings.Contains(string(rawLog), "status-501") {
		t.Fatalf("log = %q, err = %v", rawLog, err)
	}

	noteAgyPermBroken(dir, err1)
	h, _ := fakeAgyHooks(map[string]string{"api/ai/talked": `{}`})
	h.Annotations = func(string) string { return "" }
	h.permNotice = func() string { return takeAgyPermBrokenNotice(dir) }

	// 1 回目のターン開始で 1 度だけ会話に足す
	out1 := agyInjected(t, h.prompt(agySample(t, "PreInvocation"), nil))
	if !strings.Contains(out1, "status-501") {
		t.Fatalf("first turn notice = %q", out1)
	}
	// 2 回目（同じ壊れの再記録後も含む）は繰り返さない
	noteAgyPermBroken(dir, err1)
	if out2 := agyInjected(t, h.prompt(agySample(t, "PreInvocation"), nil)); out2 != "" {
		t.Fatalf("second turn notice should be empty, got %q", out2)
	}
	// 回復後に再び壊れたらもう一度伝える
	clearAgyPermBroken(dir)
	noteAgyPermBroken(dir, err1)
	if out3 := agyInjected(t, h.prompt(agySample(t, "PreInvocation"), nil)); !strings.Contains(out3, "status-501") {
		t.Fatalf("after recovery notice = %q", out3)
	}
}

// CLI（matomezu run）では prompt が clear/compact を名乗り、stop で refresh-due に応じて typeAfterClear / typeCompact を呼ぶ。
// matomezu run が頼みを待っている（pending）ときは handoff-due も refresh-due も呼ばない
func TestAntigravityCLIRefreshAndCompact(t *testing.T) {
	inPrompt := agySample(t, "PreInvocation")
	h, calls := fakeAgyHooks(map[string]string{"api/ai/talked": `{}`})
	h.run.RefreshModes = func() []string { return []string{aiwire.RefreshClear, aiwire.RefreshCompact} }
	h.prompt(inPrompt, nil)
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
	hClear, _ := fakeAgyHooks(map[string]string{"api/ai/refresh-due": `{"mode":"clear","text":"matomezu: refreshed"}`})
	hClear.run.RefreshModes = func() []string { return []string{aiwire.RefreshClear} }
	hClear.run.ClearThen = func(_, text string) { cleared = text }
	hClear.stop(agySample(t, "Stop"))
	if cleared != "matomezu: refreshed" {
		t.Fatalf("cleared = %q", cleared)
	}

	// compact
	compactedCalled := false
	hCompact, _ := fakeAgyHooks(map[string]string{"api/ai/refresh-due": `{"mode":"compact"}`})
	hCompact.run.RefreshModes = func() []string { return []string{aiwire.RefreshCompact} }
	hCompact.run.Compact = func(string) { compactedCalled = true }
	hCompact.stop(agySample(t, "Stop"))
	if !compactedCalled {
		t.Fatal("compact was not called")
	}

	// matomezu run が頼みを待っていれば handoff-due も refresh-due も呼ばない
	hPending, pCalls := fakeAgyHooks(map[string]string{"api/ai/handoff-due": `{"text":"keep"}`, "api/ai/refresh-due": `{"mode":"clear","text":"x"}`})
	hPending.run.Pending = func() bool { return true }
	hPending.run.RefreshModes = func() []string { return []string{aiwire.RefreshClear} }
	hPending.run.ClearThen = func(_, _ string) { t.Fatal("clearThen should not run while pending") }
	hPending.stop(agySample(t, "Stop"))
	for _, c := range *pCalls {
		if c.path == "api/ai/handoff-due" || c.path == "api/ai/refresh-due" {
			t.Fatalf("unexpected %s while pending", c.path)
		}
	}
}

// /compact 完了の Stop（TERMINAL_CUSTOM_HOOK + 新規 CHECKPOINT）で compacted と RunEventCompacted を通知し、
// 次の PreInvocation（ターン頭・途中とも）で新規 CHECKPOINT を検知して参加文を 1 度だけ注入する
func TestAntigravityCheckpointCompactedFlow(t *testing.T) {
	dir := t.TempDir()
	tp := filepath.Join(dir, "transcript_full.jsonl")
	if err := os.WriteFile(tp, []byte("{\"step_index\":4,\"type\":\"CHECKPOINT\"}\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	stopIn := agySample(t, "Stop")
	stopIn.ArtifactDirectoryPath = dir
	stopIn.TranscriptPath = tp
	stopIn.TerminationReason = "TERMINAL_CUSTOM_HOOK"

	h, calls := fakeAgyHooks(map[string]string{"api/ai/compacted": `{"text":"rejoined after compact"}`})
	var runEvents []string
	h.run.Notify = func(ev, _, _ string) { runEvents = append(runEvents, ev) }
	h.stop(stopIn)
	if !slices.Equal(runEvents, []string{agyprogram.RunEventCompacted}) {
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
	later := agySample(t, "PreInvocation-later")
	later.ArtifactDirectoryPath = dir
	later.TranscriptPath = tp
	h2, _ := fakeAgyHooks(map[string]string{"api/ai/compacted": `{"text":"rejoined after compact"}`})
	if out := agyInjected(t, h2.prompt(later, nil)); !strings.Contains(out, "rejoined after compact") {
		t.Fatalf("first PreInvocation after checkpoint = %q", out)
	}
	if out := agyInjected(t, h2.prompt(later, nil)); out != "" {
		t.Fatalf("second PreInvocation should not duplicate compacted text, got %q", out)
	}
}

// 会話のコンパクトのコマンドのターンは、利用者が話しかけたと知らせず、待つ文も使わずに次のターンへ残す
func TestAntigravityCompactTurnIsNotATalk(t *testing.T) {
	dir := t.TempDir()
	in := agySample(t, "PreInvocation")
	in.ArtifactDirectoryPath = dir
	in.LastUserInput = "/compact"
	agyprogram.HoldWorktreeNotice(dir, "held notice")
	h, calls := fakeAgyHooks(map[string]string{"api/ai/talked": `{}`})
	var runEvents []string
	h.run.Notify = func(ev, _, _ string) { runEvents = append(runEvents, ev) }
	if out := h.prompt(in, nil); !bytes.Equal(out, agyprogram.Empty) || len(*calls) != 0 {
		t.Fatalf("out = %s, calls = %v", out, *calls)
	}
	if !slices.Equal(runEvents, []string{agyprogram.RunEventTurn}) {
		t.Fatalf("runEvents = %v", runEvents)
	}
	in.LastUserInput = "/compact is a command, right?"
	if out := agyInjected(t, h.prompt(in, nil)); !strings.Contains(out, "held notice") || !slices.ContainsFunc(*calls, func(c agyCall) bool { return c.path == "api/ai/talked" }) {
		t.Fatalf("next turn = %q, calls = %v", out, *calls)
	}
}

// サイドカーは、文の無い会話のコンパクトの頼みもハブに渡し、失敗を compact として知らせる。常駐とのつなぎが切れたら失敗とは知らせない
func TestAgyRefreshRunnerCompacts(t *testing.T) {
	for _, c := range []struct {
		name    string
		address string
		cut     bool
		want    []string
	}{
		{"failure", "example.com:443", false, []string{"c1:compact:failed"}},
		{"connection cut", "127.0.0.1:1", true, nil},
	} {
		t.Run(c.name, func(t *testing.T) {
			r := newAgyRefreshRunner(agyhub.Client{Address: c.address, Token: "secret-tok"}, nil, t.TempDir())
			acks := make(chan string, 4)
			r.ack = func(_ *home.Server, session, mode, result string) { acks <- session + ":" + mode + ":" + result }
			r.compacted = func(_ *home.Server, session string) { acks <- session + ":compacted" }
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			if c.cut {
				cancel()
			}
			r.handle(ctx, nil, aiwire.WatchRefresh{Session: "c1", Mode: aiwire.RefreshCompact})
			deadline := time.Now().Add(3 * time.Second)
			for r.busy() && time.Now().Before(deadline) {
				time.Sleep(time.Millisecond)
			}
			close(acks)
			var got []string
			for a := range acks {
				got = append(got, a)
			}
			if !slices.Equal(got, c.want) {
				t.Fatalf("acks = %v, want %v", got, c.want)
			}
		})
	}
}

// サイドカーは失敗時に鍵を漏らさずログを残し、refresh-ack（failed）を送る
func TestAgyRefreshRunnerFailureAcksAndLogs(t *testing.T) {
	homeDir := t.TempDir()
	var acks []string
	r := newAgyRefreshRunner(
		agyhub.Client{Address: "example.com:443", Token: "secret-tok", HubVersion: "2.43.0"},
		func(string) string { return "gemini-4-neon-high" },
		homeDir,
	)
	r.ack = func(_ *home.Server, session, mode, result string) {
		acks = append(acks, session+":"+mode+":"+result)
	}
	r.runOne(t.Context(), nil, aiwire.WatchRefresh{Session: "c1", Mode: aiwire.RefreshClear, Text: "matomezu: refreshed"})
	if !slices.Equal(acks, []string{"c1:clear:failed"}) {
		t.Fatalf("acks = %v", acks)
	}
	raw, err := os.ReadFile(filepath.Join(homeDir, agyRefreshLogFile))
	if err != nil || !strings.Contains(string(raw), "non-loopback") || strings.Contains(string(raw), "secret-tok") {
		t.Fatalf("log = %q err=%v", raw, err)
	}
}

// 大きな入力でも、末尾の会話 ID まで読む。
func TestStdinAgyInputLarge(t *testing.T) {
	t.Setenv(agyHookInputEnv, "")
	t.Setenv(reexecEnv, "1")
	t.Setenv(home.EnvHome, t.TempDir())
	f, err := os.CreateTemp(t.TempDir(), "hook")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if _, err := f.WriteString(`{"lastUserInput":"` + strings.Repeat("a", 1<<20) + `","conversationId":"large"}`); err != nil {
		t.Fatal(err)
	}
	if _, err := f.Seek(0, 0); err != nil {
		t.Fatal(err)
	}
	old := os.Stdin
	os.Stdin = f
	defer func() { os.Stdin = old }()
	if in := stdinAgyInput(); in.ConversationID != "large" || len(in.LastUserInput) != 1<<20 {
		t.Fatalf("id=%q input length=%d", in.ConversationID, len(in.LastUserInput))
	}
}
