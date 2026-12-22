package program

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// sample は、testdata の、Antigravity が渡したフックの入力の見本
func sample(t *testing.T, name string) Input {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("testdata", name+".json"))
	if err != nil {
		t.Fatal(err)
	}
	return ReadInput(b)
}

// 見本の入力から、名乗る会話・ターンの頭か・続けさせてよいターンの終わりかを読む
func TestInputSamples(t *testing.T) {
	for _, c := range []struct {
		name            string
		event           string
		turnStart, keep bool
		tool            string
	}{
		{"SessionStart", SessionStartName, false, false, ""},
		{"PreInvocation", PreInvocationName, true, false, ""},
		{"PreInvocation-later", PreInvocationName, false, false, ""},
		{"PostToolUse", PostToolUseName, false, false, "mcp_probe_probe_ping"},
		{"Stop", StopName, false, true, ""},
	} {
		in := sample(t, c.name)
		if in.HookEventName != c.event || in.Session() == "" || in.Subagent() || in.TurnStart() != c.turnStart || in.KeepableTurnEnd() != c.keep || in.ToolCall.Name != c.tool {
			t.Errorf("%s: %+v", c.name, in)
		}
		if in.ModelName == "" || in.TranscriptPath == "" || in.ArtifactDirectoryPath == "" {
			t.Errorf("%s: model %q, transcript %q, artifacts %q", c.name, in.ModelName, in.TranscriptPath, in.ArtifactDirectoryPath)
		}
	}
}

// サブエージェントの会話は、一番上の会話の id で名乗る
func TestSubagentNamesTheRootConversation(t *testing.T) {
	in := Input{ConversationID: "child", RootConversationID: "root"}
	if !in.Subagent() || in.Session() != "root" {
		t.Errorf("%+v: subagent %v, session %q", in, in.Subagent(), in.Session())
	}
	if in := (Input{ConversationID: "only"}); in.Subagent() || in.Session() != "only" {
		t.Errorf("%+v", in)
	}
}

// 利用者が中断したターン・続けさせた続きのターン・まだ動いている会話の終わりは続けさせない
func TestKeepableTurnEnd(t *testing.T) {
	base := sample(t, "Stop")
	for _, c := range []struct {
		name string
		edit func(*Input)
	}{
		{"cancelled", func(in *Input) { in.TerminationReason = "USER_CANCELED" }},
		{"not idle", func(in *Input) { in.FullyIdle = false }},
	} {
		in := base
		c.edit(&in)
		if in.KeepableTurnEnd() {
			t.Errorf("%s: keepable", c.name)
		}
	}
}

// 答えは、Antigravity が読む項目だけの JSON（知らない項目があると、出力ごと捨てられる）
func TestAnswers(t *testing.T) {
	strict := func(b []byte, v any) error {
		d := json.NewDecoder(bytes.NewReader(b))
		d.DisallowUnknownFields()
		return d.Decode(v)
	}
	var inject struct {
		InjectSteps []struct {
			SystemMessage struct {
				SystemMessage string `json:"systemMessage"`
			} `json:"systemMessage"`
		} `json:"injectSteps"`
	}
	if err := strict(Inject("hello"), &inject); err != nil || len(inject.InjectSteps) != 1 || inject.InjectSteps[0].SystemMessage.SystemMessage != "hello" {
		t.Errorf("inject: %s %v", Inject("hello"), err)
	}
	if got := string(Inject(" \n")); got != string(Empty) || strings.TrimSpace(got) != "{}" {
		t.Errorf("empty inject: %q", got)
	}
	var keep struct {
		Decision string `json:"decision"`
		Reason   string `json:"reason"`
	}
	if err := strict(KeepTurnGoing("go on"), &keep); err != nil || keep.Decision != "continue" || keep.Reason != "go on" {
		t.Errorf("keep: %s %v", KeepTurnGoing("go on"), err)
	}
}

// 会話のモデルは、書き留めた物と違うときだけ変わったとする
func TestModelChanged(t *testing.T) {
	dir := t.TempDir()
	if !ModelChanged(dir, "a") {
		t.Error("not changed before it was remembered")
	}
	RememberModel(dir, "a")
	if ModelChanged(dir, "a") || !ModelChanged(dir, "b") || ModelChanged(dir, "") || ModelChanged("", "a") {
		t.Error("changed for the remembered model, or not for another")
	}
}

// プラグインの一覧の形は決まっていないので、どこにあっても matomezu の物を読む。無ければ版が空
func TestPluginStatus(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	t.Setenv("USERPROFILE", os.Getenv("HOME"))
	for _, c := range []struct {
		name, data, version string
		enabled             bool
	}{
		{"list", `[{"name":"other","version":"9"},{"name":"matomezu","version":"1.2.3","enabled":false}]`, "1.2.3", false},
		{"wrapped", `{"plugins":[{"id":"matomezu@local","version":"1.2.3"}]}`, "1.2.3", true},
		{"keyed", `{"plugins":{"matomezu":{"version":"1.2.3","disabled":true}}}`, "1.2.3", false},
		{"absent", `{"plugins":[{"name":"other","version":"9"}]}`, "", false},
	} {
		v, enabled, err := PluginStatus([]byte(c.data))
		if err != nil || v != c.version || enabled != c.enabled {
			t.Errorf("%s: %q %v %v", c.name, v, enabled, err)
		}
	}
	if v, _, err := PluginStatus([]byte("not json")); err != nil || v != "" {
		t.Errorf("broken list: %q %v", v, err)
	}
	// 一覧から読めなければ、入れたプラグインのフォルダの版
	dir := filepath.Join(os.Getenv("HOME"), ".gemini", "config", "plugins", PluginName)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "plugin.json"), []byte(`{"name":"matomezu","version":"2.0.0"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	for _, data := range []string{`{"plugins":[{"name":"other"}]}`, `{"items":[{"name":"matomezu"}]}`, "not json"} {
		if v, enabled, err := PluginStatus([]byte(data)); err != nil || v != "2.0.0" || !enabled {
			t.Errorf("%s: %q %v %v", data, v, enabled, err)
		}
	}
}

// 外すコマンドと、有効・無効にするコマンドが名指すプラグインは、plugin.json の名前
func TestRemoveNamesThePlugin(t *testing.T) {
	b, err := os.ReadFile("../plugin.json")
	if err != nil {
		t.Fatal(err)
	}
	var m struct {
		Name    string `json:"name"`
		Version string `json:"version"`
	}
	if err := json.Unmarshal(b, &m); err != nil || m.Version == "" {
		t.Fatalf("plugin.json: %v %+v", err, m)
	}
	if got := Remove[0][len(Remove[0])-1]; got != m.Name || Remove[0][0] != "agy" {
		t.Errorf("remove %q, want %q", Remove[0], m.Name)
	}
	for _, enabled := range []bool{true, false} {
		if args := SetEnabledArgs(enabled); args[len(args)-1] != m.Name {
			t.Errorf("enable %v: %q", enabled, args)
		}
	}
}

// hooks.json は、プラグインの名前の下に、matomezu が受けるイベントだけを並べ、どの行も matomezu antigravity hook を呼ぶ
func TestHooksCallMatomezu(t *testing.T) {
	b, err := os.ReadFile("../hooks.json")
	if err != nil {
		t.Fatal(err)
	}
	type handler struct {
		Type    string `json:"type"`
		Command string `json:"command"`
		Matcher string `json:"matcher"`
		Hooks   []struct {
			Type    string `json:"type"`
			Command string `json:"command"`
		} `json:"hooks"`
	}
	var f map[string]map[string][]handler
	if err := json.Unmarshal(b, &f); err != nil {
		t.Fatal(err)
	}
	events, ok := f[PluginName]
	if !ok || len(f) != 1 {
		t.Fatalf("hooks.json is not under %q: %v", PluginName, f)
	}
	want := map[string]string{SessionStartName: "model", PreInvocationName: "prompt", PostToolUseName: "context-use", StopName: "stop"}
	if len(events) != len(want) {
		t.Errorf("events %v", events)
	}
	for event, handlers := range events {
		var commands []string
		for _, h := range handlers {
			if h.Command != "" {
				commands = append(commands, h.Command)
			}
			for _, g := range h.Hooks {
				commands = append(commands, g.Command)
			}
		}
		if len(commands) != 1 || commands[0] != "matomezu antigravity hook "+want[event] {
			t.Errorf("%s: %q", event, commands)
		}
	}
}

// 空の CLIプロンプトは、一番下の行の「? for shortcuts」で見る（ターンの間・許可の画面・コマンドの一覧は「esc to cancel」、字があるときは何も出ない）
func TestPromptShown(t *testing.T) {
	status := "                    auto · Gemini Neon · high"
	cases := []struct {
		rows []string
		want bool
	}{
		{[]string{">", "─────", "? for shortcuts" + status, ""}, true},
		{[]string{">", "─────", "esc to cancel" + status}, false},
		{[]string{"> x", "─────", status}, false},
		{nil, false},
	}
	for _, c := range cases {
		if got := PromptShown(c.rows); got != c.want {
			t.Errorf("PromptShown(%q) = %v, want %v", c.rows, got, c.want)
		}
	}
}

// サブエージェントの会話のフックは、一番上の会話のターンの頭にも終わりにもしない
func TestRunEventSubagent(t *testing.T) {
	sub := Input{ConversationID: "child", RootConversationID: "root"}
	for _, name := range []string{"PreInvocation", "Stop"} {
		sub.HookEventName = name
		if got := RunEvent(sub); got != RunEventTool {
			t.Errorf("%s of a subagent: %s, want %s", name, got, RunEventTool)
		}
	}
}

// 利用者が MCP の設定に手で書いた、matomezu を起動する項目を見分ける（壊れた設定は無しとする）
func TestHandWrittenServers(t *testing.T) {
	cases := []struct {
		name, data string
		want       []string
	}{
		{"hand-written", `{"mcpServers":{"other":{"command":"npx"},"mz":{"command":"/home/user/.dev-home/matomezu","args":["mcp"]},"win":{"command":"C:\\Users\\u\\matomezu.exe"}}}`, []string{"mz", "win"}},
		{"none", `{"mcpServers":{"other":{"command":"npx"}}}`, nil},
		{"broken", `{"mcpServers":`, nil},
	}
	for _, c := range cases {
		if got := HandWrittenServers([]byte(c.data)); !slices.Equal(got, c.want) {
			t.Errorf("%s: %v, want %v", c.name, got, c.want)
		}
	}
}

// CLI の本体（agy）だけが、セッションと同じだけ生きるプロセスを名乗る（デスクトップ版のハブ・分からない名前は名乗らない）
func TestSessionEndsWith(t *testing.T) {
	for name, want := range map[string]string{"agy": "program", "language_server": "", "language_server_linux_x64": "", "": ""} {
		if got := SessionEndsWith(name); got != want {
			t.Errorf("%q: got %q, want %q", name, got, want)
		}
	}
}

// 名前の末尾の effort だけを分ける。知らない末尾と、effort だけの名前は残す
func TestSplitModel(t *testing.T) {
	for _, c := range [][3]string{
		{"gemini-4-neon-high", "gemini-4-neon", "high"},
		{"gemini-4-hydrogen-tiered-xhigh", "gemini-4-hydrogen-tiered", "xhigh"},
		{"gemini-4-carbon", "gemini-4-carbon", ""},
		{"gemini-4-neon-max", "gemini-4-neon-max", ""},
		{"high", "high", ""},
		{"-high", "-high", ""},
	} {
		if model, effort := SplitModel(c[0]); model != c[1] || effort != c[2] {
			t.Errorf("%s: %q, %q", c[0], model, effort)
		}
	}
}
