package main

import (
	"bytes"
	"context"
	"encoding/json"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agenthook"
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

// OpenCode の編集のフックは、編集した worktree を伝え、答えの文を返す
func TestOpencodeEdit(t *testing.T) {
	s := &hookSteps{}
	h := fakeOpencodeHooks(s, map[string]string{"worktree-edit": `{"notice":"someone is here"}`})
	h.Git.Worktree = func(dir string) (aiwire.Worktree, bool) { return aiwire.Worktree{Local: dir}, true }
	dir := t.TempDir()
	stdin, _ := json.Marshal(map[string]any{"session_id": "S", "cwd": dir, "paths": []string{filepath.Join(dir, "a.txt")}})
	var out bytes.Buffer
	h.edit(&out, bytes.NewReader(stdin))
	s.check(t, "worktree-edit")
	if !strings.Contains(out.String(), "someone is here") {
		t.Errorf("answer: %q", out.String())
	}
}

// 常駐が立っていなくても、どのフックも落ちず、待つアノテーションの文は渡す
func TestOpencodeHooksWithoutServer(t *testing.T) {
	h := fakeOpencodeHooks(&hookSteps{}, nil)
	h.API = func(string) agenthook.API { return nil }
	var out bytes.Buffer
	if h.talk(&out, aHook(`{"session_id":"S","prompt":"hi"}`), agenthook.Talk{}); !strings.Contains(out.String(), "a note waits") {
		t.Errorf("talk: %q", out.String())
	}
	out.Reset()
	in := aHook(`{"session_id":"S","model":"m"}`)
	h.compacted(&out, in)
	h.model(in)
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
