package program

import (
 "testing"

 "github.com/umaxyon/matomezu/clients/agenthook"
 "github.com/umaxyon/matomezu/internal/aiwire"
)

func TestPanelHook(t *testing.T) {
 for _,tc:=range []struct{name string; panel,touches bool}{
 {"mcp__matomezu__show_matomezu",true,false},
 {"mcp__cua_repl__js",false,true},
 {"Bash",false,false},
 }{
 in:=agenthook.Input{HookEventName:"PreToolUse",SessionID:"a",ToolUseID:"b",ToolName:tc.name}
 start,ok:=PaneNote(in)
 if !ok||start.Step!=aiwire.PaneToolStart||start.Panel!=tc.panel||start.Touches!=tc.touches{t.Fatal(start)}
 in.HookEventName="PostToolUse"
 end,ok:=PaneNote(in)
 if !ok||end.Step!=aiwire.PaneToolEnd||end.Session!="a"||end.Call!="b"{t.Fatal(end)}
 }
}
