package main

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"
)

// MCP は、AI ごとの watch のコマンドがあれば、それに AI のプログラムのプロセス id を付けて子のプロセスで立てる（プロセス id が分からなければ立てない）。
// 無ければ、渡すコマンドがあるときだけ、watch に AI のプログラムのプロセス id とセッション id を付けて立てる
func TestMCPWatchArgs(t *testing.T) {
	t.Parallel()
	codex := &mcpCmd{WatchArgs: []string{"codex", "watch"}, Deliver: []string{"ignored"}}
	if got, want := codex.watchArgs("77", "S1"), []string{"codex", "watch", "--host", "77"}; !slices.Equal(got, want) {
		t.Fatalf("the AI's watch = %q", got)
	}
	if got := codex.watchArgs("", "S1"); got != nil {
		t.Fatalf("the AI's watch without the host = %q", got)
	}
	if got := (&mcpCmd{}).watchArgs("77", "S1"); got != nil {
		t.Fatalf("without a deliver command = %q", got)
	}
	c := &mcpCmd{Resident: true, Deliver: []string{"--", "matomezu", "codex", "deliver"}}
	if got, want := c.watchArgs("77", "S1"), []string{"watch", "--host", "77", "--session", "S1", "--resident", "--", "matomezu", "codex", "deliver"}; !slices.Equal(got, want) {
		t.Fatalf("watch args = %q", got)
	}
	if got, want := (&mcpCmd{Deliver: []string{"matomezu", "codex", "deliver"}}).watchArgs("", ""), []string{"watch", "--", "matomezu", "codex", "deliver"}; !slices.Equal(got, want) {
		t.Fatalf("watch args without host and session = %q", got)
	}
}

// 本体が同じ場所に置き直されたら入れ替わったと見て、そのあとファイルが元に戻っても、入れ替わったままと見る
func TestReplacedSinceStaysReplaced(t *testing.T) {
	t.Parallel()
	path := filepath.Join(t.TempDir(), "matomezu")
	if err := os.WriteFile(path, []byte("old"), 0o755); err != nil {
		t.Fatal(err)
	}
	replaced := replacedSince(executableAt(path))
	if replaced() {
		t.Fatal("replaced before the replace")
	}
	if err := os.WriteFile(path+".new", []byte("new"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(path+".new", path); err != nil {
		t.Fatal(err)
	}
	if !replaced() {
		t.Fatal("not replaced after the replace")
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if !replaced() {
		t.Fatal("not replaced after the file was gone")
	}
}

// Claude Code の MCP は本体の入れ替わりを添えない（プラグインの印の比べが本体の印も見る）。ほかの MCP は添える
func TestOnlyClaudeCodeMCPLeavesTheExeToItsPart(t *testing.T) {
	if (&mcpCmd{PartWatchesExe: true}).replaced("") != nil || !claudeMCP("program").PartWatchesExe {
		t.Fatal("claude-code mcp watches its own matomezu")
	}
	if (&mcpCmd{}).replaced("") == nil {
		t.Fatal("plain mcp does not watch its matomezu")
	}
}

// matomezu run には、自分の本体が入れ替わっていないときだけ、間ごとに 1 度訊き、入れ替わったと答えたら、そのあとは訊かずに真。run の中でなければ訊かない
func TestReplacedOrRunAsksTheRunOncePerGap(t *testing.T) {
	t.Parallel()
	at := time.Unix(1000, 0)
	asks, runSays, self := 0, false, false
	replaced := replacedOrRun(func() bool { return self }, "s", func(string) bool { asks++; return runSays }, func() time.Time { return at })
	if replaced() || asks != 1 {
		t.Fatalf("first = %d asks", asks)
	}
	at = at.Add(runAskGap - time.Second)
	if replaced() || asks != 1 {
		t.Fatalf("within the gap = %d asks", asks)
	}
	at = at.Add(time.Second)
	runSays = true
	if !replaced() || asks != 2 {
		t.Fatalf("after the gap = %d asks", asks)
	}
	at = at.Add(runAskGap)
	runSays = false
	if !replaced() || asks != 2 {
		t.Fatalf("after the run said replaced = %d asks", asks)
	}

	asks = 0
	self = true
	if !replacedOrRun(func() bool { return self }, "s", func(string) bool { asks++; return false }, time.Now)() || asks != 0 {
		t.Fatalf("asked the run though this matomezu was replaced: %d", asks)
	}
	if replacedOrRun(func() bool { return false }, "", func(string) bool { asks++; return true }, time.Now)() || asks != 0 {
		t.Fatalf("asked outside a run: %d", asks)
	}
}
