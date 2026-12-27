package main

// ターンの終わりと、読み直し・リフレッシュ・引継ぎを常駐に訊くフック: 常駐が答えた事を AI のフックの形で書く。話しかけのフックの決まりは hook.go

import (
	"encoding/json"
	"fmt"
	"io"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// workTitle は、ターンの終わりのフック: 常駐に作業名を訊き、ADE のワークスペースの表示名に書く（何も出さない。常駐が立っていない・名前が無ければ何もしない）
func workTitle(hook hookInput, api hookAPI) {
	if api == nil || hook.SessionID == "" || (hook.Rename == nil && hook.RenameSession == nil) {
		return
	}
	body, _ := json.Marshal(aiwire.SessionRequest{SessionID: hook.SessionID})
	out, err := api(body)
	var reply aiwire.WorkTitle
	if err != nil || json.Unmarshal(out, &reply) != nil {
		return
	}
	if hook.Rename != nil && reply.WorkTitle != "" {
		hook.Rename(hook.Cwd, reply.WorkTitle)
	}
	if hook.RenameSession != nil && hook.AgentID == "" && reply.SessionTitle != nil && *reply.SessionTitle != "" {
		hook.RenameSession(hook.SessionID, *reply.SessionTitle)
	}
}

// reloadDue は、セッション session の会話の AI ごとの部品が今自分で読み直すかを常駐に訊き、読み直すなら reload を 1 行出す（ほか・届かなければ何も出さない）
func reloadDue(out io.Writer, session string, api hookAPI) {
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

// refreshDue は、セッション session の AI が受けたリフレッシュリクエストを常駐に訊く（無い・届かなければ Mode が空）
func refreshDue(session string, api hookAPI) refreshAsked {
	if api == nil || session == "" {
		return refreshAsked{}
	}
	body, _ := json.Marshal(aiwire.SessionRequest{SessionID: session})
	got, err := api(body)
	var reply refreshAsked
	if err != nil || json.Unmarshal(got, &reply) != nil {
		return refreshAsked{}
	}
	if reply.Mode == "" && reply.Text != "" {
		reply.Mode = aiwire.RefreshClear // mode を答えない古い常駐
	}
	if reply.Mode == aiwire.RefreshClear && reply.Text == "" {
		return refreshAsked{}
	}
	return reply
}

// refreshReady は、セッション session のターンが正常終了し、watch 側でリフレッシュを実行してよいと常駐に伝える
func refreshReady(session string, api hookAPI) {
	if api == nil || session == "" {
		return
	}
	body, _ := json.Marshal(aiwire.SessionRequest{SessionID: session})
	_, _ = api(body)
}

// refreshAsked は、常駐が答えたリフレッシュリクエスト: やり方 Mode（aiwire.RefreshClear か RefreshCompact。無ければ空）と、会話のクリアのあとに打つ文 Text
type refreshAsked = aiwire.RefreshDue

// writeRefreshDue は、受けたリフレッシュリクエスト due を部品に 1 行で出す（無ければ何も出さない）。
// asJSON なら {"mode", "text"} の JSON（やり方を読む部品）、でなければ会話のクリアの文だけ（やり方を読まない古い部品。会話のコンパクトは出さない）
func writeRefreshDue(out io.Writer, due refreshAsked, asJSON bool) {
	switch {
	case due.Mode == "":
	case asJSON:
		line, _ := json.Marshal(due)
		fmt.Fprintln(out, string(line))
	case due.Mode == aiwire.RefreshClear:
		fmt.Fprintln(out, due.Text)
	}
}

// compacted は、会話のコンパクトのあとのフック: セッション session の会話がコンパクトされたと常駐に知らせ、会話に渡し直す参加を伝える文を返す
// （joinedMax は、AI のプログラムが渡せる字数の上限。0 は上限なし。結んだ参加者が無い・届かなければ空）
func compacted(session string, joinedMax int, api hookAPI) string {
	return tellCompacted(aiwire.CompactedRequest{SessionID: session, JoinedMax: joinedMax}, api)
}

// compactStarting は、会話のコンパクトの前のフックしか無い AI のプログラムのとき: これから始まると常駐に知らせ、compacted と同じ文を返す
func compactStarting(session string, joinedMax int, api hookAPI) string {
	return tellCompacted(aiwire.CompactedRequest{SessionID: session, JoinedMax: joinedMax, Phase: aiwire.CompactStarting}, api)
}

func tellCompacted(told aiwire.CompactedRequest, api hookAPI) string {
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

// hookCompacted は、会話の始まりのフック（hook）が会話のコンパクトのあと（source compact）なら、常駐に知らせ、参加を伝える文を会話に足す答えを出す
// （頼んだ会話のコンパクトも、AI のプログラムが自分でしたものも。joinedMax は AI のプログラムの事情。ほかの始まりと、渡す文が無ければ何も出さない）
func hookCompacted(out io.Writer, hook hookInput, joinedMax int, api hookAPI) {
	if hook.Source != sourceCompact || hook.AgentID != "" {
		return
	}
	text := compacted(hook.SessionID, joinedMax, api)
	if text == "" {
		return
	}
	answer := map[string]any{"hookSpecificOutput": map[string]any{"hookEventName": hook.eventName(), "additionalContext": text}}
	line, _ := json.Marshal(answer)
	fmt.Fprintln(out, string(line))
}

// sourceCompact は、会話の始まりのフック（SessionStart）の source の、会話のコンパクトのあとに始まった印（Claude Code・Codex で同じ）
const sourceCompact = "compact"

// blockForHandoff は、セッションの AI がターンを終える前にする事（前の作業の事とノートを書いて会話を空にする頼みか、会話を空にできなかった知らせ）を常駐に訊き、
// あれば止めて続けさせる答えを keep で出す（AI のプログラムごとの答えの形）。
// 止めて続けさせたターンの終わり（stop_hook_active）は止めない（1 ターンに 1 度。利用者がそのワーカーブックを直している間は書けず、止め続けると抜けられない）。
// サブエージェント・常駐に届かない・する事が無いなら何も出さない
func blockForHandoff(out io.Writer, hook hookInput, api hookAPI, keep func(out io.Writer, reason string)) {
	if api == nil || hook.SessionID == "" || hook.AgentID != "" || hook.StopHookActive {
		return
	}
	body, _ := json.Marshal(aiwire.SessionRequest{SessionID: hook.SessionID})
	got, err := api(body)
	var reply aiwire.HookText
	if err != nil || json.Unmarshal(got, &reply) != nil || reply.Text == "" {
		return
	}
	keep(out, reply.Text)
}
