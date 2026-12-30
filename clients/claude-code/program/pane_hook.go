package program

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"time"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// PaneServer は、内蔵ブラウザの知らせを受ける、立っている常駐（入口が組み立てる）
type PaneServer struct {
	Screen    string               // 画面の URL
	Here      bool                 // このマシンで立っていると確かめられたか
	Send      agenthook.API        // 知らせを送る口
	Unguarded func(err error) bool // 送れなかった訳 err が、内蔵ブラウザを守る常駐が無い事か（つながらない・口を知らない古い常駐）
	Refused   func(err error) bool // 送れなかった訳 err が、常駐が答えて断った事か
}

const (
	// paneNoteTries は、終わりの知らせを送ってみる回数の上限
	paneNoteTries = 3
	// paneNoteWait は、終わりの知らせを送り直すまでの間
	paneNoteWait = time.Second
	// paneNoteLimit は、終わりの知らせを送り直してよい長さ（答えを待つだけで過ぎたら、もう送り直さない。ターンの終わりのほかの仕事を待たせない）
	paneNoteLimit = 10 * time.Second
)

// paneNoAnswer は、立っている常駐が答えないので、ツールを使わせない訳
const paneNoAnswer = "matomezu did not answer, so it cannot tell your clicks in this browser from the user's: try again in a moment"

// Pane は、内蔵ブラウザのツールを使う前と後のフック。before は、使う前のフックの行か
func (h Hooks) Pane(out io.Writer, hook agenthook.Input, before bool) error {
	if hook.HookEventName == "PreToolUse" {
		return h.beforePaneTool(out, hook)
	}
	if before {
		return errors.New("the hook's input could not be read")
	}
	h.tellPane(hook)
	return nil
}

// beforePaneTool は、内蔵ブラウザのツールを使う前のフック hook の仕事。このマシンで立っているはずの常駐を引けなければ、使わせない
func (h Hooks) beforePaneTool(out io.Writer, hook agenthook.Input) error {
	hook.Host = h.Host()
	s, here, err := h.PaneServer()
	if err != nil {
		return err
	}
	if s == nil {
		if here && PaneTool(hook.ToolName) {
			DenyTool(out, paneNoAnswer)
		}
		return nil
	}
	startPaneTool(out, hook, *s)
	return nil
}

// tellPane は、内蔵ブラウザのツールが終わった事と、ターンが終わったか利用者が止めた事を、常駐に知らせる（ほかのフックなら何もしない）
func (h Hooks) tellPane(hook agenthook.Input) {
	call, ok := paneNote(hook)
	if !ok {
		return
	}
	if s, _, err := h.PaneServer(); err == nil && s != nil {
		s.tellPaneNote(call, paneNoteWait)
	}
}

// startPaneTool は、内蔵ブラウザのツールを使う前に常駐 s に知らせ、開く matomezu の番地に印を足す。
// 守る常駐が無い（s.Unguarded）なら、そのまま使わせる（守る画面が無い）。立っているのに知らせが受け取られなければ、使わせない
// （使わせると、AI が押した物を、常駐が利用者の物と見る）
func startPaneTool(out io.Writer, hook agenthook.Input, s PaneServer) {
	if !PaneTool(hook.ToolName) {
		return
	}
	if hook.SessionID == "" || hook.ToolUseID == "" {
		DenyTool(out, "matomezu cannot tell which conversation uses this browser, so it cannot tell your clicks from the user's")
		return
	}
	use := ReadPaneUse(hook.ToolName, hook.ToolInput, s.Screen)
	b, _ := json.Marshal(aiwire.PaneCall{Step: aiwire.PaneToolStart, Session: hook.SessionID, Host: hook.Host, HostSpace: agenthook.HostSpace(hook.Host), Call: hook.ToolUseID, Touches: use.Touches, Types: use.Types, Opens: use.Opens, Seconds: use.Seconds})
	answer, err := s.Send(b)
	var marks aiwire.PaneMarks
	if err == nil {
		err = json.Unmarshal(answer, &marks)
	}
	if err == nil && marks.Wait > 0 {
		DenyTool(out, fmt.Sprintf("a browser tool that was stopped may still be running, so matomezu cannot be opened here yet. This is only a wait: open it again after %d seconds", marks.Wait))
		return
	}
	if err == nil && len(marks.Marks) != use.Opens {
		err = errors.New("the marks do not match the addresses")
	}
	switch {
	case err != nil && !s.Unguarded(err):
		DenyTool(out, paneNoAnswer)
	case err == nil && use.Opens > 0:
		ChangeInput(out, use.Marked(marks.Marks))
	}
}

// tellPaneNote は、終わりの知らせ call を常駐 s に送る。このマシンで立っている常駐が答えなければ、wait ずつ空けて送り直す
// （届かないと、常駐はツールが動いたままと見て、利用者の押した物を断り続ける。止めた知らせなら、鍵が有効なまま残る。同じ知らせが 2 度届いてもよい）
func (s PaneServer) tellPaneNote(call aiwire.PaneCall, wait time.Duration) {
	b, _ := json.Marshal(call)
	began := time.Now()
	for try := 1; ; try++ {
		_, err := s.Send(b)
		if err == nil || s.Refused(err) || !s.Here || try == paneNoteTries || time.Since(began) > paneNoteLimit {
			return
		}
		time.Sleep(wait)
	}
}

// paneNote は、フック hook について常駐に知らせる事（無ければ false）
func paneNote(hook agenthook.Input) (aiwire.PaneCall, bool) {
	call := aiwire.PaneCall{Session: hook.SessionID, Call: hook.ToolUseID}
	switch hook.HookEventName {
	case "PostToolUse", "PostToolUseFailure", PermissionDeniedName:
		call.Step = aiwire.PaneToolEnd
		return call, call.Session != "" && call.Call != "" && PaneTool(hook.ToolName)
	case "Stop":
		call.Step, call.Call = aiwire.PaneTurnEnd, ""
	case InterruptName:
		call.Step, call.Call = aiwire.PaneInterrupt, ""
	default:
		return call, false
	}
	return call, call.Session != ""
}
