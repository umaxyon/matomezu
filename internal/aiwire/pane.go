package aiwire

// PanePath は、AI の会話の中のブラウザ（内蔵ブラウザ）を AI が動かす前と後を、フックが知らせる口（POST。PaneCall に PaneMarks で答える）。
// 会話が matomezu に参加していなくても知らせる
const PanePath = "api/ai/pane"

// PaneStep は、内蔵ブラウザについての知らせの種類
type PaneStep string

const (
	PaneToolStart PaneStep = "start" // ツールを動かす前
	PaneToolEnd   PaneStep = "end"   // ツールが終わった（失敗した物も）
	PaneTurnEnd   PaneStep = "turn"  // ターンが終わったか、利用者が止めた
	PaneLeave     PaneStep = "leave" // 会話が終わった
)

// PaneCall は、会話 Session での知らせ。Call はツールの呼び出しの id（ツールの知らせのときだけ）
type PaneCall struct {
	Step    PaneStep `json:"step"`
	Session string   `json:"session"`
	Call    string   `json:"call,omitempty"`
	Touches bool     `json:"touches,omitempty"` // 窓の中身を扱えるツールか（部品が知らないツールも）
	Opens   int      `json:"opens,omitempty"`   // そのツールが開く matomezu の番地の数
}

// PaneMarks は、開く番地に 1 つずつ足す印（PaneCall の Opens の数）
type PaneMarks struct {
	Marks []string `json:"marks"`
}
