package program

import (
	"strings"
	"testing"
)

// 会話の記録の、ターンの設定の見本の行（Codex 0.177.4 の記録から、読まない所を除いた物）
const (
	autoTurnLine = `{"timestamp":"t","type":"turn_context","payload":{"turn_id":"x","approval_policy":"never","approvals_reviewer":"auto_review"}}`
	userTurnLine = `{"timestamp":"t","type":"turn_context","payload":{"turn_id":"y","approval_policy":"on-request","approvals_reviewer":"user"}}`
	// neverTurnLine・granularTurnLine は、許可をまとめて求めても問いが出ないターン（Codex 0.180.0 の記録から、読まない所を除いた物）
	neverTurnLine    = `{"timestamp":"t","type":"turn_context","payload":{"turn_id":"z","approval_policy":"never","approvals_reviewer":"user"}}`
	granularTurnLine = `{"timestamp":"t","type":"turn_context","payload":{"turn_id":"z","approval_policy":{"granular":{"sandbox_approval":true,"request_permissions":false}},"approvals_reviewer":"user","effort":"low"}}`
	// toolTurnLine は、ツールの結果の文の中に、ターンの設定と同じ文字を持つ行
	toolTurnLine = `{"timestamp":"t","type":"response_item","payload":{"type":"custom_tool_call_output","output":"turn_context approvals_reviewer auto_review"}}`
)

// 許可の問いに答えるのが誰かは、最後のターンの設定の approvals_reviewer で決める（ツールの結果の中の文字では決めない）。
// 設定が無い・記録が無いなら、利用者が答えると見る
func TestAutoReviewed(t *testing.T) {
	cases := []struct {
		name string
		text string
		want bool
	}{
		{"auto review", lines(autoTurnLine, messageLine), true},
		{"the user answers", lines(userTurnLine, messageLine), false},
		{"the last turn decides", lines(autoTurnLine, userTurnLine), false},
		{"the last turn decides the other way", lines(userTurnLine, autoTurnLine, countLine), true},
		{"words in a tool's output", lines(userTurnLine, toolTurnLine), false},
		{"no turn context", lines(messageLine), false},
	}
	for _, c := range cases {
		if got := AutoReviewed(writeRollout(t, c.text)); got != c.want {
			t.Errorf("%s: got %v, want %v", c.name, got, c.want)
		}
	}
	if AutoReviewed("") || AutoReviewed("/no/such/rollout.jsonl") {
		t.Error("a missing rollout is read as auto review")
	}
}

// effort は最後のターンの設定から読む。effort の無いターンなら空、設定が無い・記録が無いなら読めない
func TestEffort(t *testing.T) {
	const low = `{"timestamp":"t","type":"turn_context","payload":{"model":"gpt-6.3-astra","effort":"low"}}`
	const medium = `{"timestamp":"t","type":"turn_context","payload":{"model":"gpt-6.3-astra","effort":"medium"}}`
	if got := Effort(writeRollout(t, lines(low, medium, countLine))); got == nil || *got != "medium" {
		t.Errorf("the last turn: %v", got)
	}
	if got := Effort(writeRollout(t, lines(userTurnLine))); got == nil || *got != "" {
		t.Errorf("a turn with no effort: %v", got)
	}
	if Effort(writeRollout(t, lines(messageLine))) != nil || Effort("") != nil {
		t.Error("read an effort without the settings of a turn")
	}
}

// 許可をまとめて求めた問いは、利用者に聞かない設定と自動の判定のターンでだけ出ない。読めない設定なら、出ると見る
func TestAsksPermissions(t *testing.T) {
	for name, c := range map[string]struct {
		line string
		want bool
	}{
		"on request":      {userTurnLine, true},
		"never":           {neverTurnLine, false},
		"granular off":    {granularTurnLine, false},
		"granular on":     {strings.Replace(granularTurnLine, `"request_permissions":false`, `"request_permissions":true`, 1), true},
		"auto review":     {autoTurnLine, false},
		"unknown policy":  {strings.Replace(neverTurnLine, `"never"`, `["new"]`, 1), true},
		"no turn context": {messageLine, true},
	} {
		if got := asksPermissions(writeRollout(t, lines(c.line))); got != c.want {
			t.Errorf("%s: got %v, want %v", name, got, c.want)
		}
	}
}

// 許可の設定が文字列でないターンでも、ほかの設定は読める
func TestGranularPolicyKeepsOtherSettings(t *testing.T) {
	if got := Effort(writeRollout(t, lines(granularTurnLine))); got == nil || *got != "low" {
		t.Errorf("effort %v", got)
	}
	auto := strings.Replace(granularTurnLine, `"approvals_reviewer":"user"`, `"approvals_reviewer":"auto_review"`, 1)
	if !AutoReviewed(writeRollout(t, lines(auto))) {
		t.Error("the reviewer was not read")
	}
}
