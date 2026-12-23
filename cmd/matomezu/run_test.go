package main

import (
	"slices"
	"testing"

	codexprogram "github.com/umaxyon/matomezu/clients/codex/program"
	"github.com/umaxyon/matomezu/internal/ptyrun"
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
	if _, whole := ancestry(50, table); !whole {
		t.Error("ancestry(50) did not reach the root")
	}
	if _, whole := ancestry(70, table); whole {
		t.Error("ancestry(70) reached the root through a reused process id")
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

// フックがたどった AI のプログラムは、matomezu run より下にあるときだけ名指す（共有の常駐の下のプロセスは名指さない）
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
