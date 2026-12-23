package server

// サブエージェントの呼び出しを、フックの知らせで見分ける: MCP の呼び出しだけではサブエージェントの呼び出しだと分からない AI のプログラムでは、
// ツールを使う前のフックが、ツールの呼び出しの id とサブエージェントの id を先に知らせ、MCP がヘッダで添えた id（aiwire.CallToolUseHeader）と照らす。
// 常駐だけがメモリに持つ。知らせが無い・常駐を起動し直して忘れた呼び出しは、親の会話の呼び出しと見る。
//
//	POST /api/ai/subagent-call {"toolUse", "subagent"} {} を返す

import (
	"net/http"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// subagentCallsMax は、覚えておくサブエージェントの呼び出しの数の上限（超えたら古い物から忘れる。1 つの呼び出しが常駐を何度も呼ぶので、使っても消さない）
const subagentCallsMax = 500

// NoteSubagentCall は、サブエージェントの呼び出し call を覚える
func (h *Hub) NoteSubagentCall(call aiwire.SubagentCall) {
	if call.ToolUse == "" || call.Subagent == "" {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	h.subagentCalls = append(h.subagentCalls, call)
	if over := len(h.subagentCalls) - subagentCallsMax; over > 0 {
		h.subagentCalls = append([]aiwire.SubagentCall(nil), h.subagentCalls[over:]...)
	}
}

// subagentOfCall は、ツールの呼び出し toolUse をしたサブエージェントの id（知らされていなければ空）
func (h *Hub) subagentOfCall(toolUse string) string {
	if toolUse == "" {
		return ""
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, c := range h.subagentCalls {
		if c.ToolUse == toolUse {
			return c.Subagent
		}
	}
	return ""
}

func (o Options) aiSubagentCall(w http.ResponseWriter, r *http.Request) {
	var call aiwire.SubagentCall
	if !readJSON(w, r, &call) {
		return
	}
	o.Hub.NoteSubagentCall(call)
	writeJSON(w, map[string]any{})
}
