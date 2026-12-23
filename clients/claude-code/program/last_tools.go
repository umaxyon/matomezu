package program

import (
	"bytes"
	"encoding/json"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// PermissionDeniedName は、自動モードの判定がツールの使用を断ったフックの名前（hook_event_name）
const PermissionDeniedName = "PermissionDenied"

// LastTools は、会話の記録 path の、AI が最後にツールを使った返答の、ツールの呼び出しの id の並び（並んだ呼び出しは全部。無い・読めなければ空）。
// 1 つの返答は、同じ message.id の行に分かれて書かれることがある。サブエージェントの行（isSidechain）は読まない
func LastTools(path string) []string {
	var ids []string
	message := ""
	agentio.ScanBackward(path, func(line []byte) bool {
		if !bytes.Contains(line, []byte(`"assistant"`)) {
			return false
		}
		var l struct {
			Type        string `json:"type"`
			IsSidechain bool   `json:"isSidechain"`
			Message     struct {
				ID      string          `json:"id"`
				Content json.RawMessage `json:"content"`
			} `json:"message"`
		}
		if json.Unmarshal(line, &l) != nil || l.Type != "assistant" || l.IsSidechain {
			return false
		}
		if len(ids) > 0 && l.Message.ID != message {
			return true
		}
		var blocks []struct {
			Type string `json:"type"`
			ID   string `json:"id"`
		}
		_ = json.Unmarshal(l.Message.Content, &blocks)
		for _, b := range blocks {
			if b.Type == "tool_use" && b.ID != "" {
				ids, message = append(ids, b.ID), l.Message.ID
			}
		}
		return false
	})
	return ids
}
