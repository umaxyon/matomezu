package program

import (
	"bytes"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

const paneScreen = "http://127.0.0.1:5300/"

// errUnguarded は守る常駐が無い事、errRefused は常駐が断った事（訳の見分けは入口が渡す）
var errUnguarded, errRefused = errors.New("unguarded"), errors.New("refused")

// paneServer は、知らせを send が受ける作り物の常駐
func paneServer(send agenthook.API) PaneServer {
	return PaneServer{
		Screen: paneScreen, Send: send,
		Unguarded: func(err error) bool { return errors.Is(err, errUnguarded) },
		Refused:   func(err error) bool { return errors.Is(err, errRefused) },
	}
}

// paneStart は、ツール tool を入力 input で使う前のフックの答えと、常駐に知らせた事（err を返す常駐なら、それで断られたとする）
func paneStart(t *testing.T, tool, input string, err error) (string, aiwire.PaneCall) {
	t.Helper()
	var told aiwire.PaneCall
	var out bytes.Buffer
	startPaneTool(&out, agenthook.Input{SessionID: "s", ToolUseID: "c", Host: "9", HookEventName: "PreToolUse", ToolName: "mcp__Claude_Browser__" + tool, ToolInput: json.RawMessage(input)}, paneServer(func(b []byte) ([]byte, error) {
		if e := json.Unmarshal(b, &told); e != nil {
			t.Fatal(e)
		}
		marks := make([]string, told.Opens)
		for i := range marks {
			marks[i] = string(rune('a' + i))
		}
		answer, _ := json.Marshal(aiwire.PaneMarks{Marks: marks})
		return answer, err
	}))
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
		{"navigate", `{"url":"http://127.0.0.1:5300/pane?mark=old&sc=x"}`, false, `{"url":"http://127.0.0.1:5300/pane?mark=a\u0026sc=x"}`},
		{"navigate", `{"url":"javascript:alert(1)"}`, true, ""},
		{"navigate", `{"url":" java\nscript:1/2"}`, true, ""},
		{"navigate", `{"url":"data:text/html,x"}`, true, ""},
		{"navigate", `{"url":"about:blank"}`, false, ""},
		{"navigate", `{"url":"example.com/a:b"}`, false, ""},
		{"preview_start", `{"name":"web"}`, false, ""},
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
		if told.Step != aiwire.PaneToolStart || told.Session != "s" || told.Call != "c" || told.Host != "9" || told.HostSpace != agenthook.HostSpace("9") || told.Touches != c.touches {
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
		{errRefused, true},
		{errUnguarded, false},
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
		call, ok := paneNote(agenthook.Input{SessionID: "s", ToolUseID: "c", HookEventName: c.event, ToolName: c.tool})
		if ok != (c.want != "") || ok && call.Step != c.want {
			t.Errorf("%s %s tells %+v %v", c.event, c.tool, call, ok)
		}
	}
}

// 止めたツールが残っているかもしれない間は、開かせない。どの会話か分からない使用も、使わせない
func TestThePaneHookDeniesWhatItCannotGuard(t *testing.T) {
	var out bytes.Buffer
	in := agenthook.Input{SessionID: "s", ToolUseID: "c", ToolName: "mcp__Claude_Browser__navigate", ToolInput: json.RawMessage(`{"url":"http://127.0.0.1:5300/"}`)}
	startPaneTool(&out, in, paneServer(func([]byte) ([]byte, error) { return []byte(`{"marks":[],"wait":40}`), nil }))
	if got := out.String(); !strings.Contains(got, `"deny"`) || !strings.Contains(got, "after 40 seconds") {
		t.Errorf("a tool that may linger answers %s", got)
	}
	for _, lacks := range []func(*agenthook.Input){func(h *agenthook.Input) { h.SessionID = "" }, func(h *agenthook.Input) { h.ToolUseID = "" }} {
		out.Reset()
		h := in
		lacks(&h)
		startPaneTool(&out, h, paneServer(func([]byte) ([]byte, error) { t.Error("told without an id"); return nil, nil }))
		if !strings.Contains(out.String(), `"deny"`) {
			t.Errorf("a use without an id answers %q", out.String())
		}
	}
}

// 終わりの知らせは、立っている常駐が一度答えなくても送り直す。断られたか、立っていると確かめられないなら、送り直さない
func TestThePaneHookTellsTheEndAgainWhenMatomezuDoesNotAnswer(t *testing.T) {
	for _, c := range []struct {
		name  string
		here  bool
		errs  []error // 1 回ごとの答え（尽きたら受け取る）
		tries int
	}{
		{"taken", true, nil, 1},
		{"taken the second time", true, []error{errors.New("timeout")}, 2},
		{"never answers", true, []error{errors.New("1"), errors.New("2"), errors.New("3"), errors.New("4")}, paneNoteTries},
		{"refused", true, []error{errRefused}, 1},
		{"not known to stand here", false, []error{errors.New("timeout")}, 1},
	} {
		tries := 0
		s := paneServer(func([]byte) ([]byte, error) {
			tries++
			if tries <= len(c.errs) {
				return nil, c.errs[tries-1]
			}
			return nil, nil
		})
		s.Here = c.here
		s.tellPaneNote(aiwire.PaneCall{Step: aiwire.PaneToolEnd, Session: "s", Call: "c"}, 0)
		if tries != c.tries {
			t.Errorf("%s: sent %d times; want %d", c.name, tries, c.tries)
		}
	}
}

// 窓に字を入れうる物かと、掛かる長さの見積もり
func TestThePaneHookTellsWhatAToolMayDo(t *testing.T) {
	for _, c := range []struct {
		tool, input string
		types       bool
		seconds     int
	}{
		{"computer", `{"action":"screenshot"}`, false, 10},
		{"computer", `{"action":"wait","duration":20}`, false, 30},
		{"computer", `{"action":"wait","duration":900}`, false, 40},
		{"computer", `{"action":"type","text":"x"}`, true, 10},
		{"computer", `{"action":"left_click"}`, true, 10},
		{"computer", `{"action":"an_action_of_tomorrow"}`, true, 10},
		{"read_page", `{}`, false, 10},
		{"navigate", `{"url":"example.com"}`, false, 30},
		{"form_input", `{}`, true, 10},
		{"javascript_tool", `{}`, true, 30},
		{"browser_batch", `{"actions":[{"name":"computer","input":{"action":"screenshot"}},{"name":"navigate","input":{"url":"example.com"}}]}`, false, 40},
		{"browser_batch", `{"actions":[{"name":"computer","input":{"action":"screenshot"}},{"name":"form_input","input":{}}]}`, true, 20},
	} {
		if _, told := paneStart(t, c.tool, c.input, nil); told.Types != c.types || told.Seconds != c.seconds {
			t.Errorf("%s %s tells types %v, %d seconds; want %v, %d", c.tool, c.input, told.Types, told.Seconds, c.types, c.seconds)
		}
	}
}

// 使う前のフックは、このマシンで立っているはずの常駐を引けないときだけ、内蔵ブラウザのツールを使わせない
func TestThePaneHookDeniesWhenTheServerIsMissing(t *testing.T) {
	for _, c := range []struct {
		tool   string
		here   bool
		err    error
		denied bool
	}{
		{"mcp__Claude_Browser__navigate", true, nil, true},
		{"mcp__Claude_Browser__navigate", false, nil, false},
		{"Bash", true, nil, false},
		{"mcp__Claude_Browser__navigate", true, errRefused, false},
	} {
		h := Hooks{
			Ports:      agenthook.Ports{Host: func() string { return "" }},
			PaneServer: func() (*PaneServer, bool, error) { return nil, c.here, c.err },
		}
		var out bytes.Buffer
		err := h.Pane(&out, agenthook.Input{HookEventName: "PreToolUse", SessionID: "s", ToolUseID: "c", ToolName: c.tool}, true)
		if denied := strings.Contains(out.String(), paneNoAnswer); denied != c.denied || !errors.Is(err, c.err) {
			t.Errorf("%s here %v: %q %v", c.tool, c.here, out.String(), err)
		}
	}
}
