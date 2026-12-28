package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agenthook"
)

// ツールを使う前のフック: 読むだけの matomezu の MCP 公開ツール（自分で登録した物もプラグインの物も）は聞かずに通し、変える物・画面を切り替える物・参加を頼む物・ほかのツールには何も言わない
func TestPermissionAllowsOnlyTheToolsThatRead(t *testing.T) {
	for tool, allowed := range map[string]bool{
		"mcp__matomezu__list_books":                  true,
		"mcp__plugin_matomezu_matomezu__read_page":   true,
		"mcp__plugin_matomezu_matomezu__read_folder": true,
		"mcp__plugin_matomezu_matomezu__search":      true,
		"mcp__plugin_matomezu_matomezu__perform":     false,
		"mcp__plugin_matomezu_matomezu__show":        false,
		"mcp__plugin_matomezu_matomezu__join":        false,
		"mcp__other__list_books":                     false,
		"Bash":                                       false,
		"mcp__plugin_matomezu_matomezu__":            false,
	} {
		var out bytes.Buffer
		claudePermission(&out, agenthook.ReadInput(strings.NewReader(`{"tool_name":"`+tool+`"}`)))
		if allowed != strings.Contains(out.String(), `"permissionDecision":"allow"`) {
			t.Errorf("%s: allowed = %v, out = %q", tool, allowed, out.String())
		}
		if !allowed && out.String() != "" {
			t.Errorf("%s: should say nothing, said %q", tool, out.String())
		}
	}
}

// matomezu の Claude Code の mod が、許可の問いに答えたと渡すフックの入力のイベント名は、matomezu のフックが読む名前と同じ
func TestModAnswersWithTheEventNameTheHookReads(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("..", "..", "clients", "claude-code", "hooks", "answers.ts"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(data), `export const ANSWERED_EVENT = "`+agenthook.PermissionAnsweredName+`"`) {
		t.Fatalf("answers.ts does not name %q", agenthook.PermissionAnsweredName)
	}
}

// Claude Code のツールを使い終えた・ターンが終わったフックは、入力にある今のモデルを effort と一緒に知らせる。
// ほかのフックと、サブエージェントの中のフックと、モデルの無い入力（古い Claude Code）は知らせない
func TestClaudeModelNow(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{`{"session_id":"S1","hook_event_name":"PostToolUse","model":"claude-sonnet-5-6","effort":{"level":"high"}}`, "claude-sonnet-5-6 high"},
		{`{"session_id":"S1","hook_event_name":"Stop","model":"claude-haiku-5-5"}`, "claude-haiku-5-5 "},
		{`{"session_id":"S1","hook_event_name":"PostToolUse","model":"claude-haiku-5-5","agent_id":"a1"}`, ""},
		{`{"session_id":"S1","hook_event_name":"PermissionRequest","model":"claude-sonnet-5-6"}`, ""},
		{`{"session_id":"S1","hook_event_name":"PostToolUse"}`, ""},
	} {
		hook := agenthook.ReadInput(strings.NewReader(c.in))
		hook.Effort = &hook.EffortSetting.Level
		got := ""
		api := func(b []byte) ([]byte, error) {
			var body struct{ Model, Effort string }
			err := json.Unmarshal(b, &body)
			got = body.Model + " " + body.Effort
			return []byte("{}"), err
		}
		claudeHooks{Ports: agenthook.Ports{API: func(string) agenthook.API { return api }}}.modelNow(hook)
		if got != c.want {
			t.Errorf("%s: sent %q, want %q", c.in, got, c.want)
		}
	}
}
