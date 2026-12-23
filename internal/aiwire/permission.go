package aiwire

// 許可の問いに画面から答えるときに、フックと常駐がやり取りする形

// PermissionWaitPath は、ツールの使用の許可を求めたフックが、利用者が画面で答えるのを待つ口（POST。古い常駐には無い）
const PermissionWaitPath = "api/ai/permission-wait"

// PermissionCall は、許可の問いの中身: AI がしようとしている、ツールの 1 回の使用（AI のプログラムの種類によらない形。
// 作るのは AI ごとの部品で、項目の意味と Kind の値は clients/agentio の PermissionCall。変えるときは両方を同じ並びで変える）
type PermissionCall struct {
	Kind     string `json:"kind"`
	Name     string `json:"name,omitempty"`
	Reason   string `json:"reason,omitempty"`
	Text     string `json:"text"`
	Extra    string `json:"extra,omitempty"`
	Subagent bool   `json:"subagent,omitempty"`
}

// PermissionWait は、フックの頼み。Tool は、同じ許可の問いを知らせた POST /api/ai/context-use の tool（ツールの鍵）
type PermissionWait struct {
	SessionID string         `json:"sessionId"`
	Tool      string         `json:"tool"`
	Call      PermissionCall `json:"call"`
}

// PermissionAnswer の Decision
const (
	PermissionAllow = "allow"
	PermissionDeny  = "deny"
)

// PermissionAnswer は、利用者の答え。Decision が空なら、利用者は画面で答えなかった（端末の問いに任せる）
type PermissionAnswer struct {
	Decision string `json:"decision,omitempty"`
	Message  string `json:"message,omitempty"` // 断るわけ（利用者が書いたときだけ）
}
