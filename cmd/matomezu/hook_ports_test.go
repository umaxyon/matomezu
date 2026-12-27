package main

import (
	"bytes"
	"context"
	"encoding/json"
	"slices"
	"strings"
	"testing"

	codexprogram "github.com/umaxyon/matomezu/clients/codex/program"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// hookSteps は、フックが口を使った順（常駐の入口はその名前）と、常駐に送った中身
type hookSteps struct {
	steps  []string
	bodies map[string]map[string]any
}

func (s *hookSteps) add(step string) { s.steps = append(s.steps, step) }

// ports は、答え replies（入口の名前 → 答えの JSON）を返す作り物の常駐を使う口
func (s *hookSteps) ports(replies map[string]string) hookPorts {
	s.bodies = map[string]map[string]any{}
	answer := func(name string, body []byte) ([]byte, error) {
		s.add(name)
		var b map[string]any
		_ = json.Unmarshal(body, &b)
		s.bodies[name] = b
		return []byte(replies[name]), nil
	}
	return hookPorts{
		api: func(path string) hookAPI {
			return func(body []byte) ([]byte, error) { return answer(path[strings.LastIndex(path, "/")+1:], body) }
		},
		permission: func() permissionWaiter {
			return func(_ context.Context, body []byte) ([]byte, error) { return answer("permission", body) }
		},
		notes: func(string) string { s.add("notes"); return "a note waits" },
		ren:   func(_, name string) { s.add("rename " + name) },
		host:  func() string { return "42" },
	}
}

func (s *hookSteps) check(t *testing.T, want ...string) {
	t.Helper()
	if !slices.Equal(s.steps, want) {
		t.Errorf("steps %q\nwant  %q", s.steps, want)
	}
}

// aHook は、JSON in をフックの入力として読んだ物
func aHook(in string) hookInput { return readHookInput(strings.NewReader(in)) }

func fakeClaudeHooks(t *testing.T, replies map[string]string) (claudeHooks, *hookSteps) {
	t.Setenv("CLAUDE_CONFIG_DIR", t.TempDir())
	s := &hookSteps{}
	return claudeHooks{hookPorts: s.ports(replies), pane: func(hookInput) { s.add("pane") }}, s
}

func fakeCodexHooks(t *testing.T, replies map[string]string) (codexHooks, *hookSteps) {
	t.Setenv("CODEX_HOME", t.TempDir())
	s := &hookSteps{}
	return codexHooks{
		hookPorts:     s.ports(replies),
		renameSession: func(_, title string) { s.add("title " + title) },
		notify:        func(event, _, _ string) { s.add("run " + event) },
		away:          func() bool { return true },
		refresh:       []string{aiwire.RefreshClear, aiwire.RefreshCompact},
		clearThen:     func(_, text string) { s.add("clear then " + text) },
		compact:       func(string) { s.add("compact") },
	}, s
}

// Claude Code のターンの終わり: 作業名・モデル・量の順に伝えてから、続けさせるかを訊く
func TestClaudeStop(t *testing.T) {
	h, s := fakeClaudeHooks(t, map[string]string{"work-title": `{"workTitle":"T"}`, "handoff-due": `{"text":"go on"}`})
	var out bytes.Buffer
	h.stop(&out, aHook(`{"session_id":"S","hook_event_name":"Stop","model":"m","effort":{"level":"high"}}`))
	s.check(t, "pane", "work-title", "rename T", "model", "context-use", "handoff-due")
	if b := s.bodies["context-use"]; b["event"] != aiwire.EventTurnEnded || b["host"] != "42" || b["effort"] != "high" {
		t.Errorf("context-use: %v", b)
	}
	if s.bodies["model"]["effort"] != "high" {
		t.Errorf("model: %v", s.bodies["model"])
	}
	if !strings.Contains(out.String(), `"block"`) || !strings.Contains(out.String(), "go on") {
		t.Errorf("answer: %q", out.String())
	}
}

// Claude Code の許可の問いは、伝えてから待ち、画面の答えを返す
func TestClaudeAsksForPermission(t *testing.T) {
	h, s := fakeClaudeHooks(t, map[string]string{"permission": `{"decision":"allow"}`})
	var out bytes.Buffer
	h.contextUse(&out, aHook(`{"session_id":"S","hook_event_name":"PermissionRequest","tool_name":"Bash","tool_input":{"command":"ls"}}`))
	s.check(t, "context-use", "permission")
	if !strings.Contains(out.String(), "allow") {
		t.Errorf("answer: %q", out.String())
	}
}

// Claude Code の会話のコンパクトのあとの始まりは、モデルと量を伝えてから、参加を伝える文を渡し直す
func TestClaudeStartAfterCompact(t *testing.T) {
	h, s := fakeClaudeHooks(t, map[string]string{"compacted": `{"text":"you joined"}`})
	var out bytes.Buffer
	h.model(&out, aHook(`{"session_id":"S","hook_event_name":"SessionStart","source":"compact","model":"m"}`))
	s.check(t, "model", "context-use", "compacted")
	if !strings.Contains(out.String(), "you joined") {
		t.Errorf("answer: %q", out.String())
	}
}

const codexStop = `{"session_id":"S","hook_event_name":"Stop","transcript_path":"/none/rollout.jsonl"}`

// Codex のターンの終わり: 作業名・呼び出しの結果に載せた知らせ・量の順に伝え、続けさせないときだけ、matomezu run に入力待ちとリフレッシュを伝える
func TestCodexStop(t *testing.T) {
	idle := "run " + codexprogram.RunEventIdle
	told := []string{"work-title", "rename T", "title C", "replied-notices", "context-use"}
	for name, c := range map[string]struct {
		handoff, refresh string
		pending          bool
		in               string
		want             []string
	}{
		"keeps going": {handoff: `{"text":"go on"}`, in: codexStop, want: []string{"handoff-due"}},
		"clears":      {refresh: `{"mode":"clear","text":"next"}`, in: codexStop, want: []string{"handoff-due", idle, "refresh-due", "clear then next"}},
		"compacts":    {refresh: `{"mode":"compact"}`, in: codexStop, want: []string{"handoff-due", idle, "refresh-due", "compact"}},
		"run waits":   {handoff: `{"text":"go on"}`, pending: true, in: codexStop, want: []string{idle}},
		"interrupted": {handoff: `{"text":"go on"}`, in: strings.Replace(codexStop, "Stop", "Interrupt", 1), want: []string{idle}},
	} {
		h, s := fakeCodexHooks(t, map[string]string{"work-title": `{"workTitle":"T","sessionTitle":"C"}`, "handoff-due": c.handoff, "refresh-due": c.refresh})
		h.pending = c.pending
		out := h.stop(aHook(c.in))
		t.Run(name, func(t *testing.T) { s.check(t, append(slices.Clone(told), c.want...)...) })
		if keeps := strings.Contains(string(out), "go on"); keeps != (name == "keeps going") {
			t.Errorf("%s: answer %q", name, out)
		}
		if b := s.bodies["context-use"]; b["event"] != aiwire.EventTurnEnded || b["checksReplies"] != true || b["host"] != "42" {
			t.Errorf("%s: context-use %v", name, b)
		}
	}
}

// Codex の許可の問いは、利用者が端末の前にいないときだけ待ち、答えたら、問いが出ないと matomezu run に伝える
func TestCodexAsksForPermission(t *testing.T) {
	const in = `{"session_id":"S","hook_event_name":"PermissionRequest","tool_name":"Bash","tool_input":{"command":"ls"}}`
	asked := "run " + codexprogram.RunEvent(codexprogram.PermissionRequestName)
	h, s := fakeCodexHooks(t, map[string]string{"permission": `{"decision":"allow"}`})
	var out bytes.Buffer
	h.contextUse(&out, aHook(in))
	s.check(t, asked, "context-use", "permission", "run "+codexprogram.RunEventTool)
	if !strings.Contains(out.String(), "allow") {
		t.Errorf("answer: %q", out.String())
	}

	h, s = fakeCodexHooks(t, nil)
	h.away = func() bool { return false }
	out.Reset()
	h.contextUse(&out, aHook(in))
	s.check(t, asked, "context-use")
	if out.Len() != 0 {
		t.Errorf("answer at the terminal: %q", out.String())
	}
}

// Codex の会話のコンパクトのあとは済んだと伝え、サブエージェントのコンパクトでは何もしない
func TestCodexCompacted(t *testing.T) {
	h, s := fakeCodexHooks(t, nil)
	h.contextUse(&bytes.Buffer{}, aHook(`{"session_id":"S","hook_event_name":"PostCompact"}`))
	s.check(t, "run "+codexprogram.RunEvent(codexprogram.PostCompactName), "context-use", "compacted")

	h, s = fakeCodexHooks(t, nil)
	h.contextUse(&bytes.Buffer{}, aHook(`{"session_id":"S","agent_id":"C","hook_event_name":"PostCompact"}`))
	s.check(t)
}

// Codex のターンの始まりは、matomezu run に伝えてから常駐に伝え、matomezu run ができるリフレッシュのやり方を名乗る
func TestCodexTalk(t *testing.T) {
	h, s := fakeCodexHooks(t, nil)
	var out bytes.Buffer
	h.talk(&out, aHook(`{"session_id":"S","hook_event_name":"UserPromptSubmit","prompt":"hi"}`), nil)
	s.check(t, "run "+codexprogram.RunEvent("UserPromptSubmit"), "notes", "talked")
	if got, _ := json.Marshal(s.bodies["talked"]); !strings.Contains(string(got), `["clear","compact"]`) {
		t.Errorf("talked: %s", got)
	}
	if !strings.Contains(out.String(), "a note waits") {
		t.Errorf("answer: %q", out.String())
	}
}

// OpenCode のターンの始まりは、プラグインが渡した事を添え、プロセス id を添えない
func TestOpencodeTalk(t *testing.T) {
	s := &hookSteps{}
	h := opencodeHooks{s.ports(nil)}
	var out bytes.Buffer
	h.talk(&out, aHook(`{"session_id":"S","prompt":"hi"}`), opencodePromptCmd{Woken: true, Replaces: "OLD"}, nil)
	s.check(t, "notes", "talked")
	b := s.bodies["talked"]
	if b["host"] != "" || b["woken"] != true || b["replaces"] != "OLD" {
		t.Errorf("talked: %v", b)
	}
	if !strings.Contains(out.String(), "a note waits") {
		t.Errorf("answer: %q", out.String())
	}
}

// OpenCode の会話のコンパクトのあとは、参加を伝える文を joined で返す
func TestOpencodeCompacted(t *testing.T) {
	s := &hookSteps{}
	var out bytes.Buffer
	opencodeHooks{s.ports(map[string]string{"compacted": `{"text":"you joined"}`})}.compacted(&out, aHook(`{"session_id":"S"}`))
	s.check(t, "compacted")
	var got talkedSplit
	if json.Unmarshal(out.Bytes(), &got) != nil || got.Joined != "you joined" {
		t.Errorf("answer: %q", out.String())
	}
}
