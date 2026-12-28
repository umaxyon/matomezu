package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"time"

	"github.com/umaxyon/matomezu/clients/agenthook"
	claudeprogram "github.com/umaxyon/matomezu/clients/claude-code/program"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/mcp"
)

type claudePaneCmd struct {
	Before bool `help:"The line of PreToolUse: refuse the tool when the hook's input cannot be read."`
}

// Run は、AI が内蔵ブラウザのツールを使う前と後を常駐に知らせる
func (c claudePaneCmd) Run() error {
	return guardPaneTool(os.Stdout, c.Before, func(out io.Writer) error {
		claudeDev()
		return claudePaneHook(out, stdinHook(), c.Before)
	})
}

// claudePaneHook は、フック hook の仕事。before は、使う前のフックの行か
func claudePaneHook(out io.Writer, hook agenthook.Input, before bool) error {
	if hook.HookEventName == "PreToolUse" {
		return claudePaneBefore(out, hook)
	}
	if before {
		return errors.New("the hook's input could not be read")
	}
	claudePaneNote(hook)
	return nil
}

// guardPaneTool は、内蔵ブラウザのフックの仕事 work をする。使う前のフックの行（before）で失敗したら、使わせない答えを out に書く。ほかの行なら、失敗をそのまま返す。
// 使う前のフックの行（hooks.json）は、matomezu が見つからないときだけ成功で終わり、動かせない・途中で落ちたときは失敗で終わって onFailure が止める。ここで捕まえられる失敗は、訳を AI に伝えるために、この答えで止める
func guardPaneTool(out io.Writer, before bool, work func(out io.Writer) error) error {
	var answer bytes.Buffer
	if err := caught(func() error { return work(&answer) }); err != nil {
		if !before {
			return err
		}
		answer.Reset()
		claudeprogram.DenyTool(&answer, fmt.Sprintf("matomezu failed, so it cannot tell your clicks in this browser from the user's: %v", err))
	}
	_, err := out.Write(answer.Bytes())
	return err
}

// caught は run をして、落ちたら（panic）それも失敗として返す
func caught(run func() error) (err error) {
	defer func() {
		if failed := recover(); failed != nil {
			err = fmt.Errorf("%v", failed)
		}
	}()
	return run()
}

// claudePaneBefore は、内蔵ブラウザのツールを使う前のフック hook の仕事
func claudePaneBefore(out io.Writer, hook agenthook.Input) error {
	hook.Host = hookHost(claudeprogram.HooksSendHost)
	h, err := openHome()
	if err != nil {
		return err
	}
	s, here, err := standingServer(h)
	if err != nil {
		return err
	}
	if s == nil {
		if here && claudeprogram.PaneTool(hook.ToolName) {
			claudeprogram.DenyTool(out, paneNoAnswer)
		}
		return nil
	}
	claudePaneStart(out, hook, s.URL, here, paneAPI(s))
	return nil
}

// paneForgetWait は、鍵を無効にする頼みの答えを待つ上限（答えない常駐のために、更新や削除を長く止めない）
const paneForgetWait = 3 * time.Second

// forgetPaneKeys は、内蔵ブラウザのタブの鍵を全部無効にするよう、立っている常駐（相手の OS の物も）に頼む。
// matomezu のコマンドが消える前に呼ぶ（消えている間は、AI がツールを使う前の知らせが来ず、AI が押した物を利用者の物と見るため）。頼めなくても続ける
func forgetPaneKeys() {
	h, err := openHome()
	if err != nil {
		return
	}
	if s, _, err := standingServer(h); err == nil && s != nil {
		b, _ := json.Marshal(aiwire.PaneCall{Step: aiwire.PaneForget})
		if res, err := request(s, http.MethodPost, aiwire.PanePath, b, paneForgetWait, nil); err == nil {
			res.Body.Close()
		}
	}
}

// paneAPI は、常駐 s に内蔵ブラウザの知らせを送る口
func paneAPI(s *home.Server) agenthook.API {
	return func(body []byte) ([]byte, error) {
		out, _, _, err := send(s, http.MethodPost, aiwire.PanePath, body, nil)
		return out, err
	}
}

// paneNoAnswer は、立っている常駐が答えないので、ツールを使わせない訳
const paneNoAnswer = "matomezu did not answer, so it cannot tell your clicks in this browser from the user's: try again in a moment"

// claudePaneStart は、内蔵ブラウザのツールを使う前に常駐 api に知らせ、開く matomezu の番地（画面の URL は screen）に印を足す。
// here は、常駐がこのマシンで立っていると確かめられたか。確かめられていない常駐につながらないか、この口を知らない古い物なら、そのまま使わせる（守る画面が無い）。立っているのに知らせが受け取られなければ、使わせない
// （使わせると、AI が押した物を、常駐が利用者の物と見る）
func claudePaneStart(out io.Writer, hook agenthook.Input, screen string, here bool, api agenthook.API) {
	if !claudeprogram.PaneTool(hook.ToolName) {
		return
	}
	if hook.SessionID == "" || hook.ToolUseID == "" {
		claudeprogram.DenyTool(out, "matomezu cannot tell which conversation uses this browser, so it cannot tell your clicks from the user's")
		return
	}
	use := claudeprogram.ReadPaneUse(hook.ToolName, hook.ToolInput, screen)
	b, _ := json.Marshal(aiwire.PaneCall{Step: aiwire.PaneToolStart, Session: hook.SessionID, Host: hook.Host, Call: hook.ToolUseID, Touches: use.Touches, Types: use.Types, Opens: use.Opens, Seconds: use.Seconds})
	answer, err := api(b)
	var marks aiwire.PaneMarks
	if err == nil {
		err = json.Unmarshal(answer, &marks)
	}
	if err == nil && marks.Wait > 0 {
		claudeprogram.DenyTool(out, fmt.Sprintf("a browser tool that was stopped may still be running, so matomezu cannot be opened here yet. This is only a wait: open it again after %d seconds", marks.Wait))
		return
	}
	if err == nil && len(marks.Marks) != use.Opens {
		err = errors.New("the marks do not match the addresses")
	}
	switch {
	case err != nil && !paneUnguarded(err, here):
		claudeprogram.DenyTool(out, paneNoAnswer)
	case err == nil && use.Opens > 0:
		claudeprogram.ChangeInput(out, use.Marked(marks.Marks))
	}
}

// paneUnguarded は、知らせを送れなかった訳 err が、内蔵ブラウザを守る常駐が無い事か（つながらない・口を知らない古い常駐）。
// このマシンで立っていると確かめられた（here）なら、つながらないのは、答えられないだけと見る
func paneUnguarded(err error, here bool) bool {
	var op *net.OpError
	var host *mcp.HostError
	return !here && errors.As(err, &op) && op.Op == "dial" || errors.As(err, &host) && host.Code == http.StatusNotFound
}

// claudePaneNote は、内蔵ブラウザのツールが終わった事と、ターンが終わったか利用者が止めた事を、常駐に知らせる（ほかのフックなら何もしない）
func claudePaneNote(hook agenthook.Input) {
	call, ok := paneNote(hook)
	if !ok {
		return
	}
	h, err := openHome()
	if err != nil {
		return
	}
	s, here, err := standingServer(h)
	if err != nil || s == nil {
		return
	}
	tellPaneNote(call, here, paneNoteWait, paneAPI(s))
}

const (
	// paneNoteTries は、終わりの知らせを送ってみる回数の上限
	paneNoteTries = 3
	// paneNoteWait は、終わりの知らせを送り直すまでの間
	paneNoteWait = time.Second
	// paneNoteLimit は、終わりの知らせを送り直してよい長さ（答えを待つだけで過ぎたら、もう送り直さない。ターンの終わりのほかの仕事を待たせない）
	paneNoteLimit = 10 * time.Second
)

// tellPaneNote は、終わりの知らせ call を常駐 api に送る。このマシンで立っている（here）常駐が答えなければ、wait ずつ空けて送り直す
// （届かないと、常駐はツールが動いたままと見て、利用者の押した物を断り続ける。止めた知らせなら、鍵が有効なまま残る。同じ知らせが 2 度届いてもよい）
func tellPaneNote(call aiwire.PaneCall, here bool, wait time.Duration, api agenthook.API) {
	b, _ := json.Marshal(call)
	began := time.Now()
	for try := 1; ; try++ {
		_, err := api(b)
		var refused *mcp.HostError
		if err == nil || errors.As(err, &refused) || !here || try == paneNoteTries || time.Since(began) > paneNoteLimit {
			return
		}
		time.Sleep(wait)
	}
}

// paneNote は、フック hook について常駐に知らせる事（無ければ false）
func paneNote(hook agenthook.Input) (aiwire.PaneCall, bool) {
	call := aiwire.PaneCall{Session: hook.SessionID, Call: hook.ToolUseID}
	switch hook.HookEventName {
	case "PostToolUse", "PostToolUseFailure", claudeprogram.PermissionDeniedName:
		call.Step = aiwire.PaneToolEnd
		return call, call.Session != "" && call.Call != "" && claudeprogram.PaneTool(hook.ToolName)
	case "Stop":
		call.Step, call.Call = aiwire.PaneTurnEnd, ""
	case claudeprogram.InterruptName:
		call.Step, call.Call = aiwire.PaneInterrupt, ""
	default:
		return call, false
	}
	return call, call.Session != ""
}
