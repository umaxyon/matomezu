package program

import (
 "strings"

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
  call.Touches=strings.Contains(in.ToolName,"cua_repl")||strings.Contains(in.ToolName,"computer_use")||in.ToolName==""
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
