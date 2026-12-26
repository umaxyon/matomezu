package agentio

import "testing"

func TestPromptHintShown(t *testing.T) {
	hint := "? for shortcuts"
	cases := []struct {
		rows []string
		want bool
	}{
		{[]string{">", "─────", hint + " auto", ""}, true},
		{[]string{">", "─────", "esc to cancel"}, false},
		{[]string{"> x", "─────", "auto"}, false},
		{nil, false},
	}
	for _, c := range cases {
		if got := PromptHintShown(c.rows, hint); got != c.want {
			t.Errorf("PromptHintShown(%q) = %v, want %v", c.rows, got, c.want)
		}
	}
}
