package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agenthook"
	claudeprogram "github.com/umaxyon/matomezu/clients/claude-code/program"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// hookSteps は、フックが口を使った順（常駐の入口はその名前）と、常駐に送った中身
type hookSteps struct {
	steps  []string
	opened []string // 常駐を確かめて引いた入口（送ったかは問わない）
	bodies map[string]map[string]any
}

func (s *hookSteps) add(step string) { s.steps = append(s.steps, step) }

// ports は、答え replies（入口の名前 → 答えの JSON）を返す作り物の常駐を使う口
func (s *hookSteps) ports(replies map[string]string) agenthook.Ports {
	s.bodies = map[string]map[string]any{}
	answer := func(name string, body []byte) ([]byte, error) {
		s.add(name)
		var b map[string]any
		_ = json.Unmarshal(body, &b)
		s.bodies[name] = b
		return []byte(replies[name]), nil
	}
	return agenthook.Ports{
		API: func(path string) agenthook.API {
			name := path[strings.LastIndex(path, "/")+1:]
			s.opened = append(s.opened, name)
			return func(body []byte) ([]byte, error) { return answer(name, body) }
		},
		Permission: func() agenthook.PermissionWaiter {
			return func(_ context.Context, body []byte) ([]byte, error) { return answer("permission", body) }
		},
		Git:             liveGit(),
		Annotations:     func(string) string { s.add("notes"); return "a note waits" },
		RenameWorkspace: func(_, name string) { s.add("rename " + name) },
		Host:            func() string { return "42" },
	}
}

func (s *hookSteps) check(t *testing.T, want ...string) {
	t.Helper()
	if !slices.Equal(s.steps, want) {
		t.Errorf("steps %q\nwant  %q", s.steps, want)
	}
}

// aHook は、JSON in をフックの入力として読んだ物
func aHook(in string) agenthook.Input { return agenthook.ReadInput(strings.NewReader(in)) }

func fakeClaudeHooks(t *testing.T, replies map[string]string) (claudeHooks, *hookSteps) {
	t.Setenv("CLAUDE_CONFIG_DIR", t.TempDir())
	s := &hookSteps{}
	return claudeHooks{Ports: s.ports(replies), pane: func(agenthook.Input) { s.add("pane") }}, s
}

// Claude Code のターンの終わり: 作業名・モデル・コンテキストの量の順に伝えてから、続けさせるかを訊く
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

// Claude Code の会話のコンパクトのあとの始まりは、モデルとコンテキストの量を伝えてから、参加を伝える文を渡し直す
func TestClaudeStartAfterCompact(t *testing.T) {
	h, s := fakeClaudeHooks(t, map[string]string{"compacted": `{"text":"you joined"}`})
	var out bytes.Buffer
	h.model(&out, aHook(`{"session_id":"S","hook_event_name":"SessionStart","source":"compact","model":"m"}`))
	s.check(t, "model", "context-use", "compacted")
	if !strings.Contains(out.String(), "you joined") {
		t.Errorf("answer: %q", out.String())
	}
}

// Claude Code のターンの始まりは、裏の知らせで始まったかを、フックの入力から見分けて伝える
func TestClaudeTalkTellsWhetherTheTurnWasWoken(t *testing.T) {
	for prompt, want := range map[string]bool{"<task-notification>\n<summary>Monitor event: \"matomezu\"</summary>\n</task-notification>": true, "hi": false} {
		h, s := fakeClaudeHooks(t, nil)
		h.talk(io.Discard, agenthook.Input{SessionID: "S", Prompt: prompt}, nil, agenthook.UpdateReport{}, nil)
		if got := s.bodies["talked"]["woken"]; got != want {
			t.Errorf("%q: woken = %v", prompt, got)
		}
	}
}

// サブエージェントのターンの始まりは、常駐に伝えない
func TestTalkOfASubagentTellsNobody(t *testing.T) {
	const in = `{"session_id":"S","agent_id":"C","hook_event_name":"UserPromptSubmit","prompt":"hi"}`
	claude, s := fakeClaudeHooks(t, nil)
	claude.talk(&bytes.Buffer{}, aHook(in), nil, agenthook.UpdateReport{}, nil)
	s.check(t)
}

// 編集のフックは、編集した worktree を伝え、答えの文をその AI の形で渡す
func TestEditHooks(t *testing.T) {
	dir := t.TempDir()
	if out, err := exec.Command("git", "init", "-q", dir).CombinedOutput(); err != nil {
		t.Fatalf("git init: %v %s", err, out)
	}
	file := filepath.Join(dir, "a.txt")
	input := func(event, tool string, args map[string]any) agenthook.Input {
		b, _ := json.Marshal(map[string]any{"session_id": "S", "cwd": dir, "hook_event_name": event, "tool_name": tool, "tool_input": args, "paths": []string{file}})
		return aHook(string(b))
	}
	replies := map[string]string{"worktree-edit": `{"notice":"someone is here"}`}
	var out bytes.Buffer
	claude, s := fakeClaudeHooks(t, replies)
	claude.edit(&out, input("PreToolUse", "Edit", map[string]any{"file_path": file}))
	s.check(t, "worktree-edit")
	s = &hookSteps{}
	stdin, _ := json.Marshal(map[string]any{"session_id": "S", "cwd": dir, "paths": []string{file}})
	fakeOpencodeHooks(s, replies).edit(&out, bytes.NewReader(stdin))
	s.check(t, "worktree-edit")
	if got := strings.Count(out.String(), "someone is here"); got != 2 {
		t.Errorf("answers: %q", out.String())
	}
}

// Claude Code: 内蔵ブラウザへ終わりを知らせるのは割り込みと断りで、ツールを使い終えたときは知らせない。親の会話のツールの前では常駐を確かめない
func TestClaudePaneAndAllow(t *testing.T) {
	h, s := fakeClaudeHooks(t, nil)
	h.contextUse(&bytes.Buffer{}, aHook(`{"session_id":"S","hook_event_name":"PostToolUse","tool_name":"Bash"}`))
	s.check(t, "context-use")
	h, s = fakeClaudeHooks(t, nil)
	h.contextUse(&bytes.Buffer{}, agenthook.Input{SessionID: "S", HookEventName: claudeprogram.InterruptName})
	s.check(t, "pane", "context-use")
	h, s = fakeClaudeHooks(t, nil)
	h.denied(agenthook.Input{SessionID: "S", HookEventName: claudeprogram.PermissionDeniedName, ToolUseID: "T", ToolName: "Bash"})
	s.check(t, "tool-denied", "pane")
	h, s = fakeClaudeHooks(t, nil)
	h.allow(&bytes.Buffer{}, aHook(`{"session_id":"S","tool_use_id":"T","tool_name":"mcp__plugin_matomezu_matomezu__perform"}`))
	if s.check(t); len(s.opened) != 0 {
		t.Errorf("opened %q", s.opened)
	}
}

// 常駐が立っていなくても、どのフックも落ちず、待つアノテーションの文は渡す
func TestHooksWithoutServer(t *testing.T) {
	t.Setenv("CLAUDE_CONFIG_DIR", t.TempDir())
	s := &hookSteps{}
	down := s.ports(nil)
	down.API = func(string) agenthook.API { return nil }
	down.Permission = func() agenthook.PermissionWaiter { return nil }
	claude, _ := fakeClaudeHooks(t, nil)
	claude.Ports = down
	opencode := opencodeHooks{Ports: down}
	talk := aHook(`{"session_id":"S","hook_event_name":"UserPromptSubmit","prompt":"hi"}`)
	stop := aHook(`{"session_id":"S","hook_event_name":"Stop"}`)
	ask := aHook(`{"session_id":"S","hook_event_name":"PermissionRequest","tool_name":"Bash","tool_input":{"command":"ls"}}`)
	for name, run := range map[string]func(out io.Writer){
		"claude":   func(out io.Writer) { claude.talk(out, talk, nil, agenthook.UpdateReport{}, nil) },
		"opencode": func(out io.Writer) { opencode.talk(out, talk, agenthook.Talk{}) },
	} {
		var out bytes.Buffer
		if run(&out); !strings.Contains(out.String(), "a note waits") {
			t.Errorf("%s: %q", name, out.String())
		}
	}
	var out bytes.Buffer
	claude.stop(&out, stop)
	claude.contextUse(&out, ask)
	opencode.compacted(&out, stop)
	opencode.model(stop)
	if out.Len() != 0 {
		t.Errorf("answered without a server: %q", out.String())
	}
}

// fakeOpencodeHooks は、作り物の常駐を使う口（順は s に）
func fakeOpencodeHooks(s *hookSteps, replies map[string]string) opencodeHooks {
	p := s.ports(replies)
	p.RenameWorkspace = nil
	return opencodeHooks{Ports: p}
}

// OpenCode のターンの始まりは、プラグインが渡した事を添え、プロセス id を添えない
func TestOpencodeTalk(t *testing.T) {
	s := &hookSteps{}
	var out bytes.Buffer
	c := opencodePromptCmd{Woken: true, Replaces: "OLD", Joined: joinedSplit, WatchFailed: "why"}
	hook, told := c.told(aHook(`{"session_id":"S","prompt":"hi"}`), nil)
	fakeOpencodeHooks(s, nil).talk(&out, hook, told)
	s.check(t, "notes", "talked")
	if b := s.bodies["talked"]; b["host"] != "" || b["woken"] != true || b["replaces"] != "OLD" {
		t.Errorf("talked: %v", b)
	}
	if !told.JoinedApart || !strings.Contains(told.WakesStopped, "why") {
		t.Errorf("told: %v %q", told.JoinedApart, told.WakesStopped)
	}
	if !strings.Contains(out.String(), "a note waits") {
		t.Errorf("answer: %q", out.String())
	}
}

// OpenCode のプラグインが渡すコンテキストの量とモデルを、会話の id で知らせる
func TestOpencodeUseAndModel(t *testing.T) {
	s := &hookSteps{}
	h := fakeOpencodeHooks(s, nil)
	h.contextUse(strings.NewReader(`{"session_id":"S","used":10,"limit":100}`))
	h.model(aHook(`{"session_id":"S","model":"m","effort":{"level":"high"}}`))
	h.contextUse(strings.NewReader("broken"))
	s.check(t, "context-use", "model")
	if use, _ := s.bodies["context-use"]["contextUse"].(map[string]any); use["used"] != 10.0 || s.bodies["model"]["effort"] != "high" {
		t.Errorf("bodies: %v", s.bodies)
	}
}

// OpenCode の会話のコンパクトのあとは、参加を伝える文を joined で返す
func TestOpencodeCompacted(t *testing.T) {
	s := &hookSteps{}
	var out bytes.Buffer
	fakeOpencodeHooks(s, map[string]string{"compacted": `{"text":"you joined"}`}).compacted(&out, aHook(`{"session_id":"S"}`))
	s.check(t, "compacted")
	var got agenthook.TalkedSplit
	if json.Unmarshal(out.Bytes(), &got) != nil || got.Joined != "you joined" {
		t.Errorf("answer: %q", out.String())
	}
}
