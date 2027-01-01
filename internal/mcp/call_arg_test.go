package mcp

import (
	"encoding/json"
	"testing"
)

// Shown の引数は、どのツールの入力の形にも必須で出て、もとの形は変わらない
func TestShownCallArgIsInEveryTool(t *testing.T) {
	arg := CallArg{Name: "who", Shown: true}
	plain, _ := json.Marshal(listTools(CallArg{Name: "who"}))
	for _, tool := range listTools(arg) {
		schema := tool["inputSchema"].(map[string]any)
		if schema["properties"].(map[string]any)["who"] == nil {
			t.Errorf("%v has no property", tool["name"])
		}
		required := schema["required"].([]string)
		if required[len(required)-1] != "who" {
			t.Errorf("%v does not require it: %v", tool["name"], required)
		}
	}
	if after, _ := json.Marshal(listTools(CallArg{Name: "who"})); string(after) != string(plain) {
		t.Error("the shared schemas changed")
	}
}

// 名乗った名前で断ると決めた相手には、読むだけでないツールを断る
func TestReadOnlyForTheClientName(t *testing.T) {
	for client, refused := range map[string]bool{"App": true, "other": false} {
		c := &conn{participants: map[string]string{}, callArg: CallArg{Name: "who", Missing: "missing"}, readOnlyFor: func(name string) string {
			if name == "App" {
				return "refused"
			}
			return ""
		}}
		if _, err := handle(request{Method: "initialize", Params: json.RawMessage(`{"clientInfo":{"name":"` + client + `"}}`)}, c); err != nil {
			t.Fatal(err)
		}
		got, _ := handle(request{Method: "tools/call", Params: json.RawMessage(`{"name":"join","arguments":{}}`)}, c)
		b, _ := json.Marshal(got)
		want := "missing"
		if refused {
			want = "refused"
		}
		if string(b) != `{"content":[{"text":"`+want+`","type":"text"}]}` {
			t.Errorf("%s: %s", client, b)
		}
	}
}

// 入力の形にある引数の付け忘れと、フックが会話を書き足さなかった場合とで、直し方が違う
func TestShownCallArgGuidance(t *testing.T) {
	const retry = "Retry this tool call with `matomezu_call` set to `{}` at the top level of the tool arguments (for `perform`, alongside `action` and `args`)."
	const hook = "hook did not run"
	unwritten := func(json.RawMessage) json.RawMessage { return json.RawMessage(`{}`) }
	for _, tc := range []struct {
		name, args, want string
		written          func(json.RawMessage) json.RawMessage
	}{
		{"omitted", `{"action":"example","args":{}}`, retry, unwritten},
		{"nested", `{"action":"example","args":{"matomezu_call":{}}}`, retry, nil},
		{"empty", `{"matomezu_call":{}}`, hook, nil},
		{"no session", `{"matomezu_call":{"model":"example"}}`, hook, nil},
		{"written by the AI", `{"matomezu_call":{"sessionId":"other"}}`, hook, unwritten},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c := &conn{callArg: CallArg{Name: "matomezu_call", Shown: true, Missing: hook, Written: tc.written}}
			params := json.RawMessage(`{"name":"perform","arguments":` + tc.args + `}`)
			got, err := handle(request{Method: "tools/call", Params: params}, c)
			if err != nil {
				t.Fatal(err)
			}
			if msg := got.(map[string]any)["content"].([]map[string]any)[0]["text"]; msg != tc.want {
				t.Errorf("got %q, want %q", msg, tc.want)
			}
		})
	}
}
