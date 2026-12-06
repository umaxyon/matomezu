package program

import (
	"slices"
	"testing"
)

// matomezu run codex は、利用者の引数をそのまま渡し、--no-daemon が無ければ足す
func TestCodexRunCommand(t *testing.T) {
	if got := RunCommand([]string{"--model", "gpt-6", "-C", "/w"}); !slices.Equal(got, []string{"codex", "--no-daemon", "--model", "gpt-6", "-C", "/w"}) {
		t.Errorf("got %q", got)
	}
	if got := RunCommand([]string{"--no-daemon", "resume"}); !slices.Equal(got, []string{"codex", "--no-daemon", "resume"}) {
		t.Errorf("got %q", got)
	}
}

// 割り込みは、常駐にはターンの終わりとして伝える
func TestTurnEndName(t *testing.T) {
	if got := TurnEndName("Interrupt"); got != "Stop" {
		t.Errorf("Interrupt: %q, want Stop", got)
	}
	if got := TurnEndName("Stop"); got != "Stop" {
		t.Errorf("Stop: %q", got)
	}
}
