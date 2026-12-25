package main

import (
	"io"
	"strings"
	"testing"
)

// 親のどれかが AI のプログラムなら、間に何があっても利用者が打った物としない
func TestUnderAIProgram(t *testing.T) {
	t.Parallel()
	// line は、根の側から並べた名前の列の下に matomezu を置いた表と、その matomezu の id
	line := func(names ...string) (tree, int) {
		all := tree{}
		for i, name := range append(names, "matomezu") {
			parent := 9 + i
			if i == 0 {
				parent = 1
			}
			all[10+i] = procInfo{parent: parent, name: name, started: int64(i)}
		}
		return all, 10 + len(names)
	}
	deep := make([]string, maxAncestry+1)
	for i := range deep {
		deep[i] = "bash"
	}
	for _, c := range []struct {
		name  string
		names []string
		want  bool
	}{
		{"利用者のシェル", []string{"systemd", "bash"}, false},
		{"利用者の端末のほかのプログラム", []string{"tmux: server", "zsh", "make"}, false},
		{"AI のシェル", []string{"bash", "claude", "bash"}, true},
		{"間に知らないプログラム", []string{"codex", "bash", "other", "sh"}, true},
		{"間に OS のプロセスと同じ名前", []string{"claude.exe", "explorer.exe", "cmd.exe"}, true},
		{"Windows の名前", []string{"Claude.exe", "powershell.exe"}, true},
		{"Grok の実行ファイルの名前", []string{"agent-host-2.0.25-linux-x86_64", "bash"}, true},
		{"段の上限", deep, true},
	} {
		all, self := line(c.names...)
		if got := underAIProgram(self, all.table, isAIProcess); got != c.want {
			t.Errorf("%s: %v, want %v", c.name, got, c.want)
		}
	}
	// Windows のふだんの端末は、親の列が根まで続かない
	all, self := line("explorer.exe", "pwsh.exe")
	delete(all, 10)
	if underAIProgram(self, all.table, isAIProcess) {
		t.Error("the user's own terminal counted as an AI program")
	}
	if !underAIProgram(self, tree{}.table, isAIProcess) {
		t.Error("passed without reading any process")
	}
}

// Enter だけの答えは、訊く側が決める。答えの行が終わる前に入力が終わったら、いいえ
func TestAsk(t *testing.T) {
	t.Parallel()
	for _, enter := range []bool{true, false} {
		for in, want := range map[string]bool{"\n": enter, "y\n": true, "YES\n": true, "n\n": false, "": false, "y": false} {
			term := terminalIO{on: func() bool { return true }, in: strings.NewReader(in), out: io.Discard}
			if got := term.ask("ok? ", enter); got != want {
				t.Errorf("ask(enter %v) with %q = %v, want %v", enter, in, got, want)
			}
		}
	}
}
