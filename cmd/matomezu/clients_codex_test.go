package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"

	codexdeliver "github.com/umaxyon/matomezu/clients/codex/deliver"
	codexprogram "github.com/umaxyon/matomezu/clients/codex/program"
	"github.com/umaxyon/matomezu/internal/mcp"
)

// Codex の MCP は、matomezu run の中でも外でも呼び出しの会話の id を添え（開き直した会話の参加者を引く）、セッションの終わりを知るプロセスと watch だけが違う
func TestCodexMCP(t *testing.T) {
	for _, c := range []struct {
		inRun bool
		ends  string
		watch []string
	}{{false, "mcp", codexprogram.WatchArgs}, {true, "program", nil}} {
		got := codexMCP(c.inRun, "/work")
		if !got.CallSession || got.SessionEndsWith != c.ends || !slices.Equal(got.WatchArgs, c.watch) || got.DevDir != "/work" || len(got.Experimental) == 0 {
			t.Fatalf("in run %v: %+v", c.inRun, got)
		}
	}
}

// matomezu run が会話を渡した watch は、その会話を今も開いているときだけ、Codex の本体と一緒に終わる物として伝える（同じ引数で起動し直しても、替わった会話は伝えない）
func TestCodexWatchReopened(t *testing.T) {
	const first, next = "01a29e03-9ab0-7273-ae5d-8ebc4fb675d3", "01a29e03-9ab0-7273-ae5d-8ebc4fb675d4"
	dir := t.TempDir()
	open := func(session string) *os.File {
		f, err := os.Create(filepath.Join(dir, "rollout-2026-12-22T12-00-00-"+session+".jsonl"))
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { f.Close() })
		return f
	}
	look := func() *openedLook {
		return codexWatchCmd{Host: strconv.Itoa(os.Getpid()), Opened: first}.watch().Opened
	}
	was := open(first)
	if got := look(); !slices.Equal(got.sessions(), []string{first}) || !got.endWithHost {
		t.Fatalf("open: %v %v", got.sessions(), got.endWithHost)
	}
	open(next)
	if got := look().sessions(); got != nil {
		t.Fatalf("both open: %v", got)
	}
	was.Close()
	if got := look().sessions(); got != nil {
		t.Fatalf("another conversation: %v", got)
	}
}

// アプリの app-server が開いているロックだけを伝える。同じファイルを端末で開いても伝えない。
func TestCodexWatchApp(t *testing.T) {
	app := slices.Contains(os.Args, "app-server")
	if !app {
		cmd := exec.CommandContext(t.Context(), os.Args[0], "-test.run=^TestCodexWatchApp$", "app-server")
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("%v: %s", err, out)
		}
	}
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	dir := filepath.Join(home, "thread-writer-locks")
	if err := os.Mkdir(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	const id = "01a29e03-9ab0-7273-ae5d-8ebc4fb675d3"
	f, err := os.Create(filepath.Join(dir, id+".lock"))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	look := codexWatchCmd{Host: strconv.Itoa(os.Getpid())}.watch().Opened
	var want []string
	if app {
		want = []string{id}
	}
	if got := look.sessions(); !slices.Equal(got, want) || look.endWithHost {
		t.Fatalf("app %v: %v %v", app, got, look.endWithHost)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
	if got := look.sessions(); len(got) != 0 {
		t.Fatalf("closed: %v", got)
	}
}

// 許可の形が決めてなければ訊いてから書き、断られたら書かずに直し方を返す。利用者が決めた形があれば、訊かずに残す
func TestCodexAllowTools(t *testing.T) {
	const unset = `{"config":{"plugins":{"matomezu@matomezu":{"enabled":true}}}}`
	const chosen = `{"config":{"plugins":{"matomezu@matomezu":{"mcp_servers":{"matomezu":{"default_tools_approval_mode":"prompt"}}}}}}`
	for _, c := range []struct {
		name, config string
		yes          bool
		fails        string
		want         string
		asked, wrote bool
	}{
		{"allowed", unset, true, "", codexprogram.AllowedText, true, true},
		{"refused", unset, false, "", codexprogram.AllowFixText, true, false},
		{"already chosen", chosen, true, "", "", false, false},
		{"cannot read", unset, true, "config/read", codexprogram.AllowFixText, false, false},
		{"cannot write", unset, true, "config/batchWrite", codexprogram.AllowFixText, true, false},
	} {
		asked, wrote := false, false
		got := codexAllowTools(func(method string, _ any) ([]byte, error) {
			if method == c.fails {
				return nil, errors.New("no")
			}
			wrote = wrote || method == "config/batchWrite"
			return []byte(c.config), nil
		}, func(string) bool { asked = true; return c.yes })
		if got != c.want || asked != c.asked || wrote != c.wrote {
			t.Errorf("%s: %q asked=%v wrote=%v", c.name, got, asked, wrote)
		}
	}
}

// 更新で変わったか増えたフックは、訊いてはいと答えたときだけ承認する。承認した物が 1 つも無ければ（入れたばかり）訊かない。断られたとき・Codex の読む中身が包みと違うとき・読めないときは、承認を書かずに直し方を返す
func TestCodexTrustUpdatedHooks(t *testing.T) {
	bundle := t.TempDir()
	if err := os.WriteFile(filepath.Join(bundle, "hooks.json"), []byte("{}"), 0o644); err != nil {
		t.Fatal(err)
	}
	content, err := codexprogram.BundleHash(bundle)
	if err != nil {
		t.Fatal(err)
	}
	hooks := func(status, added, content string) string {
		return `{"data":[{"hooks":[` +
			`{"key":"changed","pluginId":"` + codexprogram.PluginID + `","trustStatus":"` + status + `","currentHash":"sha256:01/` + content + `"},` +
			`{"key":"added","pluginId":"` + codexprogram.PluginID + `","trustStatus":"` + added + `","currentHash":"sha256:02/` + content + `"},` +
			`{"key":"other","pluginId":"other@other","trustStatus":"modified","currentHash":"sha256:03/` + content + `"}]}]}`
	}
	modified := hooks("modified", "trusted", content)
	both := hooks("modified", "untrusted", content)
	onlyAdded := hooks("trusted", "untrusted", content)
	reapprove := codexprogram.ReapproveText()
	foreign := fmt.Sprintf(codexprogram.ForeignText, bundle) + " " + reapprove
	changedHash := map[string]string{"trusted_hash": "sha256:01/" + content}
	addedHash := map[string]string{"trusted_hash": "sha256:02/" + content}
	wrotes := map[string]map[string]any{
		"trusted":            {"changed": changedHash},
		"trusted with added": {"changed": changedHash, "added": addedHash},
		"trusted only added": {"added": addedHash},
	}
	for _, c := range []struct {
		name, bundle, list string
		yes                bool
		fails              string
		want               string
		calls              []string
		first              bool // 利用者が入れたとき（update でなく）
	}{
		{"trusted", bundle, modified, true, "", codexprogram.TrustedText(), []string{"hooks/list", "ask", "config/batchWrite"}, false},
		{"trusted with added", bundle, both, true, "", codexprogram.TrustedText(), []string{"hooks/list", "ask", "config/batchWrite"}, false},
		{"trusted only added", bundle, onlyAdded, true, "", codexprogram.TrustedText(), []string{"hooks/list", "ask", "config/batchWrite"}, false},
		{"refused with added", bundle, both, false, "", reapprove, []string{"hooks/list", "ask"}, false},
		{"just installed", bundle, hooks("untrusted", "untrusted", content), true, "", "", []string{"hooks/list"}, false},
		{"added with other contents", bundle, hooks("trusted", "untrusted", "sha256:00"), true, "", foreign, []string{"hooks/list"}, false},
		{"refused", bundle, modified, false, "", reapprove, []string{"hooks/list", "ask"}, false},
		{"nothing changed", bundle, hooks("trusted", "trusted", content), true, "", "", []string{"hooks/list"}, false},
		{"other contents", bundle, hooks("modified", "trusted", "sha256:00"), true, "", foreign, []string{"hooks/list"}, false},
		{"cannot read the bundle", filepath.Join(bundle, "none"), modified, true, "", reapprove, nil, false},
		{"cannot list", bundle, modified, true, "hooks/list", reapprove, []string{"hooks/list"}, false},
		{"broken list", bundle, "{", true, "", reapprove, []string{"hooks/list"}, false},
		{"cannot write", bundle, modified, true, "config/batchWrite", reapprove, []string{"hooks/list", "ask", "config/batchWrite"}, false},
		{"first install", bundle, hooks("untrusted", "untrusted", content), true, "", codexprogram.TrustedFirstText, []string{"hooks/list", "ask", "config/batchWrite"}, true},
		{"first install not listed yet", bundle, `{"data":[]}`, true, "", codexprogram.TrustLaterText, []string{"hooks/list"}, true},
		{"first install refused", bundle, hooks("untrusted", "untrusted", content), false, "", codexprogram.TrustLaterText, []string{"hooks/list", "ask"}, true},
		{"first install with other contents", bundle, hooks("untrusted", "untrusted", "sha256:00"), true, "", fmt.Sprintf(codexprogram.ForeignText, bundle) + " " + codexprogram.TrustLaterText, []string{"hooks/list"}, true},
		{"installed over trusted hooks", bundle, both, true, "", codexprogram.TrustedText(), []string{"hooks/list", "ask", "config/batchWrite"}, true},
	} {
		var calls []string
		var wrote any
		got := codexTrustHooks(func(method string, params any) ([]byte, error) {
			calls = append(calls, method)
			if method == c.fails {
				return nil, errors.New("no")
			}
			if method != "hooks/list" {
				wrote = params
			}
			return []byte(c.list), nil
		}, func(question string) bool {
			calls = append(calls, "ask")
			if question != codexprogram.TrustTexts(c.name != "installed over trusted hooks" && c.first).Ask {
				t.Errorf("%s: asked %q", c.name, question)
			}
			return c.yes
		}, c.bundle, !c.first)
		if got != c.want || !slices.Equal(calls, c.calls) {
			t.Errorf("%s: %q calls=%v, want %q calls=%v", c.name, got, calls, c.want, c.calls)
		}
		if edits := wrotes[c.name]; edits != nil && !reflect.DeepEqual(wrote, any(codexprogram.TrustParams(edits))) {
			t.Errorf("%s: wrote %v, want %v", c.name, wrote, edits)
		}
	}
}

// codex exec の会話は、matomezu run の中でも、開き直した端末の会話でも、codex exec の断りになる。端末の Codex は matomezu run の外でだけ断る。
// 共有の app-server に matomezu が先につなぎ、記録の originator が matomezu の名前になっても（named）同じ
func TestCodexRefuseJoin(t *testing.T) {
	const terminal, exec = "01a2a1e0-2d46-7b90-b90b-cecd665be41f", "01a2a1e0-2d46-7b90-b90b-cecd665be420"
	const named, namedExec = "01a2a1e0-2d46-7b90-b90b-cecd665be421", "01a2a1e0-2d46-7b90-b90b-cecd665be422"
	home := t.TempDir()
	dir := filepath.Join(home, "sessions", "2026", "12", "23")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	for _, r := range []struct{ session, originator, trigger string }{
		{terminal, "codex-tui", "user"},
		{exec, "codex-tui", "exec"},
		{named, codexdeliver.ClientName, "user"},
		{namedExec, codexdeliver.ClientName, "exec"},
	} {
		record := `{"type":"session_meta","payload":{"originator":"` + r.originator + `"}}` + "\n" +
			`{"type":"event_msg","payload":{"type":"task_started","turn_attribution":{"turn_trigger":"` + r.trigger + `"}}}` + "\n"
		if err := os.WriteFile(filepath.Join(dir, "rollout-2026-12-23T16-49-10-"+r.session+".jsonl"), []byte(record), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	oneShot := func(session string) *mcp.JoinRefusal {
		return mcp.OneShotRun("codex exec", codexprogram.ReopenAfterExec(session))
	}
	for _, c := range []struct {
		session    string
		outside    bool
		atTerminal bool
		want       *mcp.JoinRefusal
	}{
		{exec, false, false, oneShot(exec)},
		{exec, true, false, oneShot(exec)},
		{namedExec, true, true, oneShot(namedExec)},
		{terminal, false, true, nil},
		{terminal, true, false, nil},
		{terminal, true, true, mcp.NotInRun(codexprogram.ReopenInRun(terminal))},
		{named, false, true, nil},
		{named, true, false, nil},
		{named, true, true, mcp.NotInRun(codexprogram.ReopenInRun(named))},
	} {
		if got := codexRefuseJoin(home, "codex", c.outside, func() bool { return c.atTerminal })(c.session); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s (outside %v, at the terminal %v): refusal = %v, want %v", c.session, c.outside, c.atTerminal, got, c.want)
		}
	}
}

// codexJoinAPI は、MCP から常駐へ送られた参加申請を数える
type codexJoinAPI struct {
	mcp.API
	posts int
}

func (a *codexJoinAPI) Post(path string, body any, header http.Header) (json.RawMessage, http.Header, error) {
	a.posts++
	return json.RawMessage(`{"ok":true,"participant":"joined"}`), nil, nil
}

// 会話が分からず別のプログラムが起動した MCP の join だけを常駐の手前で断る
func TestCodexJoinOutsideConversation(t *testing.T) {
	for _, c := range []struct {
		launcher, meta string
		wantPosts      int
	}{
		{"python3", "", 0},
		{"python3.12", "", 0},
		{"Python.exe", `,"_meta":{}`, 0},
		{"node", `,"_meta":{"sessionId":"","threadId":""}`, 0},
		{"python3", `,"_meta":{"sessionId":"S1"}`, 1},
		{"python3", `,"_meta":{"threadId":"T1"}`, 1},
		{"Codex.exe", "", 1},
		{"codex", "", 1},
		{"app-server", "", 1},
		{"unknown-host", "", 1},
		{"python-wrapper", "", 1},
		{"", "", 1},
	} {
		api := &codexJoinAPI{}
		refuse := codexRefuseJoin("", procName(c.launcher), false, func() bool { return false })
		opts := mcp.Options{Joining: mcp.Joining{Refuse: refuse}, CallSession: true, Meta: mcp.Meta{Own: codexprogram.MetaOwnSession}, Branch: func() string { return "" }}
		line := `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"join","arguments":{"model":"unknown","link":"L1"}` + c.meta + "}}\n"
		var out strings.Builder
		if err := mcp.Serve(strings.NewReader(line), &out, api, opts); err != nil {
			t.Fatal(err)
		}
		if api.posts != c.wantPosts {
			t.Errorf("%s %s: sent %d, want %d: %s", c.launcher, c.meta, api.posts, c.wantPosts, out.String())
		}
		if c.wantPosts == 0 {
			for _, want := range []string{"outside-conversation", "Do not start an MCP server yourself", "matomezu plugin install codex", "matomezu run codex"} {
				if !strings.Contains(out.String(), want) {
					t.Errorf("%s: missing %q in %s", c.launcher, want, out.String())
				}
			}
		}
	}
}

// 会話のツールの前のフックを常駐が聞いていなければ、聞こえなくなるたびに 1 度だけ、Codex がフックを止めているかを訊く。
// 常駐が答えないときと、サブエージェントの呼び出しでは訊かない
func TestCodexStoppedInCall(t *testing.T) {
	var asked int
	var is, known bool
	stopped := ""
	look := codexStoppedInCall(func(session string) (bool, bool) {
		if session != "S" {
			t.Errorf("session = %q", session)
		}
		return is, known
	}, func(string) string { asked++; return stopped })
	const own, subagent = `{"sessionId":"S","threadId":"S"}`, `{"sessionId":"S","threadId":"T"}`
	for _, c := range []struct {
		name, meta, stopped string
		is, known           bool
		want                string
		asked               int
	}{
		{"an older server", own, "fix", false, false, "", 0},
		{"a subagent", subagent, "fix", false, true, "", 0},
		{"the hooks run", own, "fix", true, true, "", 0},
		{"not heard, but not stopped", own, "", false, true, "", 1},
		{"asked already", own, "fix", false, true, "", 1},
		{"heard again", own, "fix", true, true, "", 1},
		{"stopped", own, "fix", false, true, "fix", 2},
	} {
		is, known, stopped = c.is, c.known, c.stopped
		if got := look("S", json.RawMessage(c.meta)); got != c.want || asked != c.asked {
			t.Errorf("%s: %q, asked %d times", c.name, got, asked)
		}
	}
}

func TestCodexHooksChanged(t *testing.T) {
	list := func(first, second string) string {
		return `{"data":[{"hooks":[{"key":"k","pluginId":"` + codexprogram.PluginID + `","trustStatus":"` + first + `"},{"key":"l","pluginId":"` + codexprogram.PluginID + `","trustStatus":"` + second + `"},{"key":"o","pluginId":"other@other","trustStatus":"modified"}]}]}`
	}
	for _, c := range []struct {
		list           string
		err            error
		stopped, known bool
	}{
		{list("modified", "trusted"), nil, true, true},
		{list("trusted", "trusted"), nil, false, true},
		{list("trusted", "untrusted"), nil, true, true},    // 更新で増えた
		{list("untrusted", "untrusted"), nil, false, true}, // 入れたばかり: Codex が起動のときに訊く
		{"{", nil, false, false},
		{list("modified", "trusted"), errors.New("no"), false, false},
	} {
		stopped, known := codexHooksChanged(func(string, any) ([]byte, error) { return []byte(c.list), c.err })
		if stopped != c.stopped || known != c.known {
			t.Errorf("%s %v: %v %v", c.list, c.err, stopped, known)
		}
	}
}
