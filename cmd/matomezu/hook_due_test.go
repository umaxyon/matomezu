package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// answering は、常駐の答え answer を返す hookAPI（answer が空なら届かない）
func answering(answer string) hookAPI {
	return func([]byte) ([]byte, error) {
		if answer == "" {
			return nil, errors.New("unreachable")
		}
		return []byte(answer), nil
	}
}

// 常駐の答えを、部品に出す 1 行にする。--json ならやり方と文の JSON、でなければ会話のクリアの文だけ（古い mod には会話のコンパクトを出さない）。
// mode を答えない古い常駐の文は会話のクリア。常駐に届かない・頼みが無いなら何も出さない
func TestRefreshDue(t *testing.T) {
	cases := []struct {
		name   string
		answer string
		asJSON bool
		want   string
	}{
		{"clear", `{"mode":"clear","text":"go on"}`, false, "go on\n"},
		{"clear as json", `{"mode":"clear","text":"go on"}`, true, `{"mode":"clear","text":"go on"}` + "\n"},
		{"compact", `{"mode":"compact"}`, false, ""},
		{"compact as json", `{"mode":"compact"}`, true, `{"mode":"compact","text":""}` + "\n"},
		{"an old server answers only the text", `{"text":"go on"}`, true, `{"mode":"clear","text":"go on"}` + "\n"},
		{"nothing due", `{"mode":"","text":""}`, true, ""},
		{"clear without text", `{"mode":"clear","text":""}`, true, ""},
		{"unreachable", "", true, ""},
	}
	for _, c := range cases {
		var out bytes.Buffer
		writeRefreshDue(&out, refreshDue("s1", answering(c.answer)), c.asJSON)
		if out.String() != c.want {
			t.Errorf("%s: %q, want %q", c.name, out.String(), c.want)
		}
	}
}

// 会話のコンパクトのあとの始まり（source compact）でだけ、常駐が答えた文を会話に足す答えを出す。サブエージェントの中・渡す文が無いなら何も出さない
func TestHookCompacted(t *testing.T) {
	cases := []struct {
		name   string
		hook   hookInput
		answer string
		want   bool
	}{
		{"compact", hookInput{SessionID: "s1", HookEventName: "SessionStart", Source: "compact"}, `{"text":"joined"}`, true},
		{"startup", hookInput{SessionID: "s1", HookEventName: "SessionStart", Source: "startup"}, `{"text":"joined"}`, false},
		{"subagent", hookInput{SessionID: "s1", HookEventName: "SessionStart", Source: "compact", AgentID: "a1"}, `{"text":"joined"}`, false},
		{"nothing to give", hookInput{SessionID: "s1", HookEventName: "SessionStart", Source: "compact"}, `{"text":""}`, false},
	}
	for _, c := range cases {
		var out bytes.Buffer
		hookCompacted(&out, c.hook, 0, answering(c.answer))
		if !c.want {
			if out.Len() != 0 {
				t.Errorf("%s: %q, want nothing", c.name, out.String())
			}
			continue
		}
		var got struct {
			HookSpecificOutput struct {
				HookEventName     string `json:"hookEventName"`
				AdditionalContext string `json:"additionalContext"`
			} `json:"hookSpecificOutput"`
		}
		if err := json.Unmarshal(out.Bytes(), &got); err != nil || got.HookSpecificOutput.HookEventName != "SessionStart" || got.HookSpecificOutput.AdditionalContext != "joined" {
			t.Errorf("%s: %q %v", c.name, out.String(), err)
		}
	}
}

// 話しかけのフックが名乗るやり方: --refresh の並び、無く --refreshable なら会話のクリアだけ。
// Claude Code の手の会話のコンパクトが切られていれば（環境変数か設定の env の DISABLE_COMPACT）、会話のコンパクトを外す
func TestClaudeRefreshModes(t *testing.T) {
	project := t.TempDir()
	t.Setenv("CLAUDE_PROJECT_DIR", project)
	t.Setenv("CLAUDE_CONFIG_DIR", t.TempDir())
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
	if err := os.MkdirAll(filepath.Join(project, ".claude"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(project, ".claude", "settings.json"), []byte(`{"env":{"DISABLE_COMPACT":"true"}}`), 0o644); err != nil {
		t.Fatal(err)
	}
	check("compact disabled by the settings", claudePromptCmd{Refreshable: true, Refresh: both}, []string{aiwire.RefreshClear})
}
