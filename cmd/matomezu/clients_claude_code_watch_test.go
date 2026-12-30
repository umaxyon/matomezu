package main

import (
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agenthook"
	claudeprogram "github.com/umaxyon/matomezu/clients/claude-code/program"
)

// mod がフックの入力に足した訳は、AI に伝える文になる。無ければ何も伝えない
func TestClaudeWakesStopped(t *testing.T) {
	hook := agenthook.ReadInput(strings.NewReader(`{"session_id":"S","matomezu_watch_failed":"exit status 2"}`))
	if text := claudeWakesStopped(hook); !strings.Contains(text, "(exit status 2)") || !strings.HasSuffix(text, claudeprogram.WatchFailedFix) {
		t.Errorf("text %q", text)
	}
	if text := claudeWakesStopped(agenthook.Input{SessionID: "S"}); text != "" {
		t.Errorf("text %q, want none", text)
	}
}
