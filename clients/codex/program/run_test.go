package program

import (
	"slices"
	"testing"
)

// matomezu run codex は、利用者の引数をそのまま渡し、--no-daemon と知らせの設定が無ければ足す
func TestCodexRunCommand(t *testing.T) {
	notices := []string{"-c", `tui.notification_condition="always"`, "-c", `tui.notification_method="osc9"`}
	cases := []struct {
		args []string
		want []string
	}{
		{[]string{"--model", "gpt-6", "-C", "/w"}, slices.Concat([]string{"codex", "--no-daemon"}, notices, []string{"--model", "gpt-6", "-C", "/w"})},
		{[]string{"--no-daemon", "resume"}, slices.Concat([]string{"codex"}, notices, []string{"--no-daemon", "resume"})},
		{
			[]string{"-c", "tui.notification_condition=unfocused", "--config=tui.notification_method=bel"},
			[]string{"codex", "--no-daemon", "-c", "tui.notification_condition=unfocused", "--config=tui.notification_method=bel"},
		},
		{
			[]string{"-ctui.notification_method=bel"},
			[]string{"codex", "--no-daemon", "-c", `tui.notification_condition="always"`, "-ctui.notification_method=bel"},
		},
	}
	for _, c := range cases {
		if got := RunCommand(c.args); !slices.Equal(got, c.want) {
			t.Errorf("%q: got %q, want %q", c.args, got, c.want)
		}
	}
}

// 許可の画面の知らせだけを、許可を求めた出来事と読む
func TestNoticeEvent(t *testing.T) {
	cases := map[string]string{
		"Approval requested: ls -la":          RunEventAsk,
		"Approval requested by matomezu":      RunEventAsk,
		"Codex wants to edit src/main.rs":     RunEventAsk,
		"Codex wants to edit 3 files":         RunEventAsk,
		"Agent turn complete":                 RunEventOther,
		"Done. Approval requested: is quoted": RunEventOther,
		"Plan mode prompt: Implement?":        RunEventOther,
	}
	for body, want := range cases {
		if got := NoticeEvent(body); got != want {
			t.Errorf("%q: %q, want %q", body, got, want)
		}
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
