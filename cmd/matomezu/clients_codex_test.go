package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"

	codexdeliver "github.com/umaxyon/matomezu/clients/codex/deliver"
	codexprogram "github.com/umaxyon/matomezu/clients/codex/program"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/mcp"
)

// compactDue は、TestEndCodexTurn の refresh に書く、会話のコンパクトを受けた印
const compactDue = "(compact)"

// ターンの終わりは、続けさせるなら入力待ちを知らせず、続けさせないなら入力待ちを知らせてから、リフレッシュリクエストのやり方があれば、受けたリフレッシュリクエストを頼む
// （会話のクリアなら文を添えて、会話のコンパクトなら文なしで）。やり方が無くても、続けさせるかは訊く。割り込まれた（続けさせてよくない）ときは、続けさせるかもリフレッシュリクエストも訊かない
func TestEndCodexTurn(t *testing.T) {
	cases := []struct {
		name      string
		event     string
		keepable  bool
		clearable bool
		keep      string
		refresh   string
		want      []string
		out       string
	}{
		{"cannot clear, keeps the turn going", "Stop", true, false, "keep", "text", []string{"keep"}, "keep"},
		{"cannot clear, nothing due", "Stop", true, false, "", "text", []string{"keep", "notify idle"}, ""},
		{"interrupted", "Interrupt", false, false, "keep", "text", []string{"notify idle"}, ""},
		{"keeps the turn going", "Stop", true, true, "keep", "text", []string{"keep"}, "keep"},
		{"refresh", "Stop", true, true, "", "text", []string{"keep", "notify idle", "refresh", "clear then text"}, ""},
		{"compact", "Stop", true, true, "", compactDue, []string{"keep", "notify idle", "refresh", "compact"}, ""},
		{"nothing due", "Stop", true, true, "", "", []string{"keep", "notify idle", "refresh"}, ""},
	}
	for _, c := range cases {
		var got []string
		out := endCodexTurn(c.event, c.keepable, c.clearable, codexTurnEnd{
			notify: func(event string) {
				if event == codexprogram.RunEventIdle {
					event = "idle"
				}
				got = append(got, "notify "+event)
			},
			keep: func() []byte { got = append(got, "keep"); return []byte(c.keep) },
			refresh: func() refreshAsked {
				got = append(got, "refresh")
				switch c.refresh {
				case "":
					return refreshAsked{}
				case compactDue:
					return refreshAsked{Mode: aiwire.RefreshCompact}
				}
				return refreshAsked{Mode: aiwire.RefreshClear, Text: c.refresh}
			},
			clearThen: func(text string) { got = append(got, "clear then "+text) },
			compact:   func() { got = append(got, "compact") },
		})
		if !slices.Equal(got, c.want) || string(out) != c.out {
			t.Errorf("%s: %v %q, want %v %q", c.name, got, out, c.want, c.out)
		}
	}
}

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

// 共有の app-server でない Codex の会話は伝えない
func TestCodexWatchNotDaemon(t *testing.T) {
	t.Setenv("CODEX_HOME", t.TempDir())
	bare := codexWatchCmd{Host: "12"}.watch()
	if got := bare.Opened.sessions(); got != nil || bare.Opened.endWithHost {
		t.Fatalf("not the daemon: %v %v", got, bare.Opened.endWithHost)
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
