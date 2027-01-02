package main

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	codexprogram "github.com/umaxyon/matomezu/clients/codex/program"
	grokprogram "github.com/umaxyon/matomezu/clients/grok/program"
	"github.com/umaxyon/matomezu/internal/ptyrun"
)

// いつもの家に本体があっても、開く家に登録だけがあるなら疑似端末を開く前に止める
func TestCodexRunMissingPlugin(t *testing.T) {
	base := t.TempDir()
	t.Setenv("HOME", base)
	t.Setenv("USERPROFILE", base)
	dir := filepath.Join(base, ".codex", "plugins", "cache", "matomezu", "matomezu", "1")
	if err := os.MkdirAll(filepath.Join(dir, ".codex-plugin"), 0o700); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{".codex-plugin/plugin.json", ".mcp.json"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("{}"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	t.Setenv("PATH", "")
	if err := os.WriteFile(filepath.Join(home, "config.toml"), []byte("[plugins.\"matomezu@matomezu\"]\nenabled = true\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	err := (runCmd{Program: "codex"}).Run()
	if err == nil || !strings.Contains(err.Error(), home) || !strings.Contains(err.Error(), "matomezu plugin install codex") {
		t.Fatalf("got %v, want the selected home and install command", err)
	}
}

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
	if _, whole, _ := ancestry(50, table); !whole {
		t.Error("ancestry(50) did not reach the root")
	}
	if _, whole, _ := ancestry(70, table); whole {
		t.Error("ancestry(70) reached the root through a reused process id")
	}
}

// もう居ない親は、根とみなす OS でだけ根になり、id も列に入る。プロセスを引けないときは、根までたどれたとしない
func TestRootLine(t *testing.T) {
	table := func(pid int) (procInfo, bool) {
		p, ok := map[int]procInfo{
			50: {parent: 40, started: 5},
			40: {parent: 30, started: 4}, // 30 はもう居ない
			70: {parent: 60, started: 1},
			60: {parent: 1, started: 6}, // 使い回された id
		}[pid]
		return p, ok
	}
	cases := []struct {
		name       string
		self       int
		goneIsRoot bool
		pids       []int
		whole      bool
	}{
		{"gone parent", 50, true, []int{40, 30}, true},
		{"gone parent where it is not the root", 50, false, []int{40}, false},
		{"reused parent id", 70, true, []int{60}, true},
		{"unreadable", 99, true, nil, false},
	}
	for _, c := range cases {
		if pids, whole := rootLine(c.self, table, c.goneIsRoot); !slices.Equal(pids, c.pids) || whole != c.whole {
			t.Errorf("%s: rootLine = %v, %v, want %v, %v", c.name, pids, whole, c.pids, c.whole)
		}
	}
	if got := ancestorPIDs(50, table); !slices.Equal(got, []int{40}) {
		t.Errorf("ancestorPIDs(50) = %v, want the gone parent left out", got)
	}
}

// Codex のフックの名前は、matomezu run の出来事の名前に読み替わる
func TestCodexRunEvents(t *testing.T) {
	cases := map[string]ptyrun.Event{
		"SessionStart":      ptyrun.EventSession,
		"UserPromptSubmit":  ptyrun.EventTurn,
		"PostToolUse":       ptyrun.EventTool,
		"PermissionRequest": ptyrun.EventAsk,
		"Stop":              ptyrun.EventIdle,
		"Interrupt":         ptyrun.EventIdle,
		"PostCompact":       ptyrun.EventCompacted,
	}
	for name, want := range cases {
		if got := ptyrun.Event(codexprogram.RunEvent(name)); got != want {
			t.Errorf("%s: %q, want %q", name, got, want)
		}
	}
	// Esc で割り込んだ直後は、会話を空にしない
	if !codexprogram.ClearableTurnEnd("Stop") || codexprogram.ClearableTurnEnd("Interrupt") {
		t.Error("only Stop may clear the conversation")
	}
}

// Grok の会話が 2 つ以上あっても、利用者が会話を替えないコマンドを打ったあとは、前に出ている会話に打てる（権限と会話を替えるコマンドのあとは、話しかけのフックまで打たない）
func TestGrokRunKeepsTheFront(t *testing.T) {
	now := time.Now()
	for _, c := range []struct {
		line string
		want ptyrun.Verdict
	}{
		{"/compact", ptyrun.VerdictType}, {"/context", ptyrun.VerdictType}, {"/model", ptyrun.VerdictType},
		{"/resume", ptyrun.VerdictWait}, {"/fork", ptyrun.VerdictWait}, {"/always-approve", ptyrun.VerdictWait},
	} {
		g := &ptyrun.Gate{Clears: grokRun.pty.clears, Keeps: grokRun.pty.keeps, ManyConversations: grokRun.pty.many}
		g.Note(ptyrun.EventSession, "before")
		g.Note(ptyrun.EventSession, "front")
		g.Shown(ptyrun.ScreenPrompt)
		g.Keys([]byte(c.line+"\r"), now.Add(-2*ptyrun.Quiet))
		if got := g.Check("front", now); got == ptyrun.VerdictType {
			t.Errorf("%s: types before the screen is drawn again", c.line)
		}
		g.Shown(ptyrun.ScreenOther) // コンパクトの間・開いた画面
		if got := g.Check("front", now); got == ptyrun.VerdictType {
			t.Errorf("%s: types while the prompt is not shown", c.line)
		}
		if c.line == grokprogram.CompactCommand {
			g.Note(ptyrun.EventCompacted, "front")
		}
		g.Shown(ptyrun.ScreenPrompt)
		if got := g.Check("front", now); got != c.want {
			t.Errorf("%s: %s, want %s", c.line, got, c.want)
		}
	}
}

// フックがたどった AI のプログラムは、matomezu run より下にあるときだけ名指す（Codex の共有の app-server の下のプロセスは名指さない）
func TestHostBelow(t *testing.T) {
	ancestors := []int{40, 30, 20, 10}
	cases := map[string]struct{ host, socket, want string }{
		"below":            {"30", "/run/20.sock", "30"},
		"the run itself":   {"20", "/run/20.sock", ""},
		"above":            {"10", "/run/20.sock", ""},
		"not an ancestor":  {"99", "/run/20.sock", ""},
		"no host":          {"", "/run/20.sock", ""},
		"run not in chain": {"30", "/run/77.sock", ""},
	}
	for name, c := range cases {
		if got := hostBelow(c.host, c.socket, ancestors); got != c.want {
			t.Errorf("%s: %q, want %q", name, got, c.want)
		}
	}
}
