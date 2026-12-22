package program

// 最後のターンの設定: Codex の会話の記録（rollout の jsonl。フックの入力の transcript_path）の turn_context の行から、許可の問いに答えるのが誰かと、モデルの effort を読む。
// 会話の記録の形は Codex が公式に約束した物ではないので、頼る所はこのファイルに閉じ、根拠を書く。

import (
	"bytes"
	"encoding/json"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// autoReviewer は、許可の問いに利用者でなく Codex の自動の判定が答えるときの、turn_context の payload.approvals_reviewer。
// 出どころ: Codex 0.177.4 の会話の記録。この設定でも PermissionRequest のフックは来るが、利用者の画面に問いは出ない
const autoReviewer = "auto_review"

// turnContext は、Codex がターンの始まりに書く、そのターンの設定の行の type
const turnContext = "turn_context"

// turnSettings は、turn_context の payload のうち読む所
type turnSettings struct {
	ApprovalsReviewer string `json:"approvals_reviewer"`
	Effort            string `json:"effort"` // モデルの effort（medium など）。出どころ: Codex 0.179.0 の会話の記録
}

// lastTurnSettings は、会話の記録 rollout の最後のターンの設定（記録が無い・読めない・読む上限までに設定の行が無いなら ok が偽）
func lastTurnSettings(rollout string) (settings turnSettings, ok bool) {
	ok = agentio.ScanBackward(rollout, func(line []byte) bool {
		if !bytes.Contains(line, []byte(turnContext)) {
			return false
		}
		var l struct {
			Type    string       `json:"type"`
			Payload turnSettings `json:"payload"`
		}
		if json.Unmarshal(line, &l) != nil || l.Type != turnContext {
			return false
		}
		settings = l.Payload
		return true
	})
	return settings, ok
}

// AutoReviewed は、会話の記録 rollout の最後のターンの設定から、許可の問いに Codex の自動の判定が答える（利用者に問いが出ない）かを読む。
// 設定が読めなければ偽（利用者が答えると見る）
func AutoReviewed(rollout string) bool {
	settings, _ := lastTurnSettings(rollout)
	return settings.ApprovalsReviewer == autoReviewer
}

// Effort は、会話の記録 rollout の最後のターンのモデルの effort（effort の無いターンなら空。設定が読めなければ nil）
func Effort(rollout string) *string {
	settings, ok := lastTurnSettings(rollout)
	if !ok {
		return nil
	}
	return &settings.Effort
}
