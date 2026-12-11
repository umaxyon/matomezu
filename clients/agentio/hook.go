package agentio

import (
	"encoding/json"
	"io"
)

// KeepTurnGoing は、ターンの終わりのフック（Stop）の、ターンを終えずに続けさせる答えを書く（reason は AI に渡す、続けてする事）。
// Claude Code の形で、Codex も同じ形を受ける
func KeepTurnGoing(out io.Writer, reason string) {
	_ = json.NewEncoder(out).Encode(map[string]string{"decision": "block", "reason": reason})
}
