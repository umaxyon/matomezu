package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agenthook"
	claudeprogram "github.com/umaxyon/matomezu/clients/claude-code/program"
	"github.com/umaxyon/matomezu/internal/mcp"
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
		claudeprogram.Hooks{ReadsOnly: mcp.ReadOnly}.Allow(&out, agenthook.ReadInput(strings.NewReader(`{"tool_name":"`+tool+`"}`)))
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
