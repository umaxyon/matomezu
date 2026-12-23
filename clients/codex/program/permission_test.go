package program

import (
	"encoding/json"
	"testing"

	"github.com/umaxyon/matomezu/clients/agentio"
)

func TestPermissionCall(t *testing.T) {
	patch := "*** Begin Patch\n*** Update File: a.go\n-1\n+2\n*** End Patch"
	quoted, _ := json.Marshal(patch)
	for _, c := range []struct {
		tool, input string
		want        agentio.PermissionCall
	}{
		{"Bash", `{"command":"ls","description":"List"}`, agentio.PermissionCall{Kind: "command", Reason: "List", Text: "ls"}},
		{ApplyPatchName, `{"command":` + string(quoted) + `}`, agentio.PermissionCall{Kind: "edit", Name: "a.go", Text: patch}},
		{"mcp__x__y", `{"a":1}`, agentio.PermissionCall{Kind: "tool", Name: "mcp__x__y", Text: "{\n  \"a\": 1\n}"}},
	} {
		if got, ok := PermissionCall(c.tool, json.RawMessage(c.input)); !ok || got != c.want {
			t.Errorf("%s = %+v %v, want %+v", c.tool, got, ok, c.want)
		}
	}
}
