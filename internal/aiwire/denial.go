package aiwire

// AI のプログラムの自動の判定（Claude Code の自動モードなど）がツールの使用を断った事を、フックが常駐に知らせる形

// ToolDeniedPath は、断られたフックが知らせる口（POST。古い常駐には無い）
const ToolDeniedPath = "api/ai/tool-denied"

// ToolDenied は、フックの知らせ。ID はツールの呼び出しの id で、ターンの終わりの知らせの lastTools と突き合わせる
type ToolDenied struct {
	SessionID string         `json:"sessionId"`
	ID        string         `json:"id"`
	Call      PermissionCall `json:"call"`
	Reason    string         `json:"reason,omitempty"` // 断ったわけ（AI のプログラムの言葉のまま）
}
