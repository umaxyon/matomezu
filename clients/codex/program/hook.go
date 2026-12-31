package program

import (
	"context"
	"io"
	"time"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// Hooks は、Codex のフックの中身と、それが使う常駐と matomezu run への口（入口が組み立てる。テストで差し替える）
type Hooks struct {
	agenthook.Ports
	Run agenthook.RunPorts
}

// Stop は、ターンの終わり（割り込まれたときも）に、作業名を ADE のワークスペースの表示名に書き、呼び出しの結果に載った知らせが AI に渡ったかを確かめ、ターンの終わりとコンテキストの量を知らせる。
// 割り込まれたのでないターンの終わりに、AI がする事が残っていればターンを止めずに続けさせる。
// 無ければ、matomezu run の中でリフレッシュリクエストのやり方があるとき、AI のリフレッシュリクエスト（会話のクリアをして文を打つ、または会話のコンパクト）を matomezu run に頼む
func (h Hooks) Stop(out io.Writer, hook agenthook.Input) {
	event := hook.HookEventName
	if !ClearableTurnEnd(event) {
		h.interrupted(hook)
		return
	}
	// matomezu run が会話のクリアかコンパクトの頼みをまだ待っているなら（下書きが消えるのを待つ間に、利用者が話しかけた）、そのまま任せる（続けさせもしない）
	keepable := !h.Run.Pending()
	refreshable := len(h.Run.RefreshModes()) > 0 && keepable
	hook.HookEventName = TurnEndName(event)
	hook.Host = h.Host()
	h.WorkTitle(hook)
	hook.ChecksReplies = true
	h.CheckReplies(hook, Heard)
	hook.Effort = Effort(hook.TranscriptPath)
	h.SendContextUse(hook, readContextUse)
	h.endTurn(out, hook, RunEvent(event), keepable, refreshable)
}

// interrupted は、割り込まれたターンの終わりを知らせる。Codex はこのフックを 1 秒で打ち切る（0.180.0）ので、ターンが終わった事を先に、
// 間に合わなくても次のターンの終わりに済む物（知らせが AI に渡ったかの確かめと、作業名）をあとにする
func (h Hooks) interrupted(hook agenthook.Input) {
	event := RunEvent(hook.HookEventName)
	hook.HookEventName = TurnEndName(hook.HookEventName)
	hook.Host = h.Host()
	hook.ChecksReplies = true
	hook.Effort = Effort(hook.TranscriptPath)
	h.SendContextUse(hook, readContextUse)
	h.Run.Notify(event, hook.SessionID, hook.TurnID)
	h.CheckReplies(hook, Heard)
	h.WorkTitle(hook)
}

// endTurn は、ターンの終わり hook で、続けさせるか、matomezu run に入力待ち（event）を知らせる。
// 続けさせてよい（keepable: matomezu run が会話のクリアかコンパクトの頼みを待っていない）なら、AI がする事が残っていれば、続けさせる答えを out に出す。
// 続けさせるときは入力待ちを知らせない（matomezu run が、続くターンに文を打たないように）。
// リフレッシュリクエストのやり方がある（refreshable）なら、続けさせないときに、AI のリフレッシュリクエストをそのやり方で頼む
func (h Hooks) endTurn(out io.Writer, hook agenthook.Input, event string, keepable, refreshable bool) {
	if keepable {
		if text := h.HandoffDue(hook); text != "" {
			agenthook.KeepTurnGoing(out, text)
			return
		}
	}
	h.Run.Notify(event, hook.SessionID, hook.TurnID)
	if !refreshable {
		return
	}
	h.Run.Refresh(hook.SessionID, h.RefreshDue(hook.SessionID))
}

// ContextUse は、ツールを使ったあと・会話のコンパクトのあと・許可を求めたときに、コンテキストの量を知らせる（matomezu run の中なら、それにもフックの出来事を知らせる）。
// 会話のコンパクトのあと（PostCompact）なら、会話のコンパクトが済んだと常駐に知らせる（渡し直す文は、次の SessionStart で渡す。PostCompact の答えは AI に届かない）
func (h Hooks) ContextUse(out io.Writer, hook agenthook.Input) {
	if hook.HookEventName == PostCompactName && hook.AgentID != "" {
		// サブエージェントのコンパクトは、親の会話に頼んだ会話のコンパクトが済んだのではない
		return
	}
	h.Run.Notify(RunEvent(hook.HookEventName), hook.SessionID, hook.TurnID)
	if hook.HookEventName == PermissionRequestName && AutoReviewed(hook.TranscriptPath) {
		// 問いには Codex の自動の判定が答え、利用者の画面には出ない（鳥に許可待ちの印を出さない）
		return
	}
	hook.Host = h.Host()
	hook.ChecksReplies = true
	hook.Effort = Effort(hook.TranscriptPath)
	h.SendContextUse(hook, readContextUse)
	if hook.HookEventName == PermissionRequestName {
		h.askPermission(out, hook)
	}
	// ファイルを編集したあと: 編集先の worktree を知らせ、答えの文を AI に渡す（Codex には編集の前に文を渡すフックが無い）
	if hook.HookEventName == "PostToolUse" && hook.ToolName == ApplyPatchName {
		if notice := h.WorktreeEditNotice(hook, PatchPaths(hook.ToolInput)); notice != "" {
			_, _ = out.Write(agenthook.ContextOutput("PostToolUse", notice))
		}
	}
	if hook.HookEventName == PostCompactName {
		h.Compacted(hook.SessionID, 0)
	}
}

// BeforeTool は、許可をまとめて求めるツール（RequestPermissionsName）の前に、利用者に問いが出る事を、matomezu run と常駐に知らせる。
// このツールの問いには PermissionRequest のフックが来ない。待たずに戻り、何も答えないので、問いはいつもどおり Codex に出る。
// 許しても断っても PostToolUse が同じ呼び出しで来て、中断すれば Interrupt が来るので、許可待ちの印はそこで下りる
func (h Hooks) BeforeTool(hook agenthook.Input) {
	if hook.HookEventName != "PreToolUse" || hook.ToolName != RequestPermissionsName || !asksPermissions(hook.TranscriptPath) {
		return
	}
	hook.HookEventName = PermissionRequestName
	h.Run.Notify(RunEvent(hook.HookEventName), hook.SessionID, hook.TurnID)
	hook.Host = h.Host()
	h.SendContextUse(hook, readContextUse)
}

// permissionWait は、許可を求めたフックが、利用者が画面で答えるのを待つ上限（Codex がフックを待つ、初めの 600 秒より短く。延ばすとフックの定義が変わり、利用者が承認し直すことになる）
const permissionWait = 570 * time.Second

// askPermission は、許可を求めたフックで、利用者が画面で答えるのを待ち、その答えを Codex に返す。
// Codex は、フックが終わるまで端末に問いを出さないので、待つのは、利用者が端末の前にいないと matomezu run が分かる間だけ
func (h Hooks) askPermission(out io.Writer, hook agenthook.Input) {
	call, ok := PermissionCall(hook.ToolName, hook.ToolInput)
	if !ok || !h.Run.Away() {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), permissionWait)
	defer cancel()
	go func() {
		// 利用者が端末に戻ったら、待つのをやめる（Codex が端末に問いを出す）
		for ctx.Err() == nil && h.Run.Away() {
			time.Sleep(awayEvery)
		}
		cancel()
	}()
	if agenthook.WaitPermission(ctx, out, hook, call, h.Permission()) {
		// 端末に問いは出ない。matomezu run に、キーを問いへの答えと見るのをやめさせる
		h.Run.Notify(RunEventTool, hook.SessionID, hook.TurnID)
	}
}

// awayEvery は、利用者が端末に戻ったかを matomezu run に訊く間
const awayEvery = 300 * time.Millisecond

// readContextUse は、Codex の会話の記録（rollout）から、今のコンテキストの量と上限を読む（context.go）
func readContextUse(hook agenthook.Input) aiwire.ContextUse {
	return ReadContextUse(hook.TranscriptPath, Home())
}

// Prompt は、ターンの始まりのフック（mismatch は、部品がこの matomezu より新しい事。新しくなければ nil）
func (h Hooks) Prompt(out io.Writer, hook agenthook.Input, mismatch *aiwire.PartMismatch) {
	modes := h.Run.RefreshModes()
	if hook.AgentID == "" {
		h.Run.Notify(RunEvent(hook.HookEventName), hook.SessionID, hook.TurnID)
	}
	h.AnswerPrompt(out, hook, agenthook.Talk{
		Titled:       HookSetsTitle,
		Program:      Name,
		PartMismatch: mismatch,
		RefreshModes: modes,
		JoinedMax:    JoinedMax,
	})
}

// Model は、セッションのモデルとコンテキストの量を知らせる。会話のコンパクトのあとの始まり（Codex では、そのあと最初に打った文で来る）なら、
// 参加を伝える文を会話に渡し直す（AnswerCompacted）
func (h Hooks) Model(out io.Writer, hook agenthook.Input) {
	h.Run.Notify(RunEvent(hook.HookEventName), hook.SessionID, hook.TurnID)
	hook.Host = h.Host()
	h.SendModel(hook)
	hook.ChecksReplies = true
	h.SendContextUse(hook, readContextUse)
	h.AnswerCompacted(out, hook, JoinedMax)
}
