package aiwire

// 許可の問いに画面から答えるときに、フックと常駐がやり取りする形

// PermissionWaitPath は、ツールの使用の許可を求めたフックが、利用者が画面で答えるのを待つ口（POST。古い常駐には無い）
const PermissionWaitPath = "api/ai/permission-wait"

// PermissionCall の Kind
const (
	PermissionCommand = "command" // コマンドの実行（Text はコマンド）
	PermissionEdit    = "edit"    // ファイルの編集（Name はファイル、Text は変わる所。頭が - の行は消え、+ の行は足す）
	PermissionTool    = "tool"    // ほかのツールの使用（Name はツールの名前、Text は渡す入力）
)

// PermissionCall は、許可の問いの中身: AI がしようとしている、ツールの 1 回の使用（AI のプログラムの種類によらない形。作るのは AI ごとの部品）
type PermissionCall struct {
	Kind     string `json:"kind"`
	Name     string `json:"name,omitempty"`
	Reason   string `json:"reason,omitempty"` // AI が書いた、何のための使用か
	Text     string `json:"text"`
	Extra    string `json:"extra,omitempty"`    // ほかの所に出していない入力（1 行に 1 つ、名前: 値）。利用者が見ずに許すことが無いよう、残りは全部ここに出す
	Subagent bool   `json:"subagent,omitempty"` // サブエージェントの使用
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
