package main

import (
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// 話しかけのフックが名乗るやり方: --refresh の並び、無く --refreshable なら会話のクリアだけ。
// Claude Code の手の会話のコンパクトが切られていれば（環境変数か設定の env の DISABLE_COMPACT）、会話のコンパクトを外す
func TestClaudeRefreshModes(t *testing.T) {
	config := t.TempDir()
	t.Setenv("CLAUDE_PROJECT_DIR", t.TempDir())
	t.Setenv("CLAUDE_CONFIG_DIR", config)
	t.Setenv("DISABLE_COMPACT", "")
	both := []string{aiwire.RefreshClear, aiwire.RefreshCompact}
	check := func(name string, c claudePromptCmd, want []string) {
		t.Helper()
		if got := c.refreshModes(); !slices.Equal(got, want) {
			t.Errorf("%s: %v, want %v", name, got, want)
		}
	}
	check("both", claudePromptCmd{Refreshable: true, Refresh: both}, both)
	check("only refreshable", claudePromptCmd{Refreshable: true}, []string{aiwire.RefreshClear})
	check("none", claudePromptCmd{}, nil)
	t.Setenv("DISABLE_COMPACT", "1")
	check("compact disabled by the environment", claudePromptCmd{Refreshable: true, Refresh: both}, []string{aiwire.RefreshClear})
	t.Setenv("DISABLE_COMPACT", "")
	if err := os.WriteFile(filepath.Join(config, "settings.json"), []byte(`{"env":{"DISABLE_COMPACT":"true"}}`), 0o644); err != nil {
		t.Fatal(err)
	}
	check("compact disabled by the settings", claudePromptCmd{Refreshable: true, Refresh: both}, []string{aiwire.RefreshClear})
}
