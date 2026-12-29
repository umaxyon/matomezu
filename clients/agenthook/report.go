package agenthook

// フックが常駐に送る物: モデルと、セッションのコンテキストの量（許可を求めたツールと使い終えたツールを突き合わせる鍵を添えて）。話しかけのフックは talk.go

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// SendModel は、フックが知らせるモデルを常駐に送る（部品が effort を読んでいれば添える）。モデルかセッション id が無いか、常駐が立っていなければ何もしない。常駐が受け取ったかを返す
func (p Ports) SendModel(hook Input) (sent bool) {
	return hook.model() != "" && p.SendSession(hook)
}

// SendSession は、セッションが AI のプログラムのどのプロセスで動いているかを、分かればモデルを添えて常駐に送る（モデルが空なら、常駐は参加者の結び直しだけを行う）。常駐が受け取ったかを返す
func (p Ports) SendSession(hook Input) (sent bool) {
	api := p.API(aiwire.ModelPath)
	if api == nil || hook.SessionID == "" {
		return false
	}
	body := aiwire.ModelReport{SessionID: hook.SessionID, Model: hook.model(), Host: hook.Host, HostSpace: HostSpace(hook.Host), Effort: hook.Effort}
	b, _ := json.Marshal(body)
	_, err := api(b)
	return err == nil
}

// ContextReader は、フックの入力から、そのセッションの今のコンテキストの量と AI の側の上限を読む物（その AI の事情。読めなければゼロ値）
type ContextReader func(hook Input) aiwire.ContextUse

// SendContextUse は、セッションの今のコンテキストの量と上限を常駐に送る（読めなければ読めないと送る。read が nil なら、いつも読めない）。部品が量をほかのフックで知らせるなら（ContextUseApart）、量には触れない。ツールを使い終えた・ターンが終わった・利用者にツールの許可を求めた・
// 利用者が許可の問いに答えたフックなら、その印（event）と、ツールを使い終えた・許可を求めた・許可の問いに答えたフックならツールの鍵（tool。ToolKey。どの問いか分からなければ添えない）も添える。
// ツールを使い終えた・ターンが終わったフックは、部品がモデルの effort を読んでいれば添える（サブエージェントの物は親の会話の物ではないので添えない）。
// サブエージェントの中のフックは、量を読まずに、ツールを使い終えた・許可を求めた・許可の問いに答えた印だけを送る（量は親の会話の物ではない。サブエージェントを待つ間も AI は動いている）。ツールを使い終えた物には、サブエージェントの物だと添える（subagent）。
// ターンが終わったフックは、部品が読んでいれば、最後に使ったツールの呼び出しの id の並び（lastTools）も添える（自動の判定に断られて止まったかを常駐が見分ける）。
// 許可を求めた・許可の問いに答えたフックも量を読まない。ターンが終わったフックは、AI のプログラムが動くディレクトリの git のブランチにだけあるコミット（Git.BranchOnly。読めなければ添えない）も添える（マージ催促）。
// 同じディレクトリの worktree の値（Git.Worktree。読めなければ添えない）も添える（worktree 重複通知の居る所）。
// 何も書かない（AI のコンテキストを使わない。許可を求めたフックでは、何も書かなければ AI のプログラムがいつもどおり利用者に聞く）。常駐が立っていない・セッション id が無いなら何もしない（答えは読まない）
func (p Ports) SendContextUse(hook Input, read ContextReader) {
	api := p.API(aiwire.ContextUsePath)
	if api == nil || hook.SessionID == "" {
		return
	}
	body := aiwire.ContextReport{SessionID: hook.SessionID, Host: hook.Host, HostSpace: HostSpace(hook.Host)}
	if hook.ChecksReplies && hook.TranscriptPath != "" {
		body.Checks = true
	}
	event := hookEvent(hook.HookEventName)
	if event != "" {
		body.Event = event
	}
	if key := ToolKey(hook); key != "" && toolEvent(event) {
		body.Tool = key
	}
	if hook.AgentID != "" && !toolEvent(event) {
		return
	}
	// 許可を求めたフックは、利用者に聞くのを遅らせないよう量を読まない。許可の問いに答えた知らせも、ツールが動き出すのを遅らせないよう読まない
	if hook.AgentID == "" && !hook.ContextUseApart && event != aiwire.EventPermissionAsked && event != aiwire.EventPermissionAnswered {
		var value any = aiwire.ContextUnknown
		if read != nil {
			if use := read(hook); use != (aiwire.ContextUse{}) {
				value = use
			}
		}
		body.ContextUse, _ = json.Marshal(value)
	}
	if hook.AgentID == "" && hook.Effort != nil && (event == aiwire.EventToolUsed || event == aiwire.EventTurnEnded) {
		body.Effort = hook.Effort
	}
	if hook.AgentID != "" && event == aiwire.EventToolUsed {
		body.Subagent = true
	}
	if hook.AgentID == "" && event == aiwire.EventTurnEnded {
		if len(hook.LastTools) > 0 {
			body.LastTools = hook.LastTools
		}
		if branch, ok := p.Git.BranchOnly(hook.Cwd); ok {
			body.Branch = &branch
		}
		if w, ok := p.Git.Worktree(hook.Cwd); ok {
			body.Worktree = &w
		}
	}
	b, _ := json.Marshal(body)
	_, _ = api(b)
}

// toolEvent は、ツールの鍵を添える知らせ event か（ツールを使い終えた・許可を求めた・許可の問いに答えた）。サブエージェントの中のフックでも、これらは送る
func toolEvent(event string) bool {
	return event == aiwire.EventToolUsed || event == aiwire.EventPermissionAsked || event == aiwire.EventPermissionAnswered
}

// ToolKey は、許可を求めたツールと、それを使い終えたツールを突き合わせる鍵（呼び出し id を持つ AI はその id、無ければサブエージェントの id・ツールの名前・入力から作る。ツールの名前が無ければ空）。
// 許可を求めたフックの入力にはツールの呼び出しの id が無い AI では、入力で見分ける（入力は、キーを並べ直して同じ物を同じ鍵にする）
func ToolKey(hook Input) string {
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

// hookEvent は、フックのイベント名 name の、POST /api/ai/context-use の event（どれでもなければ空）。
// 名前は Claude Code と Codex で同じ
func hookEvent(name string) string {
	switch name {
	case "PostToolUse":
		return aiwire.EventToolUsed
	case "Stop":
		return aiwire.EventTurnEnded
	case "PermissionRequest":
		return aiwire.EventPermissionAsked
	case "Interrupt", PermissionAnsweredName:
		return aiwire.EventPermissionAnswered
	}
	return ""
}

// PermissionAnsweredName は、AI のプログラムのフックには無い、利用者がツールの使用の許可の問いに答えたことの、フックの入力のイベント名
// （Claude Code の matomezu の mod が、許されたツールが動き出す前に、そのツールの名前と入力を添えて context-use に渡す）
const PermissionAnsweredName = "PermissionAnswered"
