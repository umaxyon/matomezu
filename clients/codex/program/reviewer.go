package program

// 許可の問いに答えるのが誰か: Codex の会話の記録（rollout の jsonl。フックの入力の transcript_path）の、最後のターンの設定（turn_context）から読む。
// 会話の記録の形は Codex が公式に約束した物ではないので、頼る所はこのファイルに閉じ、根拠を書く。

import (
	"bytes"
	"encoding/json"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// autoReviewer は、許可の問いに利用者でなく Codex の自動の判定が答えるときの、turn_context の payload.approvals_reviewer。
// 出どころ: Codex 0.177.4 の会話の記録（2026-12 に実機で見た）。この設定でも PermissionRequest のフックは来るが、利用者の画面に問いは出ない
const autoReviewer = "auto_review"

// turnContext は、Codex がターンの始まりに書く、そのターンの設定の行の type
const turnContext = "turn_context"

// AutoReviewed は、会話の記録 rollout の最後のターンの設定から、許可の問いに Codex の自動の判定が答える（利用者に問いが出ない）かを読む。
// 記録が無い・読めない・ターンの設定が無いなら偽（利用者が答えると見る）
func AutoReviewed(rollout string) bool {
	auto := false
	agentio.ScanBackward(rollout, func(line []byte) bool {
		if !bytes.Contains(line, []byte(turnContext)) {
			return false
		}
		var l struct {
			Type    string `json:"type"`
			Payload struct {
				ApprovalsReviewer string `json:"approvals_reviewer"`
			} `json:"payload"`
		}
		if json.Unmarshal(line, &l) != nil || l.Type != turnContext {
			return false
		}
		auto = l.Payload.ApprovalsReviewer == autoReviewer
		return true
	})
	return auto
}
