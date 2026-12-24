package mcp

import (
	"encoding/json"
	"testing"
)

// Hint のある引数は、どのツールの入力の形にも必須で出て、もとの形は変わらない
func TestCallArgHintIsInEveryTool(t *testing.T) {
	arg := CallArg{Name: "who", Hint: "a hook fills it in"}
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
