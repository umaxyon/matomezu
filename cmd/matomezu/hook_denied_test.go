package main

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// 自動判定の断りは、操作の中身とわけと呼び出しの id を送る。サブエージェントの中の断りは送らない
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
	hook := agenthook.Input{SessionID: "S1", HookEventName: "PermissionDenied", ToolName: "Bash", ToolInput: json.RawMessage(`{"command":"git push"}`), ToolUseID: "t1", Reason: "[Git Push] not asked"}
	sendDenied(hook, api)
	hook.Reason = strings.Repeat("あ", agenthook.PermissionTextMax)
	sendDenied(hook, api)
	if got := sent[len(sent)-1].Reason; len(got) > agenthook.PermissionTextMax+len("…") || !strings.HasSuffix(got, "あ…") {
		t.Fatalf("the long reason has %d bytes", len(got))
	}
	sent = sent[:1]
	hook.AgentID = "sub"
	sendDenied(hook, api)
	if len(sent) != 1 || sent[0].ID != "t1" || sent[0].Reason != "[Git Push] not asked" || sent[0].Call.Text != "git push" {
		t.Fatalf("sent %+v", sent)
	}
}
