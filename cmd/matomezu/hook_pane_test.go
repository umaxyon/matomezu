package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"net"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/mcp"
)

const paneScreen = "http://127.0.0.1:5300/"

// paneStart は、ツール tool を入力 input で使う前のフックの答えと、常駐に知らせた事（err を返す常駐なら、それで断られたとする）
func paneStart(t *testing.T, tool, input string, err error) (string, aiwire.PaneCall) {
	t.Helper()
	var told aiwire.PaneCall
	var out bytes.Buffer
	claudePaneStart(&out, hookInput{SessionID: "s", ToolUseID: "c", Host: "9", HookEventName: "PreToolUse", ToolName: "mcp__Claude_Browser__" + tool, ToolInput: json.RawMessage(input)}, paneScreen, func(b []byte) ([]byte, error) {
		if e := json.Unmarshal(b, &told); e != nil {
			t.Fatal(e)
		}
		marks := make([]string, told.Opens)
		for i := range marks {
			marks[i] = string(rune('a' + i))
		}
		answer, _ := json.Marshal(aiwire.PaneMarks{Marks: marks})
		return answer, err
	})
	return out.String(), told
}

func TestThePaneHookMarksTheAddressesOfMatomezu(t *testing.T) {
	for _, c := range []struct {
		tool, input string
		touches     bool
		want        string // 替えた入力（替えなければ空）
	}{
		{"navigate", `{"url":"http://127.0.0.1:5300/","tabId":"t"}`, false, `{"tabId":"t","url":"http://127.0.0.1:5300/pane?mark=a"}`},
		{"preview_start", `{"url":"localhost:5300"}`, false, `{"url":"http://localhost:5300/pane?mark=a"}`},
		{"navigate", `{"url":"http://127.0.0.1:5300/pane?mark=old"}`, false, `{"url":"http://127.0.0.1:5300/pane?mark=a"}`},
		{"navigate", `{"url":"http://127.0.0.1:5301/"}`, false, ""},
		{"navigate", `{"url":"https://example.com:5300/"}`, false, ""},
		{"navigate", `{"url":"http://127.0.0.1:5300/api/data"}`, false, ""},
		{"navigate", `{"url":"back"}`, false, ""},
		{"computer", `{"action":"left_click"}`, false, ""},
		{"javascript_tool", `{"text":"1"}`, true, ""},
		{"read_network_requests", `{}`, true, ""},
		{"a_tool_of_tomorrow", `{}`, true, ""},
		{"browser_batch", `{"actions":[{"name":"computer","input":{"action":"wait"}},{"name":"navigate","input":{"url":"http://127.0.0.1:5300/"}}]}`, false,
			`{"actions":[{"name":"computer","input":{"action":"wait"}},{"input":{"url":"http://127.0.0.1:5300/pane?mark=a"},"name":"navigate"}]}`},
		{"browser_batch", `{"actions":[{"name":"mcp__Claude_Browser__javascript_tool","input":{}}]}`, true, ""},
		{"browser_batch", `{"actions":"x"}`, true, ""},
	} {
		out, told := paneStart(t, c.tool, c.input, nil)
		want := ""
		if c.want != "" {
			want = `{"hookSpecificOutput":{"hookEventName":"PreToolUse","updatedInput":` + c.want + `}}`
		}
		if strings.TrimSpace(out) != want {
			t.Errorf("%s %s answers %s; want %s", c.tool, c.input, out, want)
		}
		if told.Step != aiwire.PaneToolStart || told.Session != "s" || told.Call != "c" || told.Host != "9" || told.Touches != c.touches {
			t.Errorf("%s %s tells %+v", c.tool, c.input, told)
		}
	}
}

// 常駐が立っているのに知らせを受けなければ、使わせない。守る常駐が無ければ、そのまま使わせる
func TestThePaneHookStopsTheToolWhenMatomezuDoesNotAnswer(t *testing.T) {
	for _, c := range []struct {
		err  error
		deny bool
	}{
		{errors.New("timeout"), true},
		{&mcp.HostError{Code: 500}, true},
		{&mcp.HostError{Code: 401}, true},
		{&mcp.HostError{Code: 404}, false},
		{&net.OpError{Op: "dial", Err: errors.New("refused")}, false},
	} {
		if out, _ := paneStart(t, "computer", `{}`, c.err); strings.Contains(out, `"permissionDecision":"deny"`) != c.deny || !c.deny && out != "" {
			t.Errorf("%v answers %q; want deny %v", c.err, out, c.deny)
		}
	}
}

func TestThePaneHookTellsTheEnds(t *testing.T) {
	const tool = "mcp__Claude_Browser__computer"
	for _, c := range []struct {
		event, tool string
		want        aiwire.PaneStep // 知らせないなら空
	}{
		{"PostToolUse", tool, aiwire.PaneToolEnd},
		{"PostToolUseFailure", tool, aiwire.PaneToolEnd},
		{"PermissionDenied", tool, aiwire.PaneToolEnd},
		{"PermissionDenied", "Bash", ""},
		{"Stop", "", aiwire.PaneTurnEnd},
		{"Interrupt", "", aiwire.PaneInterrupt},
		{"PermissionRequest", tool, ""},
	} {
		call, ok := paneNote(hookInput{SessionID: "s", ToolUseID: "c", HookEventName: c.event, ToolName: c.tool})
		if ok != (c.want != "") || ok && call.Step != c.want {
			t.Errorf("%s %s tells %+v %v", c.event, c.tool, call, ok)
		}
	}
}
