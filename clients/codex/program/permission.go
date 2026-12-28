package program

import (
	"encoding/json"
	"strings"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// PermissionCall は、許可を求めたフックの入力（ツールの名前 tool と入力 input）の中身（ツールの名前が無ければ ok が偽）
func PermissionCall(tool string, input json.RawMessage) (call aiwire.PermissionCall, ok bool) {
	if tool == "" {
		return call, false
	}
	if call, ok := agenthook.CommandCall(input); ok {
		if tool == ApplyPatchName {
			call.Kind, call.Name = aiwire.PermissionEdit, strings.Join(PatchPaths(input), "\n")
		}
		return call, true
	}
	return agenthook.ToolCall(tool, input), true
}
