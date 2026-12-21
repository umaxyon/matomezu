package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	agyprogram "github.com/umaxyon/matomezu/clients/antigravity/program"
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

// fakeAgyHooks は、答え replies（パス → 答えの JSON）を返す作り物の常駐を使う口と、受けた呼び出し
func fakeAgyHooks(replies map[string]string) (agyHooks, *[]agyCall) {
	calls := &[]agyCall{}
	return agyHooks{
		api: func(path string) hookAPI {
			return func(body []byte) ([]byte, error) {
				var b map[string]any
				_ = json.Unmarshal(body, &b)
				*calls = append(*calls, agyCall{path, b})
				return []byte(replies[path]), nil
			}
		},
		notes: func(string) string { return "a note waits" },
		ren:   func(dir, name string) {},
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
		{name: "turn start", sample: "PreInvocation", run: agyHooks.prompt, paths: []string{"api/ai/model", "api/ai/talked"},
			inject: []string{"a message came", "you joined", "a note waits"}},
		{name: "later call", sample: "PreInvocation-later", run: agyHooks.prompt, paths: []string{"api/ai/model"}},
		{name: "subagent turn", sample: "PreInvocation", edit: func(in *agyprogram.Input) { in.ConversationID = "child" }, run: agyHooks.prompt},
		{name: "tool used", sample: "PostToolUse", run: agyHooks.contextUse, paths: []string{"api/ai/context-use"}},
		{name: "subagent tool used", sample: "PostToolUse", edit: func(in *agyprogram.Input) { in.ConversationID = "child" }, run: agyHooks.contextUse, paths: []string{"api/ai/context-use"}},
		{name: "turn end", sample: "Stop", run: agyHooks.stop, paths: []string{"api/ai/work-title", "api/ai/context-use", "api/ai/handoff-due"}, keep: "go on with the work"},
		{name: "kept turn end", sample: "Stop", edit: func(in *agyprogram.Input) { in.ContinuationActive = true }, run: agyHooks.stop,
			paths: []string{"api/ai/work-title", "api/ai/context-use"}},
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
		{"api/ai/model", "model", "gemini-4-neon-high"},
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
		if tool, _ := c.body["tool"].(string); c.body["event"] == "tool-used" && tool == "" {
			t.Errorf("tool key %v", c.body["tool"])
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
	down := agyHooks{api: func(string) hookAPI { return nil }, notes: func(string) string { return "" }}
	down.model(in)
	h, calls := fakeAgyHooks(nil)
	later := agySample(t, "PreInvocation-later")
	later.ArtifactDirectoryPath = in.ArtifactDirectoryPath
	h.prompt(later)
	if len(*calls) != 1 || (*calls)[0].path != "api/ai/model" {
		t.Errorf("calls %v", *calls)
	}
}

// 同じモデルの続きの呼び出しでは、モデルを知らせ直さない
func TestAntigravityModelOnlyWhenChanged(t *testing.T) {
	h, calls := fakeAgyHooks(nil)
	in := agySample(t, "SessionStart")
	h.model(in)
	later := agySample(t, "PreInvocation-later")
	later.ArtifactDirectoryPath = in.ArtifactDirectoryPath
	h.prompt(later)
	later.ModelName = "gemini-4-neon-low"
	h.prompt(later)
	var models []any
	for _, c := range *calls {
		if c.path == "api/ai/model" {
			models = append(models, c.body["model"])
		}
	}
	if !slices.Equal(models, []any{"gemini-4-neon-high", "gemini-4-neon-low"}) {
		t.Errorf("models %v", models)
	}
}

// 常駐が立っていなければ、どのフックも何も足さない答えを返す
func TestAntigravityHooksWithoutServer(t *testing.T) {
	h := agyHooks{api: func(string) hookAPI { return nil }, notes: func(string) string { return "" }}
	for name, run := range map[string]func(agyHooks, agyprogram.Input) []byte{
		"SessionStart": agyHooks.model, "PreInvocation": agyHooks.prompt, "PostToolUse": agyHooks.contextUse, "Stop": agyHooks.stop,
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
		{"turn start", "PreInvocation", agyHooks.prompt, "", []string{"turn"}},
		{"later call", "PreInvocation-later", agyHooks.prompt, "", []string{"tool"}},
		{"conversation start", "SessionStart", agyHooks.model, "", []string{"session"}},
		{"tool used", "PostToolUse", agyHooks.contextUse, "", []string{"tool"}},
		{"turn end", "Stop", agyHooks.stop, "", []string{"idle"}},
		{"turn kept going", "Stop", agyHooks.stop, `{"text":"go on with the work"}`, nil},
	}
	for _, c := range cases {
		h, _ := fakeAgyHooks(map[string]string{"api/ai/handoff-due": c.handoff})
		var told []string
		h.run = func(event, session string) {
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
	path := filepath.Join(t.TempDir(), "settings.json")
	if got := agyAllowTools(path, func(string) bool { return false }); got != agyprogram.AllowFixText {
		t.Fatalf("refused: %q", got)
	}
	if _, err := os.Stat(path); err == nil {
		t.Fatal("wrote the settings though refused")
	}
	if got := agyAllowTools(path, func(string) bool { return true }); got != agyprogram.AllowedText {
		t.Fatalf("allowed: %q", got)
	}
	asked := false
	if got := agyAllowTools(path, func(string) bool { asked = true; return true }); got != "" || asked {
		t.Fatalf("again: %q asked=%v", got, asked)
	}
}

// Antigravity の MCP は、選んだセッションの終わりを名乗り、呼び出しの _meta で会話を運ぶ
func TestAntigravityMCP(t *testing.T) {
	c := antigravityMCP("program", "/work")
	if c.SessionEndsWith != "program" || !c.sessions || c.DevDir != "/work" || !slices.Equal(c.MetaSession, agyprogram.MetaSession) {
		t.Fatalf("%+v", c)
	}
	if antigravityMCP("", "/work").SessionEndsWith != "" {
		t.Fatal("named the end of the session")
	}
}

// agentAPIFake は、Antigravity のハブの agentapi の代わり（TestMain が MATOMEZU_TEST_DELIVER=agentapi で呼ぶ）: 会話 gone は無く、broken は読めず、本文 refuse は断る。
// 送った本文は MATOMEZU_TEST_AGENTAPI_LOG に書く
func agentAPIFake(args []string) {
	switch {
	case len(args) == 3 && args[1] == "get-conversation-metadata":
		switch args[2] {
		case "gone":
			fmt.Println(`{"response": {}, "error": "rpc error: code = NotFound desc = not_found: trajectory not found"}`)
			os.Exit(1)
		case "broken":
			fmt.Println(`{"response": {}, "error": "rpc error: code = Unavailable desc = connection refused"}`)
			os.Exit(1)
		}
		fmt.Println(`{"response": {"conversationMetadata": {}}}`)
		os.Exit(0)
	case len(args) == 5 && args[1] == "send-message" && args[2] == "--":
		if args[4] == "refuse" {
			os.Exit(1)
		}
		_ = os.WriteFile(os.Getenv("MATOMEZU_TEST_AGENTAPI_LOG"), []byte(args[3]+"\n"+args[4]), 0o644)
		os.Exit(0)
	}
	os.Exit(2)
}

// デスクトップ版のハブの agentapi で、在る会話には送り、無い会話は absent、読めない・断られたら失敗と答える
func TestAgentAPISend(t *testing.T) {
	self, _ := os.Executable()
	log := filepath.Join(t.TempDir(), "sent")
	t.Setenv("MATOMEZU_TEST_DELIVER", "agentapi")
	t.Setenv("MATOMEZU_TEST_AGENTAPI_LOG", log)
	ctx := context.Background()
	if delivered, absent, err := agentAPISend(ctx, self, "c1", "hello\nworld"); !delivered || absent || err != nil {
		t.Fatalf("c1: %v %v %v", delivered, absent, err)
	}
	if b, _ := os.ReadFile(log); string(b) != "c1\nhello\nworld" {
		t.Errorf("sent %q", b)
	}
	if delivered, absent, err := agentAPISend(ctx, self, "gone", "hello"); delivered || !absent || err != nil {
		t.Errorf("gone: %v %v %v", delivered, absent, err)
	}
	for _, c := range [][2]string{{"broken", "hello"}, {"c1", "refuse"}} {
		if delivered, absent, err := agentAPISend(ctx, self, c[0], c[1]); delivered || absent || err == nil {
			t.Errorf("%v: %v %v %v", c, delivered, absent, err)
		}
	}
}
