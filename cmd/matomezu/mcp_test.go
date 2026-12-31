package main

import (
	"bufio"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"

	claudeprogram "github.com/umaxyon/matomezu/clients/claude-code/program"
	codexsessionend "github.com/umaxyon/matomezu/clients/codex/sessionend"
	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/mcp"
)

func TestSessionPid(t *testing.T) {
	me, parent := strconv.Itoa(os.Getpid()), strconv.Itoa(os.Getppid())
	cases := []struct {
		endsWith, host, entry, want string
	}{
		{"program", "4242", "", "4242"},
		{"program", "", "", ""},
		{"mcp", "4242", "", me},
		{"mcp", "4242", parent, parent},
		{"mcp", "4242", "999999", me},
		{"", "4242", parent, ""},
	}
	for _, c := range cases {
		t.Setenv(entryPIDEnv, c.entry)
		if got := sessionPid(c.endsWith, c.host); got != c.want {
			t.Fatalf("sessionPid(%q, %q) with entry %q = %q, want %q", c.endsWith, c.host, c.entry, got, c.want)
		}
		if got := sessionPidSpace(c.endsWith); (got != "") != (c.endsWith != "") {
			t.Fatalf("sessionPidSpace(%q) = %q", c.endsWith, got)
		}
	}
}

// codex-session-end の見立てを mcp --session-ends-with の値に読み替える: MCP のプロセスなら mcp、分からなければ名乗らない
func TestCodexSessionEndsWith(t *testing.T) {
	cases := []struct {
		watch codexsessionend.Process
		want  string
	}{
		{codexsessionend.MCPProcess, "mcp"},
		{codexsessionend.Unknown, ""},
	}
	for _, c := range cases {
		if got := codexSessionEndsWith(c.watch); got != c.want {
			t.Fatalf("codexSessionEndsWith(%q) = %q, want %q", c.watch, got, c.want)
		}
	}
}

// Claude Code の本体はネイティブの版だけ program を名乗る。Desktop から起動されたら、本体を止めて立て直すので名乗らない
func TestClaudeSessionEndsWith(t *testing.T) {
	cases := []struct {
		name, entrypoint, want string
	}{
		{"claude", "cli", "program"},
		{"claude", "", "program"},
		{"claude", "claude-desktop", ""},
		{"claude", "claude-desktop-3p", ""},
		{"node", "cli", ""},
	}
	for _, c := range cases {
		if got := claudeprogram.SessionEndsWith(c.name, c.entrypoint); got != c.want {
			t.Fatalf("SessionEndsWith(%q, %q) = %q, want %q", c.name, c.entrypoint, got, c.want)
		}
	}
}

// Claude Code の MCP だけが、Claude Code が渡すセッション id を添える（素の mcp・codex・opencode の mcp は mcpCmd の Session を空のまま使う）
func TestOnlyClaudeCodeMCPSendsTheClaudeCodeSession(t *testing.T) {
	t.Setenv("CLAUDE_CODE_SESSION_ID", "s-1")
	if got := claudeMCP("program"); got.Session != "s-1" || got.SessionEndsWith != "program" {
		t.Fatalf("claude-code mcp: %+v", got)
	}
	if got := (mcpCmd{}).Session; got != "" {
		t.Fatalf("plain mcp: %q", got)
	}
}

// 常駐がまだ起動の途中でも、initialize と tools/list には待たずに答え、ツールの呼び出しは常駐が立ってから答える
func TestMCPAnswersBeforeTheServerIsUp(t *testing.T) {
	var calls int
	s := fakeServer(t, "k", http.StatusOK, &calls)
	up := make(chan struct{})
	api := &httpAPI{reconnect: func() (*home.Server, error) { <-up; return s, nil }}
	api.begin()
	in, ask := io.Pipe()
	answers, out := io.Pipe()
	go func() {
		_ = mcp.Serve(in, out, api, mcp.Options{Branch: func() string { return "" }})
		out.Close()
	}()
	t.Cleanup(func() { ask.Close() })
	read := bufio.NewScanner(answers)
	read.Buffer(nil, 1<<20)
	call := func(line, want string) {
		t.Helper()
		if _, err := io.WriteString(ask, line+"\n"); err != nil {
			t.Fatal(err)
		}
		if !read.Scan() || !strings.Contains(read.Text(), want) {
			t.Fatalf("%s: %.300s (%v)", line, read.Text(), read.Err())
		}
	}
	call(`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}`, `"serverInfo"`)
	call(`{"jsonrpc":"2.0","id":2,"method":"tools/list"}`, `"list_books"`)
	if calls != 0 {
		t.Fatalf("the server was called %d times", calls)
	}
	time.AfterFunc(50*time.Millisecond, func() { close(up) })
	call(`{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"list_books","arguments":{}}}`, `"isError":false`)
	if calls == 0 {
		t.Fatal("the server was not called")
	}
}
