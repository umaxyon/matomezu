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
	Step     int
	Attempt  int
	Messages []struct {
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

// Hook は端末の会話だけを扱う。/side ではフックの session_id だけが替わり、
// 環境変数と MCP は元の会話のままなので、参加や知らせを移さない。
func Hook(p agenthook.Ports, session string, r io.Reader, out io.Writer, mismatch *aiwire.PartMismatch) {
	var in input
	if json.NewDecoder(io.LimitReader(r, 64<<20)).Decode(&in) != nil || session == "" || in.SessionID != session || in.AgentID != "" {
		return
	}
	in.Host = p.Host()
	switch in.HookEventName {
	case "Stop":
		p.SendContextUse(in.Input, nil)
		if due := p.HandoffDue(in.Input); due != "" {
			agenthook.KeepTurnGoing(out, due)
		}
		return
	case "PreLLMCall":
		if !in.external() {
			return
		}
		in.Woken = true
	case "UserPromptSubmit":
	default:
		return
	}
	answer := p.Talked(in.Input, p.Annotations(in.SessionID), agenthook.Talk{PartMismatch: mismatch})
	if answer.ForAI != "" {
		_, _ = out.Write(agenthook.ContextOutput(in.HookEventName, answer.ForAI))
	}
}
