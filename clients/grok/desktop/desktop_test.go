package desktop

import (
	"encoding/json"
	"testing"
)

func TestMatomezuCallNeedsTheArgument(t *testing.T) {
	for data, want := range map[string]bool{
		`{"tool_name":"MCP:view","tool_input":{"matomezu_call":{}}}`:  true,
		`{"tool_name":"MCP:view","tool_input":{}}`:                    false,
		`{"tool_name":"MCP:other","tool_input":{"matomezu_call":{}}}`: false,
		`{"tool_name":"view","tool_input":{"matomezu_call":{}}}`:      false,
		`{"tool_name":"MCP:view","tool_input":"x"}`:                   false,
		`x`: false,
	} {
		if got := ReadInput([]byte(data)).MatomezuCall([]string{"view"}); got != want {
			t.Errorf("%s: %v", data, got)
		}
	}
}

func TestAddCall(t *testing.T) {
	in := ReadInput([]byte(`{"conversation_id":"C","tool_name":"MCP:perform","tool_input":{"action":"a","matomezu_call":{"sessionId":"other"}}}`))
	for parent, want := range map[string]map[string]string{"": {"sessionId": "C"}, "P": {"sessionId": "P", "own": "C"}} {
		var got struct {
			Permission *string `json:"permission"`
			Input      struct {
				Action string            `json:"action"`
				Call   map[string]string `json:"matomezu_call"`
			} `json:"updated_input"`
		}
		if err := json.Unmarshal(AddCall(in, parent, CallMarks{Dir: t.TempDir()}), &got); err != nil {
			t.Fatal(err)
		}
		if got.Permission != nil || got.Input.Action != "a" || len(got.Input.Call) != len(want)+1 || got.Input.Call["mark"] == "" || got.Input.Call["sessionId"] != want["sessionId"] || got.Input.Call["own"] != want["own"] {
			t.Errorf("parent %q: %+v", parent, got)
		}
	}
}

func TestReadInputRestoresQuotesDoubledOnWindows(t *testing.T) {
	for _, c := range []struct{ name, system, sent, want string }{
		{"doubled", "windows", `the workroom''s notes, '''' and 日本語`, `the workroom's notes, '' and 日本語`},
		{"not doubled", "windows", `the workroom's notes and ''`, `the workroom's notes and ''`},
		{"another system", "darwin", `only ''`, `only ''`},
		{"not doubled, but cannot be told apart", "windows", `only ''`, `only '`},
	} {
		in := readInput(c.system, []byte(`{"conversation_id":"C","prompt":"`+c.sent+`","tool_input":{"text":"`+c.sent+`"}}`))
		var got struct {
			Input struct {
				Text string `json:"text"`
			} `json:"updated_input"`
		}
		if err := json.Unmarshal(AddCall(in, "", CallMarks{}), &got); err != nil {
			t.Fatal(err)
		}
		if in.Prompt != c.want || got.Input.Text != c.want {
			t.Errorf("%s: prompt %q, written back %q, want %q", c.name, in.Prompt, got.Input.Text, c.want)
		}
	}
}

func TestParentOfTool(t *testing.T) {
	known := func(id string) bool { return id == "P" }
	for generation, want := range map[string]string{"": "", "C": "", "turn": "", "P": "P"} {
		if got := (Input{ConversationID: "C", GenerationID: generation}).ParentOfTool(known); got != want {
			t.Errorf("%q: %q", generation, got)
		}
	}
}

func TestClaudePart(t *testing.T) {
	for client, refused := range map[string]bool{"Cursor": true, "cursor-vscode": true, "claude-code": false, "": false} {
		if (ClaudePart(client) != "") != refused {
			t.Errorf("%q", client)
		}
	}
}
