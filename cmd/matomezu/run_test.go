package main

import (
	"net"
	"os"
	"slices"
	"testing"

	codexprogram "github.com/umaxyon/matomezu/clients/codex/program"
	"github.com/umaxyon/matomezu/internal/ptyhost"
)

// 親たちは近い順で、プロセス id が使い回された所で止まる
func TestAncestorPIDs(t *testing.T) {
	table := func(pid int) (procInfo, bool) {
		p, ok := map[int]procInfo{
			50: {parent: 40, started: 5},
			40: {parent: 30, started: 4},
			30: {parent: 20, started: 3},
			20: {parent: 1, started: 2},
			70: {parent: 60, started: 1},
			60: {parent: 20, started: 6}, // 子より後に起動した（id が使い回された）
		}[pid]
		return p, ok
	}
	if got := ancestorPIDs(50, table); !slices.Equal(got, []int{40, 30, 20}) {
		t.Errorf("ancestorPIDs(50) = %v", got)
	}
	if got := ancestorPIDs(70, table); len(got) != 0 {
		t.Errorf("ancestorPIDs(70) = %v, want none", got)
	}
}

// 主のソケットは、親たちのうち近い物から探す。自分の物でないフォルダ・ソケットでないファイルは使わない
func TestFindSocket(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	dir := ptyhost.SocketDir()
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	ln, err := net.Listen("unix", ptyhost.SocketPath(30))
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	if err := os.WriteFile(ptyhost.SocketPath(40), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if got := ptyhost.FindSocket([]int{40, 30, 20}); got != ptyhost.SocketPath(30) {
		t.Errorf("FindSocket = %q, want the socket of 30", got)
	}
	if got := ptyhost.FindSocket([]int{40, 20}); got != "" {
		t.Errorf("FindSocket = %q, want none", got)
	}
	if err := os.Chmod(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if got := ptyhost.FindSocket([]int{30}); got != "" {
		t.Errorf("FindSocket in a folder others can read = %q, want none", got)
	}
}

// Codex のフックの名前は、主の出来事の名前に読み替わる
func TestCodexRunEvents(t *testing.T) {
	cases := map[string]ptyhost.Event{
		"SessionStart":      ptyhost.EventSession,
		"UserPromptSubmit":  ptyhost.EventTurn,
		"PostToolUse":       ptyhost.EventTool,
		"PermissionRequest": ptyhost.EventAsk,
		"Stop":              ptyhost.EventIdle,
		"Interrupt":         ptyhost.EventIdle,
		"PostCompact":       ptyhost.EventOther,
	}
	for name, want := range cases {
		if got := ptyhost.Event(codexprogram.RunEvent(name)); got != want {
			t.Errorf("%s: %q, want %q", name, got, want)
		}
	}
}

// matomezu run codex は、利用者の引数をそのまま渡し、--no-daemon が無ければ足す
func TestCodexRunCommand(t *testing.T) {
	if got := codexprogram.RunCommand([]string{"--model", "gpt-6", "-C", "/w"}); !slices.Equal(got, []string{"codex", "--no-daemon", "--model", "gpt-6", "-C", "/w"}) {
		t.Errorf("got %q", got)
	}
	if got := codexprogram.RunCommand([]string{"--no-daemon", "resume"}); !slices.Equal(got, []string{"codex", "--no-daemon", "resume"}) {
		t.Errorf("got %q", got)
	}
}
