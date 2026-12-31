package program

import (
 "encoding/json"
 "bytes"
 "errors"
 "testing"

 "github.com/umaxyon/matomezu/clients/agenthook"
 "github.com/umaxyon/matomezu/internal/aiwire"
)

func TestPanelHook(t *testing.T) {
 for _,tc:=range []struct{name string; panel,touches bool}{
 {"mcp__matomezu__show_matomezu",true,false},
 {"mcp__cua_repl__js",false,true},
 {"Bash",false,false},
 {"request_permissions",false,false},
 {"mcp__other__show_matomezu",false,true},
 {"mcp__browser__unknown",false,true},
 }{
 in:=agenthook.Input{HookEventName:"PreToolUse",SessionID:"a",ToolUseID:"b",ToolName:tc.name}
 start,ok:=PaneNote(in)
 if !ok||start.Step!=aiwire.PaneToolStart||start.Panel!=tc.panel||start.Touches!=tc.touches{t.Fatal(start)}
 in.HookEventName="PostToolUse"
 end,ok:=PaneNote(in)
 if !ok||end.Step!=aiwire.PaneToolEnd||end.Session!="a"||end.Call!="b"{t.Fatal(end)}
 }
}

func TestPanelUnreachable(t *testing.T) {
	var out bytes.Buffer
	hook := agenthook.Input{HookEventName: "PreToolUse", ToolName: "mcp__browser__unknown"}
	err := ProtectPanel(&out, hook, func([]byte) error { return errors.New("offline") })
	if err != nil || !bytes.Contains(out.Bytes(), []byte(`"permissionDecision":"deny"`)) {
		t.Fatal(out.String(), err)
	}
	if !PanelFromModel(map[string]json.RawMessage{"x-codex-turn-metadata": json.RawMessage("{}")}) || PanelFromModel(nil) {
		t.Fatal("turn metadata not recognized")
	}
}
