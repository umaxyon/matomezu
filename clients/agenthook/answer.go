package agenthook

// Claude Code と Codex が共に受ける、フックの答えの形

import (
	"encoding/json"
	"io"
	"strings"
)

// KeepTurnGoing は、ターンの終わりのフック（Stop）の、ターンを終えずに続けさせる答えを書く（reason は AI に渡す、続けてする事）。
// Claude Code の形で、Codex も同じ形を受ける
func KeepTurnGoing(out io.Writer, reason string) {
	_ = json.NewEncoder(out).Encode(map[string]string{"decision": "block", "reason": reason})
}

// ContextOutput は、フックのイベント event の答えで、AI に文 text を渡す JSON（Claude Code と Codex の hookSpecificOutput.additionalContext）
func ContextOutput(event, text string) []byte {
	b, _ := json.Marshal(map[string]any{"hookSpecificOutput": map[string]string{"hookEventName": event, "additionalContext": text}})
	return b
}

// AnswerPermission は、許可を求めたフック（PermissionRequest）の、その 1 回を許す（allow）・断る答えを書く。message は断るわけ（空でよい）。
// Claude Code の形で、Codex も同じ形を受ける（Codex は、知らない項目があると断る）
func AnswerPermission(out io.Writer, allow bool, message string) {
	decision := map[string]string{"behavior": "allow"}
	if !allow {
		said := "The user declined this tool use."
		if message = strings.TrimSpace(message); message != "" {
			said = "The user declined this tool use and said: " + message
		}
		decision = map[string]string{"behavior": "deny", "message": said}
	}
	_ = json.NewEncoder(out).Encode(map[string]any{"hookSpecificOutput": map[string]any{"hookEventName": "PermissionRequest", "decision": decision}})
}
