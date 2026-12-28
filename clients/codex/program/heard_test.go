package program

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"
)

// 会話の記録のうち、AI に渡したツールの出力に全文がある知らせだけを渡ったとする（ツールの呼び出しの結果そのものの記録・切れた文・前のターンの出力では、渡ったとしない）
func TestHeardReadsOnlyWhatTheModelWasGiven(t *testing.T) {
	rollout := filepath.Join(t.TempDir(), "rollout.jsonl")
	lines := `{"timestamp":"2026-12-15T09:00:00.000Z","type":"response_item","payload":{"type":"custom_tool_call_output","output":[{"type":"input_text","text":"matomezu: old"}]}}
{"timestamp":"2026-12-15T10:00:00.000Z","type":"event_msg","payload":{"type":"item_completed","item":{"type":"McpToolCall","result":{"content":[{"type":"text","text":"{}\nmatomezu: lost"}]}}}}
{"timestamp":"2026-12-15T10:00:01.000Z","type":"response_item","payload":{"type":"custom_tool_call_output","output":[{"type":"input_text","text":"Output:\n"},{"type":"input_text","text":"{}\nmatomezu from AI \"a\": \"plain\\nnext\""}]}}
{"timestamp":"2026-12-15T10:00:02.000Z","type":"response_item","payload":{"type":"custom_tool_call_output","output":[{"type":"input_text","text":"{\"text\":\"{}\\nmatomezu from AI \\\"a\\\": \\\"quoted\\\"\"}"}]}}
{"timestamp":"2026-12-15T10:00:03.000Z","type":"response_item","payload":{"type":"function_call_output","output":"matomezu: as a string"}}
{"timestamp":"2026-12-15T10:00:04.000Z","type":"response_item","payload":{"type":"function_call_output","output":"matomezu: cut in the mi"}}
`
	if err := os.WriteFile(rollout, []byte(lines), 0o600); err != nil {
		t.Fatal(err)
	}
	since := time.Date(2026, 12, 15, 10, 0, 0, 0, time.UTC)
	got := Heard(rollout, since, []string{"matomezu: old", "matomezu: lost", `matomezu from AI "a": "plain\nnext"`, `matomezu from AI "a": "quoted"`, "matomezu: as a string", "matomezu: cut in the middle", ""})
	if want := []bool{false, false, true, true, true, false, false}; !slices.Equal(got, want) {
		t.Fatalf("heard = %v, want %v", got, want)
	}
	if got := Heard(filepath.Join(t.TempDir(), "none"), since, []string{"x"}); got[0] {
		t.Fatal("heard without a record")
	}
}
