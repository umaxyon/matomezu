package main

import (
	"encoding/json"
	"testing"

	grokdesktop "github.com/umaxyon/matomezu/clients/grok/desktop"
	"github.com/umaxyon/matomezu/internal/home"
)

// アプリの MCP は、フックが会話を書いた呼び出しだけをその会話の物とし、AI が書いた会話の id は受けない
func TestDesktopMCPTakesOnlyTheConversationItsHookWrote(t *testing.T) {
	t.Setenv(home.EnvHome, t.TempDir())
	written := grokDesktopMCP().callArg.Written
	in := grokdesktop.ReadInput([]byte(`{"conversation_id":"C","tool_name":"MCP:view","tool_input":{"matomezu_call":{}}}`))
	var got struct {
		Input map[string]json.RawMessage `json:"updated_input"`
	}
	if err := json.Unmarshal(liveDesktopHooks().PreTool(in), &got); err != nil {
		t.Fatal(err)
	}
	if call := string(written(got.Input[grokdesktop.CallArg])); call != `{"sessionId":"C"}` {
		t.Errorf("written by the hook = %s", call)
	}
	if call := string(written(json.RawMessage(`{"sessionId":"C"}`))); call != `{}` {
		t.Errorf("written by the AI = %s", call)
	}
}
