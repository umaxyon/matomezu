package agenthook

import (
	"io"
	"strings"
	"testing"
)

// 話しかけのフックは、サブエージェントの中では何もしない（親の会話に宛てた文を、サブエージェントに渡して渡し終えた事にしない）
func TestTheTurnOfASubagentIsNotTheConversations(t *testing.T) {
	ports := Ports{
		API:   func(string) API { return nil },
		Notes: func(string) string { return "" },
		Host:  func() string { return "" },
	}
	for in, want := range map[string]bool{`{"session_id":"S"}`: true, `{"session_id":"S","agent_id":"C"}`: false} {
		seen := false
		ports.Prompt(io.Discard, ReadInput(strings.NewReader(in)), PromptClient{Seen: func(Input) { seen = true }})
		if seen != want {
			t.Errorf("%s: seen = %v", in, seen)
		}
	}
}
