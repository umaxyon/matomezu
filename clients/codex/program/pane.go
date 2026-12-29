package program

import (
 "strings"
 "io"
 "encoding/json"

 "github.com/umaxyon/matomezu/clients/agenthook"
 "github.com/umaxyon/matomezu/internal/aiwire"
)

// PaneNote は会話の横に出した画面を守る知らせ。画面を扱えるツールは、引数にかかわらず鍵を無効にする。
func PaneNote(in agenthook.Input) (aiwire.PaneCall,bool) {
 call:=aiwire.PaneCall{Session:in.SessionID,Call:in.ToolUseID}
 switch in.HookEventName {
 case "PreToolUse":
  call.Step=aiwire.PaneToolStart
  call.Panel=strings.HasSuffix(in.ToolName,"__show_matomezu")||in.ToolName=="show_matomezu"
  call.Touches = !call.Panel && !outsidePanel(in.ToolName)
  call.Seconds=60
 case "PostToolUse":
  call.Step=aiwire.PaneToolEnd
 case "Stop":
  call.Step=aiwire.PaneTurnEnd
 case "Interrupt":
  call.Step=aiwire.PaneInterrupt
 default:
  return call,false
 }
 return call,true
}

// outsidePanel は横の文書に触れないと分かっているツールだけを挙げる。
func outsidePanel(name string) bool {
	switch name {
	case "Bash", "apply_patch", "exec_command", "write_stdin", "update_plan", "view_image", "web_search":
		return true
	}
	return strings.HasPrefix(name,"mcp__matomezu__") || strings.HasPrefix(name,"mcp__matomezu-app__")
}

// ProtectPanel は動いている常駐に知らせられないとき、画面を扱える操作を止める。
func ProtectPanel(out io.Writer, in agenthook.Input, send func([]byte) error) error {
	call, ok := PaneNote(in)
	if !ok {
		return nil
	}
	body, _ := json.Marshal(call)
	if err := send(body); err != nil && call.Touches {
		return json.NewEncoder(out).Encode(map[string]any{"hookSpecificOutput":map[string]string{
			"hookEventName":"PreToolUse",
			"permissionDecision":"deny",
			"permissionDecisionReason":"Could not protect the matomezu panel. Check the connection to matomezu.",
		}})
	}
	return nil
}

// PanelResourceMeta は会話の横を優先し、閉じたら会話内に戻せるようにする。
func PanelResourceMeta() map[string]any {
	return map[string]any{"openai/ui":map[string]any{"preferredDisplayMode":"fullscreen","availableDisplayModes":[]string{"fullscreen","inline"}}}
}

// PanelFromModel は AI のターンの呼び出しを断るために使う。情報が無いだけでは画面だと認めない。
func PanelFromModel(meta map[string]json.RawMessage) bool {
	return meta["x-codex-turn-metadata"] != nil
}

// PanelUnguarded は表示ツールを使う前の知らせが届かなかったときの案内。
const PanelUnguarded = "Cannot open matomezu. Check that the matomezu PreToolUse hook is enabled and trusted in Codex."
