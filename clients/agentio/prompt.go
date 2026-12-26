package agentio

import "strings"

// matomezu run に知らせる出来事の名前（internal/ptyrun の Event の値）
const (
	RunEventSession   = "session"
	RunEventTurn      = "turn"
	RunEventTool      = "tool"
	RunEventAsk       = "ask"
	RunEventIdle      = "idle"
	RunEventOther     = "other"
	RunEventCompacted = "compacted"
)

// PromptHintShown は、画面の行 rows（上から）の、空でない一番下の行に hint があるか
func PromptHintShown(rows []string, hint string) bool {
	for i := len(rows) - 1; i >= 0; i-- {
		if strings.TrimSpace(rows[i]) != "" {
			return strings.Contains(rows[i], hint)
		}
	}
	return false
}
