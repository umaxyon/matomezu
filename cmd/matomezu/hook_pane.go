package main

import (
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"

	claudeprogram "github.com/umaxyon/matomezu/clients/claude-code/program"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/mcp"
)

type claudePaneCmd struct{}

// Run は、AI が内蔵ブラウザのツールを使う前と後を常駐に知らせる
func (claudePaneCmd) Run() error {
	claudeDev()
	hook := stdinHook()
	if hook.HookEventName != "PreToolUse" {
		claudePaneNote(hook)
		return nil
	}
	hook.Host = hookHost(claudeprogram.HooksSendHost)
	screen := ""
	if h, err := openHome(); err == nil {
		if s, err := running(h); err == nil && s != nil {
			screen = s.URL
		}
	}
	claudePaneStart(os.Stdout, hook, screen, runningAPI(aiwire.PanePath))
	return nil
}

// claudePaneStart は、内蔵ブラウザのツールを使う前に常駐 api に知らせ、開く matomezu の番地（画面の URL は screen）に印を足す。
// 常駐が立っていないか、この口を知らない古い物なら、そのまま使わせる（守る画面が無い）。立っているのに知らせが受け取られなければ、使わせない
// （使わせると、AI が押した物を、常駐が利用者の物と見る）
func claudePaneStart(out io.Writer, hook hookInput, screen string, api hookAPI) {
	if api == nil || !claudeprogram.PaneTool(hook.ToolName) || hook.SessionID == "" || hook.ToolUseID == "" {
		return
	}
	use := claudeprogram.ReadPaneUse(hook.ToolName, hook.ToolInput, screen)
	b, _ := json.Marshal(aiwire.PaneCall{Step: aiwire.PaneToolStart, Session: hook.SessionID, Host: hook.Host, Call: hook.ToolUseID, Touches: use.Touches, Opens: use.Opens})
	answer, err := api(b)
	var marks aiwire.PaneMarks
	if err == nil {
		err = json.Unmarshal(answer, &marks)
	}
	if err == nil && len(marks.Marks) != use.Opens {
		err = errors.New("the marks do not match the addresses")
	}
	switch {
	case err != nil && !paneUnguarded(err):
		claudeprogram.DenyTool(out, "matomezu did not answer, so it cannot tell your clicks in this browser from the user's: try again in a moment")
	case err == nil && use.Opens > 0:
		claudeprogram.ChangeInput(out, use.Marked(marks.Marks))
	}
}

// paneUnguarded は、知らせを送れなかった訳 err が、内蔵ブラウザを守る常駐が無い事か（つながらない・口を知らない古い常駐）
func paneUnguarded(err error) bool {
	var op *net.OpError
	var host *mcp.HostError
	return errors.As(err, &op) && op.Op == "dial" || errors.As(err, &host) && host.Code == http.StatusNotFound
}

// claudePaneNote は、内蔵ブラウザのツールが終わった事と、ターンが終わったか利用者が止めた事を、常駐に知らせる（ほかのフックなら何もしない）
func claudePaneNote(hook hookInput) {
	if call, ok := paneNote(hook); ok {
		if api := runningAPI(aiwire.PanePath); api != nil {
			b, _ := json.Marshal(call)
			_, _ = api(b)
		}
	}
}

// paneNote は、フック hook について常駐に知らせる事（無ければ false）
func paneNote(hook hookInput) (aiwire.PaneCall, bool) {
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
