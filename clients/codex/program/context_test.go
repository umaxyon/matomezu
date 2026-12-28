package program

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// 会話の記録の見本の行
const (
	messageLine = `{"timestamp":"t","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"hi"}]}}`
	countLine   = `{"timestamp":"t","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":104016241,"cached_input_tokens":102656384},"last_token_usage":{"input_tokens":237919,"cached_input_tokens":237696,"cache_write_input_tokens":0,"output_tokens":38,"total_tokens":237957},"model_context_window":475000}}}`
	laterLine   = `{"timestamp":"t","type":"event_msg","payload":{"type":"token_count","info":{"last_token_usage":{"input_tokens":20091,"cached_input_tokens":19072,"output_tokens":67,"total_tokens":20158},"model_context_window":475000}}}`
	// compactLine は、圧縮のあとに Codex が出す量の知らせ（input_tokens は 0 で、total_tokens に縮めたあとの推定）
	compactLine   = `{"timestamp":"t","type":"event_msg","payload":{"type":"token_count","info":{"last_token_usage":{"input_tokens":0,"cached_input_tokens":0,"output_tokens":0,"total_tokens":31000},"model_context_window":475000}}}`
	noWindowLine  = `{"timestamp":"t","type":"event_msg","payload":{"type":"token_count","info":{"last_token_usage":{"input_tokens":5,"total_tokens":5}}}}`
	noInfoLine    = `{"timestamp":"t","type":"event_msg","payload":{"type":"token_count"}}`
	nullInfoLine  = `{"timestamp":"t","type":"event_msg","payload":{"type":"token_count","info":null,"rate_limits":{}}}`
	compactedLine = `{"timestamp":"t","type":"compacted","payload":{"message":"","replacement_history":[]}}`
	// outputLine は、ツールの結果の文の中に、量の知らせと圧縮の印と同じ文字を持つ行
	outputLine = `{"timestamp":"t","type":"response_item","payload":{"type":"custom_tool_call_output","output":"{\"type\":\"compacted\"} token_count"}}`
)

func writeRollout(t *testing.T, text string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "rollout.jsonl")
	if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func lines(ls ...string) string { return strings.Join(ls, "\n") + "\n" }

// 今の量は、最後の量の知らせの last_token_usage の total_tokens（キャッシュの分を引かない。累積の total_token_usage ではない）、上限は model_context_window。
// info が null の知らせとツールの結果の中の文字では決めない。圧縮の印のあとは、次の知らせまで読めない。書きかけの最後の行は読まない
func TestReadContextUse(t *testing.T) {
	for name, c := range map[string]struct {
		text string
		want aiwire.ContextUse
	}{
		"plain":           {lines(messageLine, countLine, messageLine), aiwire.ContextUse{Used: 237957, AIScale: 475000}},
		"latest":          {lines(countLine, laterLine), aiwire.ContextUse{Used: 20158, AIScale: 475000}},
		"null info":       {lines(countLine, nullInfoLine), aiwire.ContextUse{Used: 237957, AIScale: 475000}},
		"tool output":     {lines(countLine, outputLine), aiwire.ContextUse{Used: 237957, AIScale: 475000}},
		"after compacted": {lines(countLine, compactedLine, messageLine), agenthook.NoContextUse},
		"count after it":  {lines(countLine, compactedLine, laterLine), aiwire.ContextUse{Used: 20158, AIScale: 475000}},
		"compact count":   {lines(countLine, compactedLine, compactLine), aiwire.ContextUse{Used: 31000, AIScale: 475000}},
		"no window":       {lines(countLine, noWindowLine), aiwire.ContextUse{Used: 5, AIScale: 250000}},
		"no info":         {lines(countLine, noInfoLine), aiwire.ContextUse{Used: 237957, AIScale: 475000}},
		"half written":    {lines(countLine) + laterLine[:60], aiwire.ContextUse{Used: 237957, AIScale: 475000}},
		"only half":       {countLine[:50], agenthook.NoContextUse},
		"no count":        {lines(messageLine), agenthook.NoContextUse},
	} {
		if got := ReadContextUse(writeRollout(t, c.text), ""); got != c.want {
			t.Errorf("%s: got %+v, want %+v", name, got, c.want)
		}
	}
	if got := ReadContextUse("", ""); got != agenthook.NoContextUse {
		t.Errorf("no transcript_path = %+v", got)
	}
	if got := ReadContextUse(filepath.Join(t.TempDir(), "none.jsonl"), ""); got != agenthook.NoContextUse {
		t.Errorf("a missing rollout = %+v", got)
	}
}

func TestCompactLimit(t *testing.T) {
	home := t.TempDir()
	rollout := writeRollout(t, lines(countLine))
	for _, c := range []struct {
		settings string
		want     int64
	}{
		{"model_auto_compact_token_limit = 180_000 # tokens", 180000},
		{"model_auto_compact_token_limit = 180000\nmodel_auto_compact_token_limit_scope='body_after_prefix'", 475000},
		{"profile='work'\nmodel_auto_compact_token_limit=80000\n[profiles.work]\nmodel_auto_compact_token_limit=99000", 99000},
		{"[profiles.other]\nmodel_auto_compact_token_limit=9000", 475000},
		{"model_auto_compact_token_limit = -1", 475000},
		{"model_auto_compact_token_limit = 600000", 475000},
		{"model_auto_compact_token_limit = broken", 475000},
	} {
		if err := os.WriteFile(filepath.Join(home, "config.toml"), []byte(c.settings), 0600); err != nil {
			t.Fatal(err)
		}
		if got := ReadContextUse(rollout, home); got.AIScale != c.want || got.Used != 237957 {
			t.Errorf("%s: %+v", c.settings, got)
		}
	}
}
