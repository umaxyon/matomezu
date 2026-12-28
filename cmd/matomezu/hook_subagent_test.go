package main

import (
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agenthook"
)

// サブエージェントが matomezu のツールを使うときだけ、呼び出しの id とサブエージェントの id を常駐に知らせる
func TestClaudeTellsASubagentsCall(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{`{"tool_name":"mcp__plugin_matomezu_matomezu__perform","tool_use_id":"T","agent_id":"C"}`, `{"toolUse":"T","subagent":"C"}`},
		{`{"tool_name":"mcp__plugin_matomezu_matomezu__perform","tool_use_id":"T"}`, ""},
		{`{"tool_name":"Bash","tool_use_id":"T","agent_id":"C"}`, ""},
	} {
		got := ""
		claudeSubagentCall(agenthook.ReadInput(strings.NewReader(c.in)), func() agenthook.API {
			return func(body []byte) ([]byte, error) { got = string(body); return nil, nil }
		})
		if got != c.want {
			t.Errorf("%s: told %q", c.in, got)
		}
	}
}
