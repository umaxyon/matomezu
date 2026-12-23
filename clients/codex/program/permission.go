package program

import (
	"encoding/json"
	"strings"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// PermissionCall は、許可を求めたフックの入力（ツールの名前 tool と入力 input）の中身（ツールの名前が無ければ ok が偽）
func PermissionCall(tool string, input json.RawMessage) (call agentio.PermissionCall, ok bool) {
	if tool == "" {
		return call, false
	}
	if call, ok := agentio.CommandCall(input); ok {
		if tool == ApplyPatchName {
			call.Kind, call.Name = agentio.PermissionEdit, strings.Join(PatchPaths(input), "\n")
		}
		return call, true
	}
	return agentio.ToolCall(tool, input), true
}
