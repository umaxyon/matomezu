package server

import (
	"net/url"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// サブエージェントが親の会話より先に呼んでも、親の会話に宛てた「参加しました」と AI 間メッセージは、親の会話にだけ 1 度渡る。
// サブエージェントの呼び出しのモデルとブランチと、そのプロセスは、親の会話の物にしない
func TestASubagentsCallLeavesTheNoticesToItsConversation(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		parent map[string]string // 親の会話の呼び出しのヘッダ
		sub    map[string]string // サブエージェントの呼び出しで足すヘッダ
		hook   string            // 先にフックが知らせる中身
	}{
		"the call names its conversation (opencode, Antigravity)": {
			map[string]string{aiwire.CallSessionHeader: "SA"}, map[string]string{aiwire.CallSubagentHeader: "C1"}, ""},
		"the call names its session, from a process of its own (Codex)": {
			map[string]string{aiwire.HostSessionHeader: "SA", aiwire.SessionPidHeader: "11", aiwire.SessionPidSpaceHeader: "x", aiwire.ModelHeader: "big", aiwire.BranchHeader: "main"},
			map[string]string{aiwire.CallSubagentHeader: "C1", aiwire.SessionPidHeader: "22", aiwire.ModelHeader: "small", aiwire.BranchHeader: "side"}, ""},
		"the hook tells the call (Claude Code)": {
			map[string]string{aiwire.HostSessionHeader: "SA"}, map[string]string{aiwire.CallToolUseHeader: "T1"}, `{"toolUse":"T1","subagent":"C1"}`},
	} {
		t.Run(name, func(t *testing.T) {
			s, hub := joinWorld(t, joinStore(t))
			id := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
			from := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
			conversationNotice(t, s.URL, "SB", from)
			call(t, "POST", s.URL+"/api/ai/message", `{"to":"ひよこ","text":"やあ"}`, map[string]string{aiwire.ParticipantHeader: from})
			if c.hook != "" {
				if got, _ := call(t, "POST", s.URL+"/"+aiwire.SubagentCallPath, c.hook, nil); strings.TrimSpace(got) != "{}" {
					t.Fatalf("subagent-call = %q", got)
				}
			}
			notice := func(more map[string]string) string {
				headers := map[string]string{aiwire.HostHeader: "100"}
				for _, m := range []map[string]string{c.parent, more} {
					for k, v := range m {
						headers[k] = v
					}
				}
				_, h := call(t, "GET", s.URL+"/api/ai/books", "", headers)
				text, _ := url.QueryUnescape(h.Get(aiwire.NoticeHeader))
				return text
			}
			// 1 つのツールの呼び出しが、常駐を何度も呼ぶことがある
			for range 2 {
				if got := notice(c.sub); got != "" {
					t.Errorf("the subagent was told: %q", got)
				}
			}
			if got := notice(map[string]string{aiwire.CallToolUseHeader: "T2"}); !strings.Contains(got, "You joined matomezu") || !strings.Contains(got, "やあ") {
				t.Errorf("the conversation was not told: %q", got)
			}
			notice(c.sub)
			hub.mu.Lock()
			n := hub.participantNotes[id]
			hub.mu.Unlock()
			if n.SessionPid != c.parent[aiwire.SessionPidHeader] || n.Model == "small" || n.Branch != c.parent[aiwire.BranchHeader] {
				t.Errorf("the subagent's process, model or branch was taken: %q, %q, %q", n.SessionPid, n.Model, n.Branch)
			}
			if got := notice(nil); got != "" {
				t.Errorf("the conversation was told again: %q", got)
			}
		})
	}
}

// 参加が外れた知らせは、会話の id を呼び出しごとに名乗らない AI のプログラム（Codex・Claude Code）でも、サブエージェントと親の会話の両方に 1 度ずつ伝える
func TestADepartureIsToldToBothWhenTheSubagentCallsFirst(t *testing.T) {
	t.Parallel()
	for name, sub := range map[string]map[string]string{
		"Codex":       {aiwire.CallSubagentHeader: "C1"},
		"Claude Code": {aiwire.CallToolUseHeader: "T1"},
	} {
		t.Run(name, func(t *testing.T) {
			s, hub := joinWorld(t, joinStore(t))
			id := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
			notice := func(more map[string]string) string {
				headers := map[string]string{aiwire.HostHeader: "100", aiwire.HostSessionHeader: "SA"}
				for k, v := range more {
					headers[k] = v
				}
				_, h := call(t, "GET", s.URL+"/api/ai/books", "", headers)
				text, _ := url.QueryUnescape(h.Get(aiwire.NoticeHeader))
				return text
			}
			notice(nil)
			hub.NoteSubagentCall(aiwire.SubagentCall{ToolUse: "T1", Subagent: "C1"})
			windowPerform(t, s.URL, "@matomezu/base:participant-remove", `{}`, id)
			for _, c := range []struct {
				who  string
				more map[string]string
			}{{"subagent", sub}, {"conversation", nil}} {
				if got := notice(c.more); got == "" {
					t.Errorf("the %s was not told", c.who)
				}
				if got := notice(c.more); got != "" {
					t.Errorf("the %s was told again: %q", c.who, got)
				}
			}
		})
	}
}

// 覚えるサブエージェントの呼び出しには上限があり、古い物から忘れる
func TestOldSubagentCallsAreForgotten(t *testing.T) {
	t.Parallel()
	h := &Hub{}
	h.NoteSubagentCall(aiwire.SubagentCall{ToolUse: "T1", Subagent: "C1"})
	if h.subagentOfCall("T1") != "C1" || h.subagentOfCall("T2") != "" || h.subagentOfCall("") != "" {
		t.Error("the subagent's call was not told from the others")
	}
	for range subagentCallsMax {
		h.NoteSubagentCall(aiwire.SubagentCall{ToolUse: "T3", Subagent: "C2"})
	}
	if h.subagentOfCall("T1") != "" || len(h.subagentCalls) != subagentCallsMax {
		t.Error("old calls were not forgotten")
	}
}
