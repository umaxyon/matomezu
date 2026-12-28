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
			claudeprogram.DenyTool(out, claudeprogram.PaneNoAnswer)
		}
		return nil
	}
	claudeprogram.StartPaneTool(out, hook, paneServer(s, here))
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

// paneServer は、立っている常駐 s（here は、このマシンで立っていると確かめられたか）に、内蔵ブラウザの知らせを送る口
func paneServer(s *home.Server, here bool) claudeprogram.PaneServer {
	return claudeprogram.PaneServer{
		Screen: s.URL,
		Here:   here,
		Send: func(body []byte) ([]byte, error) {
			out, _, _, err := send(s, http.MethodPost, aiwire.PanePath, body, nil)
			return out, err
		},
		Unguarded: func(err error) bool { return paneUnguarded(err, here) },
		Refused:   paneRefused,
	}
}

// paneRefused は、知らせを送れなかった訳 err が、常駐が答えて断った事か
func paneRefused(err error) bool {
	var refused *mcp.HostError
	return errors.As(err, &refused)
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
	call, ok := claudeprogram.PaneNote(hook)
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
	paneServer(s, here).TellPaneNote(call, claudeprogram.PaneNoteWait)
}
