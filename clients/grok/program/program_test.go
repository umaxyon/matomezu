package program

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestPluginPath(t *testing.T) {
	const claude = `{"name":"matomezu","path":"/home/u/.claude/plugins/cache/matomezu/matomezu/0.2.0","enabled":true}`
	const own = `{"name":"matomezu","path":"/home/u/.grok/installed-plugins/grok-759adc02","enabled":false}`
	const windows = `{"name":"matomezu","path":"C:\\Users\\u\\.grok\\installed-plugins\\grok-1","enabled":true}`
	cases := []struct {
		name, data, path string
		enabled, fails   bool
	}{
		{"only the one of Claude Code", `{"plugins":[` + claude + `]}`, "", false, false},
		{"both", `{"plugins":[` + claude + `,` + own + `]}`, "/home/u/.grok/installed-plugins/grok-759adc02", false, false},
		{"Windows", `{"plugins":[` + windows + `]}`, `C:\Users\u\.grok\installed-plugins\grok-1`, true, false},
		{"none", `{"plugins":[]}`, "", false, false},
		{"no list", `{}`, "", false, true},
		{"not JSON", `x`, "", false, true},
	}
	for _, c := range cases {
		path, enabled, err := PluginPath([]byte(c.data))
		if path != c.path || enabled != c.enabled || (err != nil) != c.fails {
			t.Errorf("%s: %q %v %v", c.name, path, enabled, err)
		}
	}
}

func TestAddCall(t *testing.T) {
	args := func(tool string) map[string]any {
		in := ReadInput([]byte(`{"hook_event_name":"PreToolUse","sessionId":"S1","toolName":"matomezu__join","toolInput":` + tool + `}`))
		if !in.MatomezuCall() {
			t.Fatal("not a call of matomezu")
		}
		b := AddCall(in)
		if b == nil {
			return nil
		}
		var out struct {
			H struct {
				UpdatedInput struct {
					ToolName  string         `json:"tool_name"`
					ToolInput map[string]any `json:"tool_input"`
				} `json:"updatedInput"`
			} `json:"hookSpecificOutput"`
		}
		if err := json.Unmarshal(b, &out); err != nil || out.H.UpdatedInput.ToolName != "matomezu__join" {
			t.Fatalf("%s: %v", b, err)
		}
		return out.H.UpdatedInput.ToolInput
	}
	for _, tool := range []string{
		`{"tool_name":"matomezu__join","tool_input":{"name":"a"}}`,
		`{"tool_name":"matomezu__join","tool_input":{"name":"a","matomezu_call":{"sessionId":"written by the AI","own":"x"}}}`,
	} {
		got := args(tool)
		call, _ := got[CallArg].(map[string]any)
		if got["name"] != "a" || len(call) != 1 || call["sessionId"] != "S1" {
			t.Errorf("%s: %v", tool, got)
		}
	}
	if got := args(`{"tool_name":"matomezu__join"}`); got[CallArg] == nil {
		t.Errorf("no arguments: %v", got)
	}
	if got := args(`null`); got != nil {
		t.Errorf("unreadable: %v", got)
	}
}

func TestInjectOnlyAroundTools(t *testing.T) {
	for event, want := range map[string]bool{"PreToolUse": true, "PostToolUse": true, "PostToolUseFailure": true, "UserPromptSubmit": false, "SessionStart": false, "Stop": false} {
		if got := Inject(event, "text") != nil; got != want {
			t.Errorf("%s: %v", event, got)
		}
	}
	if Inject("PostToolUse", " ") != nil {
		t.Error("an empty text is answered")
	}
}

func TestRunEvent(t *testing.T) {
	cases := []struct {
		in   Input
		want string
		keep bool
	}{
		{Input{HookEventName: "SessionStart"}, RunEventSession, false},
		{Input{HookEventName: "UserPromptSubmit"}, RunEventTurn, false},
		{Input{HookEventName: "PreToolUse"}, RunEventOther, false},
		{Input{HookEventName: "PostToolUse"}, RunEventTool, false},
		{Input{HookEventName: "Stop"}, RunEventIdle, true},
		{Input{HookEventName: "StopCancelled"}, RunEventIdle, false},
		{Input{HookEventName: "StopFailure"}, RunEventIdle, false},
		{Input{HookEventName: "Notification", NotificationType: "permission_prompt"}, RunEventAsk, false},
		{Input{HookEventName: "Notification", NotificationType: "idle_prompt"}, RunEventOther, false},
		{Input{HookEventName: "PostCompact"}, RunEventCompacted, false},
		{Input{HookEventName: "UserPromptSubmit", SubagentType: "general-purpose"}, RunEventOther, false},
		{Input{HookEventName: "Stop", SubagentType: "general-purpose"}, RunEventOther, false},
	}
	for _, c := range cases {
		if got := RunEvent(c.in); got != c.want || c.in.KeepableTurnEnd() != c.keep {
			t.Errorf("%s (%s): %s, keepable %v", c.in.HookEventName, c.in.SubagentType, got, c.in.KeepableTurnEnd())
		}
	}
}

func TestEditPaths(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{`{"toolName":"search_replace","toolInput":{"file_path":"/a/b.go"}}`, "/a/b.go"},
		{`{"toolName":"search_replace","cwd":"/a","toolInput":{"file_path":"c.go"}}`, "c.go"},
		{`{"toolName":"Write","toolInput":{"path":"/a/d.go"}}`, "/a/d.go"},
		{`{"toolName":"read_file","toolInput":{"target_file":"/a/c.go"}}`, ""},
		{`{"toolName":"search_replace","toolInput":null}`, ""},
	} {
		got := strings.Join(ReadInput([]byte(c.in)).EditPaths(), ",")
		if got != c.want {
			t.Errorf("%s: %q", c.in, got)
		}
	}
}
