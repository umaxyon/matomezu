package main

import (
	"encoding/json"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// 自動モードの断りは、操作の中身とわけと呼び出しの id を送る。サブエージェントの中の断りは送らない
func TestTheRefusalOfAutoModeIsSent(t *testing.T) {
	var sent []aiwire.ToolDenied
	api := func(body []byte) ([]byte, error) {
		var d aiwire.ToolDenied
		if err := json.Unmarshal(body, &d); err != nil {
			t.Fatal(err)
		}
		sent = append(sent, d)
		return nil, nil
	}
	hook := hookInput{SessionID: "S1", HookEventName: "PermissionDenied", ToolName: "Bash", ToolInput: json.RawMessage(`{"command":"git push"}`), ToolUseID: "t1", Reason: "[Git Push] not asked"}
	sendDenied(hook, api)
	hook.AgentID = "sub"
	sendDenied(hook, api)
	if len(sent) != 1 || sent[0].ID != "t1" || sent[0].Reason != "[Git Push] not asked" || sent[0].Call.Text != "git push" {
		t.Fatalf("sent %+v", sent)
	}
}

// ツールの知らせはサブエージェントの物かを、ターンの終わりは最後に使ったツールを添える
func TestTheHookTellsWhoseToolItWasAndTheLastTools(t *testing.T) {
	var body struct {
		Subagent  bool     `json:"subagent"`
		LastTools []string `json:"lastTools"`
	}
	read := func(hookInput) (aiwire.ContextUse, bool) { return aiwire.ContextUse{}, false }
	api := func(b []byte) ([]byte, error) { return nil, json.Unmarshal(b, &body) }
	sendContextUse(hookInput{SessionID: "S1", HookEventName: "PostToolUse", ToolName: "Bash", AgentID: "sub"}, read, api)
	if !body.Subagent {
		t.Fatal("the tool of a subagent is not told apart")
	}
	sendContextUse(hookInput{SessionID: "S1", HookEventName: "Stop", LastTools: []string{"t1"}}, read, api)
	if len(body.LastTools) != 1 || body.LastTools[0] != "t1" {
		t.Fatalf("last tools = %v", body.LastTools)
	}
}
