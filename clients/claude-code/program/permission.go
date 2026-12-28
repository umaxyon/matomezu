package program

import (
	"encoding/json"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// PermissionRequestName は、利用者にツールの使用の許可を求めたフックの名前（hook_event_name）
const PermissionRequestName = "PermissionRequest"

// PermissionCall は、許可を求めたフックの入力（ツールの名前 tool と入力 input）の中身。
// 許す・断るでは答えられない問い（選ぶ・書く物。AskUserQuestion と ExitPlanMode）なら ok が偽
func PermissionCall(tool string, input json.RawMessage) (call aiwire.PermissionCall, ok bool) {
	var in struct {
		File    string `json:"file_path"`
		Old     string `json:"old_string"`
		New     string `json:"new_string"`
		Content string `json:"content"`
	}
	_ = json.Unmarshal(input, &in)
	switch tool {
	case "", "AskUserQuestion", "ExitPlanMode":
		return call, false
	case "Bash", "PowerShell":
		if call, ok := agenthook.CommandCall(input); ok {
			return call, true
		}
	case "Edit":
		if in.File != "" {
			return agenthook.EditCall(input, in.File, in.Old, in.New, "file_path", "old_string", "new_string"), true
		}
	case "Write":
		if in.File != "" {
			return agenthook.EditCall(input, in.File, "", in.Content, "file_path", "content"), true
		}
	}
	return agenthook.ToolCall(tool, input), true
}
