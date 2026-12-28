package program

import (
	"cmp"
	"os"
	"strings"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// Hooks は、端末版の Grok のフックの中身と、それが使う常駐と matomezu run への口（入口が組み立てる。テストで差し替える）
type Hooks struct {
	agenthook.Ports
	Run agenthook.RunPorts
	Held
}

// input は、フックの入力 in を、AI を問わないフックの入力に読み替える
func (h Hooks) input(in Input) agenthook.Input {
	hook := agenthook.Input{
		SessionID: in.SessionID, HookEventName: in.HookEventName, Model: in.ModelID, Prompt: in.Prompt, ToolName: in.ToolName, ToolInput: in.ToolInput,
		Cwd: in.Cwd, StopHookActive: in.StopHookActive, Host: h.Host(),
	}
	switch {
	case in.AsksPermission():
		// 何の許可かは来ないので、ツールを名指さない
		hook.HookEventName, hook.ToolName = "PermissionRequest", ""
	case in.TurnEnd():
		hook.HookEventName = "Stop"
	}
	return hook
}

// Prompt は、話しかけのフック: ターンの始まりを常駐に知らせ、AI に渡す文を書き留める（Grok は、このフックの答えを AI に渡さない）。part は、部品が、それを動かすこの matomezu より新しい事（新しくない・分からないなら nil）
func (h Hooks) Prompt(in Input, part *aiwire.PartMismatch) {
	if in.Subagent() {
		return
	}
	h.Run.Notify(RunEvent(in), in.SessionID, "")
	said := h.Talked(h.input(in), h.Annotations(in.SessionID), agenthook.Talk{
		RefreshModes: h.Run.RefreshModes(), PartMismatch: part, JoinedMax: JoinedMax,
	})
	h.TakeTurn(in.SessionID) // 前のターンの物
	text, woken := strings.CutPrefix(said.ForAI, aiwire.WokenText)
	h.Hold(in.SessionID, text)
	if woken {
		h.HoldTurn(in.SessionID, aiwire.WokenText)
	}
}

// Model は、会話の始まりのフック: 会話がこのプロセスで動いている事と、分かれば会話のモデルを知らせる（開き直した会話は、モデルが来なくても、話しかける前から起こす知らせが届くように）
func (h Hooks) Model(in Input) {
	if in.Subagent() {
		return
	}
	h.DropOld()
	h.Run.Notify(RunEvent(in), in.SessionID, "")
	h.SendSession(h.input(in))
}

// Edit は、ファイルを編集するツールを使う前のフックの答え（ほかの AI が同じ worktree に居ることを伝える文。無ければ nil）
func (h Hooks) Edit(in Input) []byte {
	paths := in.EditPaths()
	if len(paths) == 0 {
		return nil
	}
	hook := h.input(in)
	if in.Subagent() {
		hook.SessionID, hook.AgentID = h.parentOf(in.SessionID), in.SessionID
	}
	return Inject(in.HookEventName, h.WorktreeEditNotice(hook, paths))
}

// parentSuffix は、サブエージェントの会話の、一番上の親の会話を覚えるファイルの名前の終わり
const parentSuffix = ".parent"

// Subagent は、サブエージェントが始まるフック: 一番上の親の会話を覚える（サブエージェントのほかのフックには、親の会話の id が来ない）
func (h Hooks) Subagent(in Input) {
	if file := h.File(in.SubagentID, parentSuffix); file != "" {
		_ = os.WriteFile(file, []byte(cmp.Or(h.parentOf(in.SessionID), in.SessionID)), 0o600)
	}
}

// parentOf は、サブエージェントの会話 session の、一番上の親の会話（分からなければ空）
func (h Hooks) parentOf(session string) string {
	file := h.File(session, parentSuffix)
	if file == "" {
		return ""
	}
	b, _ := os.ReadFile(file)
	return string(b)
}

// ContextUse は、ツールを使い終えた・会話のコンパクトをした・許可を求めたフックの答え（渡す文が無ければ nil）
func (h Hooks) ContextUse(in Input) []byte {
	if in.Subagent() || (in.HookEventName == "Notification" && !in.AsksPermission() && !in.Settled()) {
		return nil
	}
	h.Run.Notify(RunEvent(in), in.SessionID, "")
	hook := h.input(in)
	if RunEvent(in) == RunEventCompacted {
		h.Hold(in.SessionID, h.Compacted(in.SessionID, JoinedMax))
		// コンパクトのあとの量は、次のモデルの応答まで記録に無い。前の量を残さないよう、読めないと送る
		h.SendContextUse(hook, nil)
		return nil
	}
	h.SendContextUse(hook, readContextUse)
	if !TakesText(in.HookEventName) {
		return nil
	}
	return Inject(in.HookEventName, strings.TrimSpace(h.TakeTurn(in.SessionID)+"\n"+h.Take(in.SessionID)))
}

// Stop は、ターンの終わりのフックの答え。続けさせてよい終わりに、AI に渡していない文か、AI がする事が残っていれば、1 度だけターンを続けさせる。
// 続けさせないときは、matomezu run に入力待ちを知らせ、AI のリフレッシュリクエストを頼む
func (h Hooks) Stop(in Input) []byte {
	if in.Subagent() {
		return nil
	}
	hook := h.input(in)
	h.WorkTitle(hook)
	h.SendContextUse(hook, readContextUse)
	keepable := in.KeepableTurnEnd() && !h.Run.Pending()
	if keepable && !in.StopHookActive {
		h.Hold(in.SessionID, h.HandoffDue(hook))
		if text := h.Take(in.SessionID); text != "" {
			return KeepTurnGoing(text)
		}
	}
	h.Run.Notify(RunEvent(in), in.SessionID, "")
	if !keepable || len(h.Run.RefreshModes()) == 0 {
		return nil
	}
	h.Run.RunRefresh(in.SessionID, h.RefreshDue(in.SessionID))
	return nil
}

// readContextUse は、端末版の Grok の会話の記録から、今のコンテキストの量と上限を読む（context.go）
func readContextUse(hook agenthook.Input) aiwire.ContextUse {
	return ReadContextUse(Home(), hook.SessionID)
}

// Call は、matomezu のツールを使う前のフックの答え（会話を書き足した引数。サブエージェントの join なら断る。matomezu のツールでなければ nil）
func Call(in Input) []byte {
	switch {
	case in.JoinsFromSubagent():
		return DenyCall(aiwire.SubagentJoinText)
	case in.MatomezuCall():
		return AddCall(in)
	}
	return nil
}

// PartFailed は、部品の行を読めなかったフックの答え（ターンを続けさせてよい終わりにだけ、原因の部品と直し方 text を渡す）
func PartFailed(in Input, text string) []byte {
	if in.KeepableTurnEnd() && !in.StopHookActive {
		return KeepTurnGoing(text)
	}
	return nil
}
