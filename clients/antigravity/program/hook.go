package program

import (
	"os"
	"slices"
	"strings"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// Hooks は、Antigravity のフックの中身と、それが使う常駐と matomezu run への口（入口が組み立てる。テストで差し替える）
type Hooks struct {
	agenthook.Ports
	Run        agenthook.RunPorts
	PermNotice func() string // 開発用: 許可待ち監視の壊れを 1 度だけ返す（nil なら何も返さない）
}

// input は、フックの入力 in を、常駐に添える Antigravity のプロセス id を付けて読み替え、matomezu run にフックの出来事を知らせる（ターンの終わりは Stop が知らせる）
func (h Hooks) input(in Input) agenthook.Input {
	hook := hookInput(in)
	hook.Host = h.Host()
	if event := RunEvent(in); event != RunEventIdle {
		h.Run.Notify(event, hook.SessionID, "")
	}
	return hook
}

// hookInput は、Antigravity のフックの入力 in を、AI を問わないフックの入力に読み替える。
// 会話は一番上の会話の id で名乗り、サブエージェントの会話なら、その会話の id をサブエージェントの id にする
func hookInput(in Input) agenthook.Input {
	hook := agenthook.Input{
		SessionID:      in.Session(),
		TranscriptPath: in.TranscriptPath,
		HookEventName:  in.HookEventName,
		Model:          in.ModelName,
		Prompt:         in.LastUserInput,
		ToolName:       in.ToolCall.Name,
		ToolInput:      in.ToolCall.Args,
		ToolCallID:     in.ToolCall.ID,
		Cwd:            in.Cwd,
		StopHookActive: in.ContinuationActive,
	}
	if in.Subagent() {
		hook.AgentID = in.ConversationID
	}
	return hook
}

// Prompt は、モデルの呼び出しの前のフック: ターンの頭の呼び出しか、会話のモデルが変わっていれば、モデルを知らせる（常駐は、参加していない会話のモデルを
// メモリにだけ持ち、起動し直すと忘れるので、ターンの頭では変わっていなくても知らせる）。ターンの頭の呼び出しなら、待つアノテーションの文を添えてターンの始まりを知らせ、
// 常駐が AI に渡す文を会話に足す答えを返す（サブエージェントの会話のターンは、利用者が話しかけたのでないので知らせない）。
// 自動・手動のコンパクト（transcript の新規 CHECKPOINT）を検知したら、参加を伝える文を渡し直す（ターンの途中の自動コンパクトも次のモデル呼び出しで拾う）。
// 編集の直後に書き留めた worktree 重複通知があれば、どの呼び出しでも（サブエージェントの会話でも）会話に足す。
// 会話のコンパクトのコマンドのターンは、利用者が話しかけたのでないので知らせず、文も足さない（足しても要約に紛れる。待つ文は次のターンで渡す）。
// part は、部品が、それを動かすこの matomezu より新しい事（新しくない・分からないなら nil）
func (h Hooks) Prompt(in Input, part *aiwire.PartMismatch) []byte {
	if !in.Subagent() && in.CompactTurnStart() {
		h.input(in)
		return Empty
	}
	held := TakeWorktreeNotice(in.ArtifactDirectoryPath)
	if in.Subagent() {
		return Inject(held)
	}
	hook := h.input(in)
	if in.TurnStart() || ModelChanged(in.ArtifactDirectoryPath, in.ModelName) {
		h.sendModel(hook, in)
	}
	extra := held
	if stepIdx, ok := NewCheckpoint(in.ArtifactDirectoryPath, in.TranscriptPath); ok {
		if note, running := h.TellCompacted(hook.SessionID, 0); running {
			if note != "" {
				extra = strings.TrimSpace(note + "\n" + extra)
			}
			RememberCheckpoint(in.ArtifactDirectoryPath, stepIdx)
		}
	}
	if !in.TurnStart() {
		return Inject(extra)
	}
	modes := h.Run.RefreshModes()
	if h.PermNotice != nil {
		if note := h.PermNotice(); note != "" {
			extra = strings.TrimSpace(extra + "\n" + note)
		}
	}
	said := h.Talked(hook, h.Annotations(hook.SessionID), agenthook.Talk{RefreshModes: modes, PartMismatch: part})
	return Inject(strings.TrimSpace(said.ForAI + "\n" + extra))
}

// Model は、会話の始まりのフック: 会話のモデルとコンテキストの量を知らせる（サブエージェントの会話のモデルは知らせない）
func (h Hooks) Model(in Input) []byte {
	if in.Subagent() {
		return Empty
	}
	hook := h.input(in)
	h.sendModel(hook, in)
	h.SendContextUse(hook, readContextUse)
	return Empty
}

// sendModel は、会話のモデルと effort を常駐に知らせ、知らせたモデルを会話の成果物のフォルダに書き留める（常駐が受け取らなければ書き留めない。次の呼び出しで知らせる）
func (h Hooks) sendModel(hook agenthook.Input, in Input) {
	if in.ModelName == "" {
		return
	}
	model, effort := SplitModel(in.ModelName)
	hook.Model, hook.Effort = model, &effort
	if h.SendModel(hook) {
		RememberModel(in.ArtifactDirectoryPath, in.ModelName)
	}
}

// ContextUse は、ツールを使い終えたフック: ツールを使い終えた事を知らせる。ファイルを編集したツールなら、編集先の worktree を知らせ、
// 常駐が答えた文を次のモデルの呼び出しで会話に足すよう書き留める（PostToolUse の答えは会話に文を足せない）
func (h Hooks) ContextUse(in Input) []byte {
	hook := h.input(in)
	h.SendContextUse(hook, readContextUse)
	if paths := EditPaths(in.ToolCall.Name, in.ToolCall.Args); len(paths) > 0 {
		HoldWorktreeNotice(in.ArtifactDirectoryPath, h.WorktreeEditNotice(hook, paths))
	}
	return Empty
}

// Stop は、ターンの終わりのフック: 作業名を ADE のワークスペースの表示名に書き、ターンの終わりを知らせる。
// /compact 完了の Stop なら常駐と matomezu run にコンパクト完了を知らせ、matomezu run には手が空いた事も知らせる
// （ほかに Stop は来ない。参加文の渡し直しは次の PreInvocation で行う）。
// 利用者が中断したのでないターンの終わりに、AI がする事が残っていれば、1 度だけ続けさせ、続けさせないときにリフレッシュリクエストを実行（または watch へ合図）する
func (h Hooks) Stop(in Input) []byte {
	hook := h.input(in)
	if !in.Subagent() && CompactedTurnEnd(in) {
		if _, ok := NewCheckpoint(in.ArtifactDirectoryPath, in.TranscriptPath); ok {
			h.SendContextUse(hook, readContextUse)
			h.Compacted(hook.SessionID, 0)
			h.Run.Notify(RunEventCompacted, hook.SessionID, "")
			h.Run.Notify(RunEventIdle, hook.SessionID, "")
			return Empty
		}
	}
	if !in.Subagent() {
		h.WorkTitle(hook)
	}
	h.SendContextUse(hook, readContextUse)
	keepable := !in.Subagent() && !h.Run.Pending() && in.KeepableTurnEnd()
	if keepable {
		if text := h.HandoffDue(hook); text != "" {
			return KeepTurnGoing(text)
		}
	}
	if RunEvent(in) == RunEventIdle {
		h.Run.Notify(RunEventIdle, hook.SessionID, "")
	}
	if keepable {
		if modes := h.Run.RefreshModes(); len(modes) > 0 {
			if due := h.RefreshDue(hook.SessionID); slices.Contains(modes, due.Mode) {
				h.Run.Refresh(hook.SessionID, due)
			}
		} else {
			h.RefreshReady(hook.SessionID)
		}
	}
	return Empty
}

// readContextUse は、Antigravity の会話のコンテキストの量と棒の上限を読む
func readContextUse(hook agenthook.Input) aiwire.ContextUse {
	return ReadContextUse(hook.TranscriptPath, os.Getenv)
}

// PartFailed は、フックの入力 in に、部品の行を読めなかった答えを返す: 原因の部品と直し方 text を、文を足せるフック（会話の始まりとターンの頭の呼び出し）でだけ会話に足す
func PartFailed(in Input, text string) []byte {
	if in.HookEventName == SessionStartName || in.TurnStart() {
		return Inject(text)
	}
	return Empty
}
