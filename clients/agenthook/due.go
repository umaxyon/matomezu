package agenthook

// ターンの終わりと、読み直し・リフレッシュ・引継ぎを常駐に訊くフック: 常駐が答えた事を AI のフックの形で書く。話しかけのフックは talk.go

import (
	"encoding/json"
	"fmt"
	"io"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// WorkTitle は、ターンの終わりのフック: 常駐に作業名を訊き、ADE のワークスペースの表示名に書く（何も出さない。常駐が立っていない・名前が無ければ何もしない）
func (p Ports) WorkTitle(hook Input) {
	api := p.API(aiwire.WorkTitlePath)
	if api == nil || hook.SessionID == "" || (p.RenameWorkspace == nil && p.RenameSession == nil) {
		return
	}
	body, _ := json.Marshal(aiwire.SessionRequest{SessionID: hook.SessionID})
	out, err := api(body)
	var reply aiwire.WorkTitle
	if err != nil || json.Unmarshal(out, &reply) != nil {
		return
	}
	if p.RenameWorkspace != nil && reply.WorkTitle != "" {
		p.RenameWorkspace(hook.Cwd, reply.WorkTitle)
	}
	if p.RenameSession != nil && hook.AgentID == "" && reply.SessionTitle != nil && *reply.SessionTitle != "" {
		p.RenameSession(hook.SessionID, *reply.SessionTitle)
	}
}

// ReloadDue は、セッション session の会話の AI ごとの部品が今自分で読み直すかを常駐に訊き、読み直すなら reload を 1 行出す（ほか・届かなければ何も出さない）
func (p Ports) ReloadDue(out io.Writer, session string) {
	api := p.API(aiwire.ReloadDuePath)
	if api == nil || session == "" {
		return
	}
	body, _ := json.Marshal(aiwire.SessionRequest{SessionID: session})
	got, err := api(body)
	var reply aiwire.ReloadDue
	if err != nil || json.Unmarshal(got, &reply) != nil || !reply.Reload {
		return
	}
	fmt.Fprintln(out, "reload")
}

// RefreshDue は、セッション session の AI が受けたリフレッシュリクエストを常駐に訊く（無い・届かなければ Mode が空）
func (p Ports) RefreshDue(session string) aiwire.RefreshDue {
	api := p.API(aiwire.RefreshDuePath)
	if api == nil || session == "" {
		return aiwire.RefreshDue{}
	}
	body, _ := json.Marshal(aiwire.SessionRequest{SessionID: session})
	got, err := api(body)
	var reply aiwire.RefreshDue
	if err != nil || json.Unmarshal(got, &reply) != nil {
		return aiwire.RefreshDue{}
	}
	if reply.Mode == "" && reply.Text != "" {
		reply.Mode = aiwire.RefreshClear // mode を答えない古い常駐
	}
	if reply.Mode == aiwire.RefreshClear && reply.Text == "" {
		return aiwire.RefreshDue{}
	}
	return reply
}

// RefreshReady は、セッション session のターンが正常終了し、watch 側でリフレッシュを実行してよいと常駐に伝える
func (p Ports) RefreshReady(session string) {
	api := p.API(aiwire.RefreshReadyPath)
	if api == nil || session == "" {
		return
	}
	body, _ := json.Marshal(aiwire.SessionRequest{SessionID: session})
	_, _ = api(body)
}

// WriteRefreshDue は、受けたリフレッシュリクエスト due を部品に 1 行で出す（無ければ何も出さない）。
// asJSON なら {"mode", "text"} の JSON（やり方を読む部品）、でなければ会話のクリアの文だけ（やり方を読まない古い部品。会話のコンパクトは出さない）
func WriteRefreshDue(out io.Writer, due aiwire.RefreshDue, asJSON bool) {
	switch {
	case due.Mode == "":
	case asJSON:
		line, _ := json.Marshal(due)
		fmt.Fprintln(out, string(line))
	case due.Mode == aiwire.RefreshClear:
		fmt.Fprintln(out, due.Text)
	}
}

// Compacted は、会話のコンパクトのあとのフック: セッション session の会話がコンパクトされたと常駐に知らせ、会話に渡し直す参加を伝える文を返す
// （joinedMax は、AI のプログラムが渡せる字数の上限。0 は上限なし。結んだ参加者が無い・届かなければ空）
func (p Ports) Compacted(session string, joinedMax int) string {
	text, _ := p.TellCompacted(session, joinedMax)
	return text
}

// TellCompacted は、Compacted と同じ文と、常駐が立っていたか（立っていなければ、知らせていない）を返す
func (p Ports) TellCompacted(session string, joinedMax int) (text string, running bool) {
	api := p.API(aiwire.CompactedPath)
	return tellCompacted(aiwire.CompactedRequest{SessionID: session, JoinedMax: joinedMax}, api), api != nil
}

// CompactStarting は、会話のコンパクトの前のフックしか無い AI のプログラムのとき: これから始まると常駐に知らせ、Compacted と同じ文を返す
func (p Ports) CompactStarting(session string, joinedMax int) string {
	return tellCompacted(aiwire.CompactedRequest{SessionID: session, JoinedMax: joinedMax, Phase: aiwire.CompactStarting}, p.API(aiwire.CompactedPath))
}

func tellCompacted(told aiwire.CompactedRequest, api API) string {
	if api == nil || told.SessionID == "" {
		return ""
	}
	body, _ := json.Marshal(told)
	got, err := api(body)
	var reply aiwire.HookText
	if err != nil || json.Unmarshal(got, &reply) != nil {
		return ""
	}
	return reply.Text
}

// AnswerCompacted は、会話の始まりのフック（hook）が会話のコンパクトのあと（source compact）なら、常駐に知らせ、参加を伝える文を会話に足す答えを出す
// （頼んだ会話のコンパクトも、AI のプログラムが自分でしたものも。joinedMax は AI のプログラムの事情。ほかの始まりと、渡す文が無ければ何も出さない）
func (p Ports) AnswerCompacted(out io.Writer, hook Input, joinedMax int) {
	if hook.Source != sourceCompact || hook.AgentID != "" {
		return
	}
	if text := p.Compacted(hook.SessionID, joinedMax); text != "" {
		fmt.Fprintln(out, string(ContextOutput(hook.EventName(), text)))
	}
}

// sourceCompact は、会話の始まりのフック（SessionStart）の source の、会話のコンパクトのあとに始まった印（Claude Code・Codex で同じ）
const sourceCompact = "compact"

// HandoffDue は、セッションの AI がターンを終える前にする事（前の作業の事とノートを書いて会話を空にする頼みか、会話を空にできなかった知らせ）を常駐に訊き、
// ターンを終えずに続けさせるために AI に渡す文を返す（続けさせる答えの形は、AI のプログラムごとの部品が決める）。
// 止めて続けさせたターンの終わり（stop_hook_active）は止めない（1 ターンに 1 度。利用者がそのワーカーブックを直している間は書けず、止め続けると抜けられない）。
// サブエージェント・常駐に届かない・する事が無いなら空
func (p Ports) HandoffDue(hook Input) string {
	api := p.API(aiwire.HandoffDuePath)
	if api == nil || hook.SessionID == "" || hook.AgentID != "" || hook.StopHookActive {
		return ""
	}
	body, _ := json.Marshal(aiwire.SessionRequest{SessionID: hook.SessionID})
	got, err := api(body)
	var reply aiwire.HookText
	if err != nil || json.Unmarshal(got, &reply) != nil {
		return ""
	}
	return reply.Text
}
