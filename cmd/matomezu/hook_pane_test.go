package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/mcp"
)

const paneScreen = "http://127.0.0.1:5300/"

// paneStart は、ツール tool を入力 input で使う前のフックの答えと、常駐に知らせた事（err を返す常駐なら、それで断られたとする）
func paneStart(t *testing.T, tool, input string, err error) (string, aiwire.PaneCall) {
	t.Helper()
	var told aiwire.PaneCall
	var out bytes.Buffer
	claudePaneStart(&out, agenthook.Input{SessionID: "s", ToolUseID: "c", Host: "9", HookEventName: "PreToolUse", ToolName: "mcp__Claude_Browser__" + tool, ToolInput: json.RawMessage(input)}, paneScreen, false, func(b []byte) ([]byte, error) {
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
	claudePaneStart(&out, in, paneScreen, false, func([]byte) ([]byte, error) { return []byte(`{"marks":[],"wait":40}`), nil })
	if got := out.String(); !strings.Contains(got, `"deny"`) || !strings.Contains(got, "after 40 seconds") {
		t.Errorf("a tool that may linger answers %s", got)
	}
	for _, lacks := range []func(*agenthook.Input){func(h *agenthook.Input) { h.SessionID = "" }, func(h *agenthook.Input) { h.ToolUseID = "" }} {
		out.Reset()
		h := in
		lacks(&h)
		claudePaneStart(&out, h, paneScreen, false, func([]byte) ([]byte, error) { t.Error("told without an id"); return nil, nil })
		if !strings.Contains(out.String(), `"deny"`) {
			t.Errorf("a use without an id answers %q", out.String())
		}
	}
}

// 錠があるのに答えない常駐を、立っていないとは見ない
func TestThePaneHookSeesAServerThatDoesNotAnswer(t *testing.T) {
	h := &home.Home{Dir: t.TempDir()}
	if s, here, err := standingServer(h); s != nil || here || err != nil {
		t.Fatalf("no server is %v %v", s, err)
	}
	lock, err := h.Lock()
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = lock.Unlock() }()
	if err := h.WriteServer(home.Server{URL: "http://127.0.0.1:1/"}); err != nil {
		t.Fatal(err)
	}
	s, here, err := standingServer(h)
	if s == nil || !here || err != nil {
		t.Errorf("a server that does not answer is %v %v %v", s, here, err)
	}
	refused := &net.OpError{Op: "dial", Err: errors.New("refused")}
	if paneUnguarded(refused, true) || !paneUnguarded(refused, false) {
		t.Error("a server that stands here but takes no connection must count as guarding, and only that one")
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
		{"refused", true, []error{&mcp.HostError{Code: 404}}, 1},
		{"not known to stand here", false, []error{errors.New("timeout")}, 1},
	} {
		tries := 0
		tellPaneNote(aiwire.PaneCall{Step: aiwire.PaneToolEnd, Session: "s", Call: "c"}, c.here, 0, func([]byte) ([]byte, error) {
			tries++
			if tries <= len(c.errs) {
				return nil, c.errs[tries-1]
			}
			return nil, nil
		})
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

// 使う前の仕事が失敗しても落ちても、書きかけの答えを捨てて使わせない（フックの行は、いつも成功で終わるため）
func TestThePaneHookDeniesWhenItFails(t *testing.T) {
	for _, c := range []struct {
		name   string
		before bool
		work   func(out io.Writer) error
		deny   bool
	}{
		{"an error", true, func(io.Writer) error { return errors.New("no home") }, true},
		{"a panic", true, func(io.Writer) error { panic("broken") }, true},
		{"an input that cannot be read", true, func(out io.Writer) error { return claudePaneHook(out, agenthook.Input{}, true) }, true},
		// 使う前の行でないか、--before の無い古い行: 終了番号で失敗を伝える
		{"an error in another line", false, func(io.Writer) error { return errors.New("no home") }, false},
	} {
		var out bytes.Buffer
		err := guardPaneTool(&out, c.before, func(half io.Writer) error {
			_, _ = half.Write([]byte("{"))
			return c.work(half)
		})
		if (err == nil) != c.deny {
			t.Errorf("%s ends with %v", c.name, err)
		}
		if got := out.String(); c.deny && (!json.Valid(out.Bytes()) || !strings.Contains(got, `"permissionDecision":"deny"`)) || !c.deny && got != "" {
			t.Errorf("%s answers %q", c.name, got)
		}
	}
	var out bytes.Buffer
	err := guardPaneTool(&out, true, func(out io.Writer) error { _, err := out.Write([]byte("as it is")); return err })
	if err != nil || out.String() != "as it is" {
		t.Errorf("an answer becomes %q", out.String())
	}
}

// 大きな入力（ツールに渡した長い文・写した画面）も読む
func TestAHookReadsALargeInput(t *testing.T) {
	in := agenthook.ReadInput(strings.NewReader(`{"tool_input":{"text":"` + strings.Repeat("a", 4<<20) + `"},"hook_event_name":"PreToolUse"}`))
	if in.HookEventName != "PreToolUse" {
		t.Error("a large input is not read")
	}
}

// paneBeforeLine は、使う前のフックの行の、matomezu を呼ぶ所
const paneBeforeLine = "matomezu claude-code hook pane --before"

// paneBeforeEnd は、そのあとの、見つからないときだけ成功で終える所。同じ字を、sh と PowerShell の両方が読む:
//   - sh: PID と LASTEXITCODE は空。見つからないときの 127 だけが 0 になる（dash は、PATH にある実行権限の無い物も見つからないとする）。$( ) の中は、無いコマンドになって何も出さない
//   - PowerShell: $PID があるので左の項は 0。右の項は、LASTEXITCODE が 0 でなく、最後の誤りが「コマンドが無い」（CommandName を持つ）でもないとき 1
const paneBeforeEnd = `; exit $(( $? % 127 * !($PID + 0) + $($LASTEXITCODE -ne 0 -and !$Error[0].Exception.CommandName) + 0 ))`

// matomezu が見つからないときは、ほかのサイトのツールまで止めない。ほかの失敗と時間切れは止める
func TestThePaneHookLineFailsUnlessMatomezuIsMissing(t *testing.T) {
	b, err := os.ReadFile("../../clients/claude-code/hooks/hooks.json")
	if err != nil {
		t.Fatal(err)
	}
	type line struct {
		Command   string `json:"command"`
		Timeout   int    `json:"timeout"`
		OnFailure string `json:"onFailure"`
	}
	var f struct {
		Hooks map[string][]struct {
			Matcher string `json:"matcher"`
			Hooks   []line `json:"hooks"`
		} `json:"hooks"`
	}
	if err := json.Unmarshal(b, &f); err != nil {
		t.Fatal(err)
	}
	var got []line
	for _, g := range f.Hooks["PreToolUse"] {
		if g.Matcher == "mcp__Claude_Browser__.*" {
			got = append(got, g.Hooks...)
		}
	}
	if want := (line{paneBeforeLine + paneBeforeEnd, 90, "block"}); len(got) != 1 || got[0] != want {
		t.Errorf("the PreToolUse line of the pane hook is %+v; want %+v", got, want)
	}
}

// 行の終わりは、どのシェルでも、コマンドが見つからないときだけ失敗を消す
func TestThePaneHookLineEndsTheSameInEveryShell(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	broken := filepath.Join(dir, "broken.exe") // 在るのに動かせない物（Windows では壊れた実行ファイル、ほかでは実行権限が無い）
	if err := os.WriteFile(broken, append([]byte("MZ"), make([]byte, 600)...), 0o600); err != nil {
		t.Fatal(err)
	}
	// 終了番号は、このテストの実行ファイル自身を呼んで作る
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	env := append(os.Environ(), "PATH="+strings.Join([]string{filepath.Dir(self), os.Getenv("PATH")}, string(os.PathListSeparator)))
	shells := map[string][]string{"sh": {"-c"}, "bash": {"-c"}, "zsh": {"-c"}, "powershell": {"-NoProfile", "-NonInteractive", "-Command"}, "pwsh": {"-NoProfile", "-NonInteractive", "-Command"}}
	ran := 0
	for shell, flags := range shells {
		path, err := exec.LookPath(shell)
		if err != nil {
			continue
		}
		ran++
		for _, c := range []struct {
			name, call string
			fails      bool
		}{
			{"a missing command", "matomezu-that-is-not-here hook", false},
			{"a command that ends well", filepath.Base(self) + " '-test.run=NoSuchTest'", false},
			{"a command that fails", filepath.Base(self) + " '-test.no-such-flag'", true},
			{"a command that cannot run", "./" + filepath.Base(broken) + " hook", true},
		} {
			cmd := exec.Command(path, append(slices.Clone(flags), c.call+paneBeforeEnd)...)
			cmd.Dir, cmd.Env = dir, env
			out, err := cmd.CombinedOutput()
			var ended *exec.ExitError
			if err != nil && !errors.As(err, &ended) {
				t.Fatal(err)
			}
			if (err != nil) != c.fails {
				t.Errorf("%s: %s ends with %v: %s", shell, c.name, err, out)
			}
		}
	}
	if ran == 0 {
		t.Fatal("no shell is found")
	}
}

// 更新と削除が呼ぶ頼みは、立っている常駐に届く
func TestForgettingThePaneKeysReachesTheServer(t *testing.T) {
	dir := t.TempDir()
	t.Setenv(home.EnvHome, dir)
	told := make(chan aiwire.PaneCall, 1)
	server := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		var call aiwire.PaneCall
		_ = json.NewDecoder(r.Body).Decode(&call)
		told <- call
	}))
	defer server.Close()
	h, err := openHome()
	if err != nil {
		t.Fatal(err)
	}
	lock, err := h.Lock()
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = lock.Unlock() }()
	if err := h.WriteServer(home.Server{URL: server.URL + "/"}); err != nil {
		t.Fatal(err)
	}
	forgetPaneKeys()
	select {
	case call := <-told:
		if call.Step != aiwire.PaneForget {
			t.Errorf("told %+v", call)
		}
	default:
		t.Error("the server is not told")
	}
}
