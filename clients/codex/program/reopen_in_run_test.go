package program

import (
	"os"
	"path/filepath"
	"testing"
)

// 端末の Codex だと言うのは、会話の記録の 1 行目にそう書いてあり、一番新しいターンが codex exec の物でないときだけ
func TestInTerminal(t *testing.T) {
	const session = "01a2a1e0-2d46-7b90-b90b-cecd665be41f"
	const tui = `{"type":"session_meta","payload":{"originator":"codex-tui"}}` + "\n"
	turn := func(trigger string) string {
		return `{"type":"event_msg","payload":{"type":"task_started","turn_attribution":{"turn_trigger":"` + trigger + `"}}}` + "\n"
	}
	for _, c := range []struct {
		name, meta string
		want       bool
	}{
		{"terminal", `{"type":"session_meta","payload":{"originator":"codex-tui","source":"vscode"}}` + "\n", true},
		{"resumed by codex exec", tui + turn("user") + turn("exec"), false},
		{"back in the terminal", tui + turn("exec") + turn("user"), true},
		{"desktop", `{"type":"session_meta","payload":{"originator":"Codex Desktop"}}` + "\n", false},
		{"exec", `{"type":"session_meta","payload":{"originator":"codex_exec"}}` + "\n", false},
		{"not written whole", `{"type":"session_meta","payload":{"originator":"codex-tui"`, false},
		{"another line", `{"type":"event_msg","payload":{"originator":"codex-tui"}}` + "\n", false},
	} {
		home := t.TempDir()
		dir := filepath.Join(home, "sessions", "2026", "12", "23")
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "rollout-2026-12-23T16-49-10-"+session+".jsonl"), []byte(c.meta), 0o600); err != nil {
			t.Fatal(err)
		}
		if got := InTerminal(home, session); got != c.want {
			t.Errorf("%s: InTerminal = %v, want %v", c.name, got, c.want)
		}
		if InTerminal(home, "") || InTerminal(home, "*") || InTerminal(home, "01a2a1e0-2d46-7b90-b90b-000000000000") {
			t.Errorf("%s: InTerminal is true for a conversation without a record", c.name)
		}
	}
}
