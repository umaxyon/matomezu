package program

import (
	"bytes"
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/clients/agentio"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

func TestPromptShown(t *testing.T) {
	const (
		rule   = "──────────────────────────────"
		voice  = "── Voice input (Alt+V to start) ──────"
		footer = "  muse-spark-1.2 · high · C:\\work · Auto-review"
	)
	for _, tc := range []struct {
		name string
		rows []string
		want bool
	}{
		{"opened", []string{"  Muse Code 1.5.5", "", voice, "❯", rule, footer, ""}, true},
		{"after a turn", []string{"❯ hello", "", "◆ reply", "", voice, "❯ ", rule, footer}, true},
		{"after a refused clear", []string{"◆ reply", "  /clear " + ClearRefused + " — press Esc to interrupt it first, then run /clear again.", voice, "❯", rule, footer}, true},
		{"draft", []string{"◆ reply", voice, "❯ half written", rule, footer}, false},
		{"draft of two lines", []string{"◆ reply", voice, "❯ half", "  written", rule, footer}, false},
		{"slash menu", []string{"◆ reply", voice, "❯ /new", "  /new  start a new session", rule, footer}, false},
		{"working", []string{"❯ hello", "◆ Working (esc to interrupt)", "", voice, "❯", rule, footer}, false},
		{"checking after a turn", []string{"◆ reply", "◆ Double checking (5s · esc to interrupt)", voice, "❯", rule, footer}, false},
		{"question", []string{"  Which?", "  ⟩ 1. A", "  Enter to select · ↑/↓ to move · Tab for an optional note · Esc to interrupt", voice, "❯", rule, footer}, false},
		{"permission", []string{"◆ Calling tools (5s · esc to interrupt)", voice, "Would you like to allow this tool action?", "⟩ 1. Yes, proceed (y)", "Change approval defaults in /permissions", rule, footer}, false},
		{"help", []string{"  enter    to submit message", "  For CLI options: muse --help", "  Esc to close"}, false},
		{"status bar settings", []string{"  Model   On", "  ↑↓ move · enter/space toggle · type to filter · esc close", footer}, false},
		{"sandbox setup", []string{"Set up the Windows sandbox", "> 1 Yes, set up the sandbox", "  2 No"}, false},
		{"empty", nil, false},
	} {
		if got := PromptShown(tc.rows); got != tc.want {
			t.Errorf("%s: %v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestWakesInRun(t *testing.T) {
	for goos, want := range map[string]bool{"windows": true, "darwin": true, "linux": false} {
		if got := wakesInRun(goos); got != want {
			t.Errorf("%s: %v, want %v", goos, got, want)
		}
	}
}

func TestResumedAndReopen(t *testing.T) {
	const id = "01a2bd3f-b27d-7363-bb5c-89445563a9f0"
	for _, tc := range []struct {
		args []string
		want string
	}{
		{[]string{"muse", "resume", id}, id},
		{[]string{"muse", "--provider", "echo", "resume", "--model", "x", id}, id},
		{[]string{"muse", "resume", "--last"}, ""},
		{[]string{"muse", id}, ""},
		{nil, ""},
	} {
		if got := Resumed(tc.args); got != tc.want {
			t.Errorf("%q: %q, want %q", tc.args, got, tc.want)
		}
	}
	if got := ReopenInRun(id); !strings.Contains(got, "matomezu run muse resume "+id) {
		t.Error(got)
	}
	if got := ReopenInRun(""); strings.Contains(got, "resume") {
		t.Error(got)
	}
}

func TestHooksTellRun(t *testing.T) {
	for _, tc := range []struct {
		name, raw, due, want, sent string
	}{
		{"start", `{"hook_event_name":"SessionStart"}`, "", agentio.RunEventSession, ""},
		{"talk", `{"hook_event_name":"UserPromptSubmit"}`, "", agentio.RunEventTurn, aiwire.TalkedPath},
		{"tool", `{"hook_event_name":"PostToolUse"}`, "", agentio.RunEventTool, aiwire.ContextUsePath},
		{"permission", `{"hook_event_name":"PermissionRequest"}`, "", agentio.RunEventAsk, aiwire.ContextUsePath},
		{"question", `{"hook_event_name":"Notification","notification_type":"question_prompt"}`, "", agentio.RunEventAsk, ""},
		{"other notification", `{"hook_event_name":"Notification","notification_type":"other"}`, "", agentio.RunEventOther, ""},
		{"compacted", `{"hook_event_name":"PostCompact"}`, "", agentio.RunEventCompacted, aiwire.CompactedPath},
		{"stop", `{"hook_event_name":"Stop"}`, "", agentio.RunEventIdle, aiwire.ContextUsePath},
		{"kept going", `{"hook_event_name":"Stop"}`, "go on", "", aiwire.ContextUsePath},
		{"reminder", `{"hook_event_name":"PostToolUse","tool_name":"submit_reminder_decision"}`, "", "", ""},
		{"observer", `{"hook_event_name":"PreLLMCall","step":0,"attempt":1}`, "", "", ""},
		{"side chat", `{"hook_event_name":"UserPromptSubmit","session_id":"side"}`, "", "", ""},
	} {
		for _, inRun := range []bool{true, false} {
			var events, paths []string
			h := Hooks{InRun: inRun, Ports: agenthook.Ports{
				Host: func() string { return "42" }, Annotations: func(string) string { return "" },
				Git: agenthook.GitPorts{
					BranchOnly: func(string) (aiwire.TurnBranch, bool) { return aiwire.TurnBranch{}, false },
					Worktree:   func(string) (aiwire.Worktree, bool) { return aiwire.Worktree{}, false },
				},
				API: func(path string) agenthook.API {
					return func([]byte) ([]byte, error) {
						paths = append(paths, path)
						if path == aiwire.HandoffDuePath {
							return json.Marshal(aiwire.HookText{Text: tc.due})
						}
						return []byte(`{}`), nil
					}
				},
			}, Run: agenthook.RunPorts{
				Notify:       func(event, _, _ string) { events = append(events, event) },
				Pending:      func() bool { return false },
				RefreshModes: func() []string { return nil },
			}}
			raw := strings.Replace(tc.raw, "{", `{"session_id":"s",`, 1)
			var out bytes.Buffer
			h.Hook("s", strings.NewReader(raw), &out, nil)
			want := []string{tc.want}
			if !inRun || tc.want == "" {
				want = nil
			}
			if !slices.Equal(events, want) {
				t.Errorf("%s (in run %v): events %q, want %q", tc.name, inRun, events, want)
			}
			if inRun && tc.sent != "" && !slices.Contains(paths, tc.sent) {
				t.Errorf("%s: sent %q, want %s", tc.name, paths, tc.sent)
			}
		}
	}
}

func TestStopAsksRunToRefresh(t *testing.T) {
	cleared := ""
	h := Hooks{InRun: true, Ports: agenthook.Ports{
		Host: func() string { return "42" },
		API: func(path string) agenthook.API {
			if path != aiwire.RefreshDuePath {
				return nil
			}
			return func([]byte) ([]byte, error) {
				return json.Marshal(aiwire.RefreshDue{Mode: aiwire.RefreshClear, Text: "next"})
			}
		},
	}, Run: agenthook.RunPorts{
		Notify: func(string, string, string) {}, Pending: func() bool { return false },
		RefreshModes: func() []string { return []string{aiwire.RefreshClear} },
		ClearThen:    func(session, text string) { cleared = session + " " + text },
	}}
	h.Hook("s", strings.NewReader(`{"session_id":"s","hook_event_name":"Stop"}`), &bytes.Buffer{}, nil)
	if cleared != "s next" {
		t.Fatalf("cleared %q", cleared)
	}
}
