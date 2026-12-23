package program

import (
	"encoding/json"
	"testing"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// 許可の問いの中身は、入力を全部利用者に見せる（分けて出さない入力は Extra に残す）。選ぶ・書く問いは端末に任せる
func TestPermissionCall(t *testing.T) {
	for _, c := range []struct {
		tool, input string
		want        agentio.PermissionCall
	}{
		{"Bash", `{"command":"ls","description":"List","dangerouslyDisableSandbox":true,"timeout":5}`,
			agentio.PermissionCall{Kind: "command", Reason: "List", Text: "ls", Extra: "dangerouslyDisableSandbox: true\ntimeout: 5"}},
		{"Edit", `{"file_path":"/a","old_string":"1\n2\n3","new_string":"1\nx\n3","replace_all":true}`,
			agentio.PermissionCall{Kind: "edit", Name: "/a", Text: " 1\n-2\n+x\n 3", Extra: "replace_all: true"}},
		{"Edit", `{"file_path":"/a","old_string":"1\n1","new_string":"1"}`, agentio.PermissionCall{Kind: "edit", Name: "/a", Text: " 1\n-1"}},
		{"Write", `{"file_path":"/a","content":"1\n2"}`, agentio.PermissionCall{Kind: "edit", Name: "/a", Text: "+1\n+2"}},
		{"WebFetch", `{"url":"u"}`, agentio.PermissionCall{Kind: "tool", Name: "WebFetch", Text: "{\n  \"url\": \"u\"\n}"}},
		{"Bash", `{"cmd":1}`, agentio.PermissionCall{Kind: "tool", Name: "Bash", Text: "{\n  \"cmd\": 1\n}"}},
	} {
		if got, ok := PermissionCall(c.tool, json.RawMessage(c.input)); !ok || got != c.want {
			t.Errorf("%s %s = %+v %v, want %+v", c.tool, c.input, got, ok, c.want)
		}
	}
	for _, tool := range []string{"AskUserQuestion", "ExitPlanMode", ""} {
		if _, ok := PermissionCall(tool, json.RawMessage(`{}`)); ok {
			t.Errorf("%q is asked on the screen", tool)
		}
	}
}
