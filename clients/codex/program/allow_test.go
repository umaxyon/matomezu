package program

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

// 決めていないときだけ「決めていない」と答え、利用者の選んだ別の形は決めてあると数える
func TestToolsApprovalSet(t *testing.T) {
	server := func(body string) string {
		return `{"config":{"plugins":{"matomezu@matomezu":{"enabled":true,"mcp_servers":{"matomezu":` + body + `}}}}}`
	}
	for _, c := range []struct {
		name, config string
		want         bool
	}{
		{"no plugins", `{"config":{"plugins":null}}`, false},
		{"another plugin", `{"config":{"plugins":{"a@b":{"mcp_servers":{"matomezu":{"default_tools_approval_mode":"approve"}}}}}}`, false},
		{"only one tool", server(`{"default_tools_approval_mode":null,"tools":{"join":{"approval_mode":"approve"}}}`), false},
		{"approve", server(`{"default_tools_approval_mode":"approve"}`), true},
		{"the user's own choice", server(`{"default_tools_approval_mode":"prompt"}`), true},
	} {
		if got, err := ToolsApprovalSet([]byte(c.config)); err != nil || got != c.want {
			t.Errorf("%s: %v, %v, want %v", c.name, got, err, c.want)
		}
	}
	for _, broken := range []string{`{`, `{}`} {
		if _, err := ToolsApprovalSet([]byte(broken)); err == nil {
			t.Errorf("%s: want an error", broken)
		}
	}
}

// 書くのは、プラグインの .mcp.json に書いた matomezu の MCP の許可 1 つだけ
func TestAllowToolsParams(t *testing.T) {
	edits := AllowToolsParams()["edits"].([]map[string]any)
	if len(edits) != 1 || edits[0]["keyPath"] != `plugins."matomezu@matomezu".mcp_servers.matomezu.default_tools_approval_mode` || edits[0]["value"] != "approve" {
		t.Fatalf("edits = %v", edits)
	}
	data, err := os.ReadFile("../.mcp.json")
	if err != nil {
		t.Fatal(err)
	}
	var mcp map[string]json.RawMessage
	if err := json.Unmarshal(data, &mcp); err != nil || !strings.Contains(string(data), `"`+serverName+`"`) {
		t.Fatalf(".mcp.json does not name the server %s: %v", serverName, err)
	}
}
