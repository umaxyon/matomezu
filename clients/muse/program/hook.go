package program

import (
	"encoding/json"
	"io"
	"strings"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

type input struct {
	agenthook.Input
	Step             int
	Attempt          int
	NotificationType string `json:"notification_type"`
	Messages         []struct {
		Role    string
		Content []struct{ Text string }
	}
}

// 外部からの知らせには UserPromptSubmit が来ない。通常の話しかけや裏で動く
// リマインダーも PreLLMCall を通るので、会話間の送信で始まったときだけ拾う。
func (in input) external() bool {
	if in.Step != 0 || in.Attempt != 1 || len(in.Messages) == 0 {
		return false
	}
	last := in.Messages[len(in.Messages)-1]
	return last.Role == "developer" && len(last.Content) > 0 && strings.HasPrefix(last.Content[0].Text, `<runtime-context source="session_message"`)
}

// reminderTool は、Muse がターンのあとの見直しの答えを自分で書き留めるツール
const reminderTool = "submit_reminder_decision"

// reminder は、会話のターンでなく、ターンと並んで裏で動く見直しのフックか。Stop のあとにも来る
func (in input) reminder() bool { return in.ToolName == reminderTool }

// Hooks は、Muse のフックが使う常駐と matomezu run への口
type Hooks struct {
	agenthook.Ports
	Run agenthook.RunPorts
	// InRun は、matomezu run の中で動いているか
	InRun bool
}

// Hook は端末の会話だけを扱う。/side ではフックの session_id だけが替わり、
// 環境変数と MCP は元の会話のままなので、参加や知らせを移さない。
func (h Hooks) Hook(session string, r io.Reader, out io.Writer, mismatch *aiwire.PartMismatch) {
	var in input
	if json.NewDecoder(io.LimitReader(r, 64<<20)).Decode(&in) != nil || session == "" || in.SessionID != session || in.AgentID != "" || in.reminder() {
		return
	}
	in.Host = h.Host()
	switch in.HookEventName {
	case "Stop":
		h.stop(out, in)
		return
	case "PreLLMCall":
		if !in.external() {
			return
		}
		in.Woken = true
	case "UserPromptSubmit":
	default:
		if h.InRun {
			h.inRun(out, in)
		}
		return
	}
	talk := agenthook.Talk{PartMismatch: mismatch}
	if h.InRun {
		talk.RefreshModes = h.Run.RefreshModes()
		h.notify(in)
	}
	answer := h.Talked(in.Input, h.Annotations(in.SessionID), talk)
	if answer.ForAI != "" {
		_, _ = out.Write(agenthook.ContextOutput(in.HookEventName, answer.ForAI))
	}
}

func (h Hooks) notify(in input) { h.Run.Notify(runEvent(in), in.SessionID, in.TurnID) }

// stop は、ターンの終わりを常駐に知らせ、AI がする事が残っていれば続けさせる。
// matomezu run の中では、続けさせないときだけ入力待ちを知らせ、受けたリフレッシュリクエストを頼む
func (h Hooks) stop(out io.Writer, in input) {
	h.SendContextUse(in.Input, nil)
	pending := h.InRun && h.Run.Pending()
	if !pending {
		if due := h.HandoffDue(in.Input); due != "" {
			agenthook.KeepTurnGoing(out, due)
			return
		}
	}
	if !h.InRun {
		return
	}
	h.notify(in)
	if !pending && len(h.Run.RefreshModes()) > 0 {
		h.Run.Refresh(in.SessionID, h.RefreshDue(in.SessionID))
	}
}

// inRun は、matomezu run の中でだけ使うフック: 出来事を matomezu run に知らせ、許可待ちと会話のコンパクトを常駐にも知らせる
func (h Hooks) inRun(out io.Writer, in input) {
	h.notify(in)
	switch in.HookEventName {
	case "PermissionRequest", "PostToolUse":
		h.SendContextUse(in.Input, nil)
	case "PostCompact":
		h.Compacted(in.SessionID, 0)
	case "SessionStart":
		h.AnswerCompacted(out, in.Input, 0)
	}
}
