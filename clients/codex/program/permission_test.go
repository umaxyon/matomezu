package program

import (
	"encoding/json"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

func TestPermissionCall(t *testing.T) {
	patch := "*** Begin Patch\n*** Update File: a.go\n-1\n+2\n*** End Patch"
	quoted, _ := json.Marshal(patch)
	for _, c := range []struct {
		tool, input string
		want        aiwire.PermissionCall
	}{
		{"Bash", `{"command":"ls","description":"List"}`, aiwire.PermissionCall{Kind: "command", Reason: "List", Text: "ls"}},
		{ApplyPatchName, `{"command":` + string(quoted) + `}`, aiwire.PermissionCall{Kind: "edit", Name: "a.go", Text: patch}},
		{"mcp__x__y", `{"a":1}`, aiwire.PermissionCall{Kind: "tool", Name: "mcp__x__y", Text: "{\n  \"a\": 1\n}"}},
	} {
		if got, ok := PermissionCall(c.tool, json.RawMessage(c.input)); !ok || got != c.want {
			t.Errorf("%s = %+v %v, want %+v", c.tool, got, ok, c.want)
		}
	}
}
