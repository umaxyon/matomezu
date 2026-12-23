package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// サブエージェントが matomezu のツールを使うときだけ、呼び出しの id とサブエージェントの id を常駐に知らせる
func TestClaudeTellsASubagentsCall(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{`{"tool_name":"mcp__plugin_matomezu_matomezu__perform","tool_use_id":"T","agent_id":"C"}`, `{"toolUse":"T","subagent":"C"}`},
		{`{"tool_name":"mcp__plugin_matomezu_matomezu__perform","tool_use_id":"T"}`, ""},
		{`{"tool_name":"Bash","tool_use_id":"T","agent_id":"C"}`, ""},
	} {
		got := ""
		claudeSubagentCall(readHookInput(strings.NewReader(c.in)), func() hookAPI {
			return func(body []byte) ([]byte, error) { got = string(body); return nil, nil }
		})
		if got != c.want {
			t.Errorf("%s: told %q", c.in, got)
		}
	}
}

// 話しかけのフックは、サブエージェントの中では何もしない（親の会話に宛てた文を、サブエージェントに渡して渡し終えた事にしない）
func TestTheTurnOfASubagentIsNotTheConversations(t *testing.T) {
	t.Setenv("MATOMEZU_HOME", t.TempDir())
	stdin := os.Stdin
	t.Cleanup(func() { os.Stdin = stdin })
	for in, want := range map[string]bool{`{"session_id":"S"}`: true, `{"session_id":"S","agent_id":"C"}`: false} {
		f, err := os.Create(filepath.Join(t.TempDir(), "in"))
		if err != nil {
			t.Fatal(err)
		}
		defer f.Close()
		_, _ = f.WriteString(in)
		_, _ = f.Seek(0, 0)
		os.Stdin = f
		seen := false
		hookPrompt(promptClient{seen: func(hookInput) { seen = true }})
		if seen != want {
			t.Errorf("%s: seen = %v", in, seen)
		}
	}
}
