package program

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

func update(kind string, tokens int) string {
	return fmt.Sprintf(`{"method":"session/update","params":{"update":{"sessionUpdate":%q},"_meta":{"totalTokens":%d}}}`, kind, tokens)
}

func bare(kind string) string {
	return fmt.Sprintf(`{"params":{"update":{"sessionUpdate":%q,"usage":{"totalTokens":67825},"tokens_after":13479}}}`, kind)
}

// 記録の最後の量を読む。ターンの合計・元の無い見積もり・コンパクトの前の量は、今の量として出さない
func TestReadContextUse(t *testing.T) {
	const signals = `{"contextTokensUsed":999,"contextWindowTokens":256000}`
	first := []string{bare("user_message_chunk"), update("agent_thought_chunk", 1985)}
	tool := append(first, update("tool_call", 16037), update("tool_call_update", 16040))
	for name, c := range map[string]struct {
		lines   []string
		signals string
		want    aiwire.ContextUse
	}{
		"after a tool":             {append(tool, bare("hook_execution")), signals, aiwire.ContextUse{Used: 16040, AIScale: 256000}},
		"at the end of a turn":     {append(tool, update("agent_message_chunk", 17185), bare("turn_completed")), signals, aiwire.ContextUse{Used: 17185, AIScale: 256000}},
		"in the next turn":         {append(first, bare("turn_completed"), update("agent_message_chunk", 21061)), signals, aiwire.ContextUse{Used: 21061, AIScale: 256000}},
		"only the first estimate":  {append(first, update("agent_message_chunk", 1990)), signals, agenthook.NoContextUse},
		"just compacted":           {append(tool, bare("compaction_checkpoint"), bare("auto_compact_completed")), signals, agenthook.NoContextUse},
		"estimate after compacted": {append(tool, bare("auto_compact_completed"), update("agent_thought_chunk", 2000)), signals, agenthook.NoContextUse},
		"tool after compacted":     {append(tool, bare("auto_compact_completed"), update("tool_call", 14000)), signals, aiwire.ContextUse{Used: 14000, AIScale: 256000}},
		"no limit yet":             {tool, "", agenthook.WithScale(16040, 0)},
		"broken signals":           {tool, "{", agenthook.WithScale(16040, 0)},
	} {
		t.Run(name, func(t *testing.T) {
			home := t.TempDir()
			dir := filepath.Join(home, "sessions", "%2Fwork", "S1")
			if err := os.MkdirAll(dir, 0o700); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(filepath.Join(dir, "updates.jsonl"), []byte(strings.Join(c.lines, "\n")+"\n"), 0o600); err != nil {
				t.Fatal(err)
			}
			if c.signals != "" {
				if err := os.WriteFile(filepath.Join(dir, "signals.json"), []byte(c.signals), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			if got := ReadContextUse(home, "S1"); got != c.want {
				t.Errorf("got %+v, want %+v", got, c.want)
			}
			for _, session := range []string{"", "S*", "none", "../S1"} {
				if got := ReadContextUse(home, session); got != agenthook.NoContextUse {
					t.Errorf("%q: got %+v", session, got)
				}
			}
		})
	}
}
