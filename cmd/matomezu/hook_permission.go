package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"

	"github.com/umaxyon/matomezu/clients/agentio"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// permissionTextMax は、画面で答えてもらう許可の問いの中身の、バイト数の上限。超えるなら端末の問いに任せる（切って見せると、利用者が見ていない所まで許すことになる）
const permissionTextMax = 1 << 20

// permissionWaiter は、利用者が画面で答えるのを、ctx が終わるまで常駐に待ってもらう口
type permissionWaiter func(ctx context.Context, body []byte) ([]byte, error)

// permissionAPI は、常駐に、利用者が画面で答えるのを待ってもらう口（待つ長さは渡した ctx だけで決まる。常駐が立っていなければ nil）
func permissionAPI() permissionWaiter {
	h, err := openHome()
	if err != nil {
		return nil
	}
	s, err := running(h)
	if err != nil || s == nil {
		return nil
	}
	return func(ctx context.Context, body []byte) ([]byte, error) {
		return waitFor(ctx, s, http.MethodPost, aiwire.PermissionWaitPath, body)
	}
}

// waitPermission は、許可を求めたフック hook の中身 call に、利用者が画面で答えるのを ctx が終わるまで待ち、答えがあれば AI のプログラムへの答えを out に書いて true を返す。
// 画面で答えなかった・常駐が立っていない・口の無い古い常駐なら、何も書かない（AI のプログラムがいつもどおり端末で聞く）。
// sendContextUse で、許可を求めた事を伝えたあとに呼ぶ
func waitPermission(ctx context.Context, out io.Writer, hook hookInput, call agentio.PermissionCall, api permissionWaiter) bool {
	tool := toolKey(hook)
	if api == nil || hook.SessionID == "" || tool == "" || len(call.Text)+len(call.Extra) > permissionTextMax {
		return false
	}
	call.Subagent = hook.AgentID != ""
	body, err := json.Marshal(aiwire.PermissionWait{SessionID: hook.SessionID, Tool: tool, Call: aiwire.PermissionCall(call)})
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
		agentio.AnswerPermission(out, answer.Decision == aiwire.PermissionAllow, answer.Message)
		return true
	}
	return false
}
