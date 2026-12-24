package main

// フックが常駐に送る物: モデルと、セッションのコンテキストの量（許可を求めたツールと使い終えたツールを突き合わせる鍵を添えて）。話しかけのフックの決まりは hook.go

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// sendModel は、フックが知らせるモデルを常駐に送る（部品が effort を読んでいれば添える）。モデルかセッション id が無いか、常駐が立っていなければ何もしない（答えは読まない）
func sendModel(hook hookInput, api hookAPI) {
	if hook.model() != "" {
		sendSession(hook, api)
	}
}

// sendSession は、セッションが AI のプログラムのどのプロセスで動いているかを、分かればモデルを添えて常駐に送る（モデルが空なら、常駐は参加者の結び直しだけを行う）
func sendSession(hook hookInput, api hookAPI) {
	if api == nil || hook.SessionID == "" {
		return
	}
	body := map[string]any{"sessionId": hook.SessionID, "model": hook.model(), "host": hook.Host, "hostSpace": hostSpace(hook.Host)}
	if hook.Effort != nil {
		body["effort"] = *hook.Effort
	}
	b, _ := json.Marshal(body)
	_, _ = api(b)
}

// contextReader は、フックの入力から、そのセッションの今のコンテキストの量と AI の側の上限を読む物（その AI の事情。読めなければ ok が偽）
type contextReader func(hook hookInput) (use aiwire.ContextUse, ok bool)

// sendContextUse は、セッションの今のコンテキストの量と上限を常駐に送る（読めなければ読めないと送る）。ツールを使い終えた・ターンが終わった・利用者にツールの許可を求めた・
// 利用者が許可の問いに答えたフックなら、その印（event）と、ツールを使い終えた・許可を求めた・許可の問いに答えたフックならツールの鍵（tool。toolKey。どの問いか分からなければ添えない）も添える。
// ツールを使い終えた・ターンが終わったフックは、部品がモデルの effort を読んでいれば添える（サブエージェントの物は親の会話の物ではないので添えない）。
// サブエージェントの中のフックは、量を読まずに、ツールを使い終えた・許可を求めた・許可の問いに答えた印だけを送る（量は親の会話の物ではない。サブエージェントを待つ間も AI は動いている）。ツールを使い終えた物には、サブエージェントの物だと添える（subagent）。
// ターンが終わったフックは、部品が読んでいれば、最後に使ったツールの呼び出しの id の並び（lastTools）も添える（自動の判定に断られて止まったかを常駐が見分ける）。
// 許可を求めた・許可の問いに答えたフックも量を読まない。ターンが終わったフックは、AI のプログラムが動くディレクトリの git のブランチにだけあるコミット（gitBranchOnly。読めなければ添えない）も添える（マージ催促）。
// 同じディレクトリの worktree の値（gitWorktree。読めなければ添えない）も添える（worktree 重複通知の居る所）。
// 何も書かない（AI のコンテキストを使わない。許可を求めたフックでは、何も書かなければ AI のプログラムがいつもどおり利用者に聞く）。常駐が立っていない・セッション id が無いなら何もしない（答えは読まない）
func sendContextUse(hook hookInput, read contextReader, api hookAPI) {
	if api == nil || hook.SessionID == "" {
		return
	}
	body := map[string]any{"sessionId": hook.SessionID, "host": hook.Host, "hostSpace": hostSpace(hook.Host)}
	if hook.ChecksReplies && hook.TranscriptPath != "" {
		body["checksReplies"] = true
	}
	event := hookEvent(hook.HookEventName)
	if event != "" {
		body["event"] = event
	}
	if key := toolKey(hook); key != "" && toolEvent(event) {
		body["tool"] = key
	}
	if hook.AgentID != "" && !toolEvent(event) {
		return
	}
	// 許可を求めたフックは、利用者に聞くのを遅らせないよう量を読まない。許可の問いに答えた知らせも、ツールが動き出すのを遅らせないよう読まない
	if hook.AgentID == "" && event != aiwire.EventPermissionAsked && event != aiwire.EventPermissionAnswered {
		var value any = aiwire.ContextUnknown
		if use, ok := read(hook); ok {
			value = use
		}
		body["contextUse"] = value
	}
	if hook.AgentID == "" && hook.Effort != nil && (event == aiwire.EventToolUsed || event == aiwire.EventTurnEnded) {
		body["effort"] = *hook.Effort
	}
	if hook.AgentID != "" && event == aiwire.EventToolUsed {
		body["subagent"] = true
	}
	if hook.AgentID == "" && event == aiwire.EventTurnEnded {
		if len(hook.LastTools) > 0 {
			body["lastTools"] = hook.LastTools
		}
		if branch, ok := gitBranchOnly(hook.Cwd); ok {
			body["branch"] = branch
		}
		if w, ok := gitWorktree(hook.Cwd); ok {
			body["worktree"] = w
		}
	}
	b, _ := json.Marshal(body)
	_, _ = api(b)
}

// toolEvent は、ツールの鍵を添える知らせ event か（ツールを使い終えた・許可を求めた・許可の問いに答えた）。サブエージェントの中のフックでも、これらは送る
func toolEvent(event string) bool {
	return event == aiwire.EventToolUsed || event == aiwire.EventPermissionAsked || event == aiwire.EventPermissionAnswered
}

// toolKey は、許可を求めたツールと、それを使い終えたツールを突き合わせる鍵（呼び出し id を持つ AI はその id、無ければサブエージェントの id・ツールの名前・入力から作る。ツールの名前が無ければ空）。
// 許可を求めたフックの入力にはツールの呼び出しの id が無い AI では、入力で見分ける（入力は、キーを並べ直して同じ物を同じ鍵にする）
func toolKey(hook hookInput) string {
	if hook.ToolCallID != "" {
		return hook.ToolCallID
	}
	if hook.ToolName == "" {
		return ""
	}
	input := []byte(hook.ToolInput)
	var v any
	if json.Unmarshal(input, &v) == nil {
		input, _ = json.Marshal(v)
	}
	sum := sha256.Sum256([]byte(hook.AgentID + "\x00" + hook.ToolName + "\x00" + string(input)))
	return hex.EncodeToString(sum[:12])
}
