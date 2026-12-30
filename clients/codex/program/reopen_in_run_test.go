package program

import (
	"os"
	"path/filepath"
	"testing"
)

const rolloutSession = "01a2a1e0-2d46-7b90-b90b-cecd665be41f"

// codexHome は、会話 rolloutSession の記録が text の Codex の家
func codexHome(t *testing.T, text string) string {
	t.Helper()
	home := t.TempDir()
	dir := filepath.Join(home, "sessions", "2026", "12", "23")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "rollout-2026-12-23T16-49-10-"+rolloutSession+".jsonl"), []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
	return home
}

// 端末の Codex だと言うのは、会話の記録の 1 行目にそう書いてあるときだけ
func TestInTerminal(t *testing.T) {
	for _, c := range []struct {
		name, meta string
		want       bool
	}{
		{"terminal", `{"type":"session_meta","payload":{"originator":"codex-tui","source":"vscode"}}` + "\n", true},
		{"terminal, after matomezu connected first", `{"type":"session_meta","payload":{"originator":"matomezu","source":"vscode"}}` + "\n", true},
		{"desktop", `{"type":"session_meta","payload":{"originator":"Codex Desktop"}}` + "\n", false},
		{"exec", `{"type":"session_meta","payload":{"originator":"codex_exec"}}` + "\n", false},
		{"not written whole", `{"type":"session_meta","payload":{"originator":"codex-tui"`, false},
		{"another line", `{"type":"event_msg","payload":{"originator":"codex-tui"}}` + "\n", false},
	} {
		home := codexHome(t, c.meta)
		if got := InTerminal(home, rolloutSession); got != c.want {
			t.Errorf("%s: InTerminal = %v, want %v", c.name, got, c.want)
		}
		if InTerminal(home, "") || InTerminal(home, "*") || InTerminal(home, "01a2a1e0-2d46-7b90-b90b-000000000000") {
			t.Errorf("%s: InTerminal is true for a conversation without a record", c.name)
		}
	}
}

// codex exec だと言うのは、一番新しいターンを codex exec が始めたときだけ。会話を何が作ったかは見ない
func TestInExec(t *testing.T) {
	meta := func(originator string) string {
		return `{"type":"session_meta","payload":{"originator":"` + originator + `"}}` + "\n"
	}
	turn := func(trigger string) string {
		return `{"type":"event_msg","payload":{"type":"task_started","turn_attribution":{"turn_trigger":"` + trigger + `"}}}` + "\n"
	}
	for _, c := range []struct {
		name, record string
		want         bool
	}{
		{"made by codex exec", meta("codex_exec") + turn("exec"), true},
		{"resumed by codex exec", meta("codex-tui") + turn("user") + turn("exec"), true},
		{"reopened in the terminal", meta("codex_exec") + turn("exec") + turn("user"), false},
		{"no turn yet", meta("codex_exec"), false},
	} {
		home := codexHome(t, c.record)
		if got := InExec(home, rolloutSession); got != c.want {
			t.Errorf("%s: InExec = %v, want %v", c.name, got, c.want)
		}
	}
	if InExec(t.TempDir(), rolloutSession) {
		t.Error("InExec is true for a conversation without a record")
	}
}

// 会話の作業フォルダは、一番新しいターンの物（作ったときのフォルダではない。ターンが無ければ分からない）
func TestWorkDir(t *testing.T) {
	made := `{"type":"session_meta","payload":{"cwd":"/made"}}` + "\n"
	home := codexHome(t, made+`{"type":"turn_context","payload":{"cwd":"/first"}}`+"\n"+`{"type":"turn_context","payload":{"cwd":"/now"}}`+"\n"+`{"type":"event_msg","payload":{}}`+"\n")
	if got := WorkDir(home, rolloutSession); got != "/now" {
		t.Errorf("WorkDir = %q", got)
	}
	if got := WorkDir(codexHome(t, made), rolloutSession); got != "" {
		t.Errorf("WorkDir before the first turn = %q", got)
	}
	if got := WorkDir(home, ""); got != "" {
		t.Errorf("WorkDir of no conversation = %q", got)
	}
}
