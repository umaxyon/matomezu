package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agentio"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// 利用者が画面で答えたときだけ、AI のプログラムへの答えを書く。答えなかった・口の無い古い常駐・大きすぎる中身では、何も書かない（端末の問いに任せる）
func TestWaitPermissionWritesOnlyTheUsersAnswer(t *testing.T) {
	hook := hookInput{SessionID: "S1", ToolName: "Bash", ToolInput: json.RawMessage(`{"command":"ls"}`), AgentID: "sub"}
	call := agentio.PermissionCall{Kind: agentio.PermissionCommand, Text: "ls"}
	for _, c := range []struct {
		name, reply string
		err         error
		want        string
	}{
		{"allow", `{"decision":"allow"}`, nil, `{"hookSpecificOutput":{"decision":{"behavior":"allow"},"hookEventName":"PermissionRequest"}}`},
		{"deny", `{"decision":"deny"}`, nil, `{"hookSpecificOutput":{"decision":{"behavior":"deny","message":"The user declined this tool use."},"hookEventName":"PermissionRequest"}}`},
		{"deny with a reason", `{"decision":"deny","message":" no "}`, nil, `{"hookSpecificOutput":{"decision":{"behavior":"deny","message":"The user declined this tool use and said: no"},"hookEventName":"PermissionRequest"}}`},
		{"no answer", `{}`, nil, ""},
		{"an unknown answer", `{"decision":"always"}`, nil, ""},
		{"an old server", ``, errors.New("404 Not Found"), ""},
		{"not JSON", `top`, nil, ""},
	} {
		var out bytes.Buffer
		wrote := waitPermission(context.Background(), &out, hook, call, func(_ context.Context, body []byte) ([]byte, error) {
			var sent aiwire.PermissionWait
			if json.Unmarshal(body, &sent) != nil || sent.SessionID != "S1" || sent.Tool != toolKey(hook) || sent.Call.Text != "ls" || !sent.Call.Subagent {
				t.Fatalf("%s: sent %s", c.name, body)
			}
			return []byte(c.reply), c.err
		})
		if got := strings.TrimSpace(out.String()); got != c.want || wrote != (c.want != "") {
			t.Fatalf("%s: wrote %v %s, want %s", c.name, wrote, got, c.want)
		}
	}
	call.Text = strings.Repeat("x", permissionTextMax+1)
	never := func(context.Context, []byte) ([]byte, error) { t.Fatal("asked"); return nil, nil }
	if waitPermission(context.Background(), &bytes.Buffer{}, hook, call, never) {
		t.Fatal("answered a question too large to show")
	}
}
