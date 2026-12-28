package agenthook

import (
	"io"
	"strings"
	"testing"
)

// 話しかけのフックは、サブエージェントの中では待つ文も常駐も使わない（親の会話に宛てた文を、サブエージェントに渡して渡し終えた事にしない）
func TestTheTurnOfASubagentIsNotTheConversations(t *testing.T) {
	for in, want := range map[string]int{`{"session_id":"S"}`: 2, `{"session_id":"S","agent_id":"C"}`: 0} {
		used := 0
		ports := Ports{
			API:         func(string) API { used++; return nil },
			Annotations: func(string) string { used++; return "" },
			Host:        func() string { return "" },
		}
		if ports.AnswerPrompt(io.Discard, ReadInput(strings.NewReader(in)), Talk{}); used != want {
			t.Errorf("%s: used %d times", in, used)
		}
	}
}
