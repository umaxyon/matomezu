package agenthook

import (
	"context"
	"encoding/json"
	"io"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// PermissionTextMax は、画面で答えてもらう許可の問いの中身の、バイト数の上限。超えるなら端末の問いに任せる（切って見せると、利用者が見ていない所まで許すことになる）
const PermissionTextMax = 1 << 20

// PermissionWaiter は、利用者が画面で答えるのを、ctx が終わるまで常駐に待ってもらう口
type PermissionWaiter func(ctx context.Context, body []byte) ([]byte, error)

// WaitPermission は、許可を求めたフック hook の中身 call に、利用者が画面で答えるのを ctx が終わるまで待ち、答えがあれば AI のプログラムへの答えを out に書いて true を返す。
// 画面で答えなかった・常駐が立っていない・口の無い古い常駐なら、何も書かない（AI のプログラムがいつもどおり端末で聞く）。
// SendContextUse で、許可を求めた事を伝えたあとに呼ぶ
func WaitPermission(ctx context.Context, out io.Writer, hook Input, call aiwire.PermissionCall, api PermissionWaiter) bool {
	tool := ToolKey(hook)
	if api == nil || hook.SessionID == "" || tool == "" || len(call.Text)+len(call.Extra) > PermissionTextMax {
		return false
	}
	call.Subagent = hook.AgentID != ""
	body, err := json.Marshal(aiwire.PermissionWait{SessionID: hook.SessionID, Tool: tool, Call: call})
	if err != nil {
		return false
	}
	got, err := api(ctx, body)
	var answer aiwire.PermissionAnswer
	if err != nil || json.Unmarshal(got, &answer) != nil {
		return false
	}
	switch answer.Decision {
	case aiwire.PermissionAllow, aiwire.PermissionDeny:
		AnswerPermission(out, answer.Decision == aiwire.PermissionAllow, answer.Message)
		return true
	}
	return false
}
