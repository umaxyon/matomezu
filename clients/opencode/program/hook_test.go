package program

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// noGit は、git のリポジトリの外
var noGit = agenthook.GitPorts{
	BranchOnly: func(string) (aiwire.TurnBranch, bool) { return aiwire.TurnBranch{}, false },
	Worktree:   func(string) (aiwire.Worktree, bool) { return aiwire.Worktree{}, false },
}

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
		Git:             noGit,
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

// 編集のフックは、編集した worktree を伝え、答えの文を返す
func TestEdit(t *testing.T) {
	s := &hookSteps{}
	h := fakeHooks(s, map[string]string{"worktree-edit": `{"notice":"someone is here"}`})
	h.Git.Worktree = func(dir string) (aiwire.Worktree, bool) { return aiwire.Worktree{Local: dir}, true }
	dir := t.TempDir()
	stdin, _ := json.Marshal(map[string]any{"session_id": "S", "cwd": dir, "paths": []string{filepath.Join(dir, "a.txt")}})
	var out bytes.Buffer
	h.Edit(&out, bytes.NewReader(stdin))
	s.check(t, "worktree-edit")
	if !strings.Contains(out.String(), "someone is here") {
		t.Errorf("answer: %q", out.String())
	}
}

// 常駐が立っていなくても、どのフックも落ちず、待つアノテーションの文は渡す
func TestHooksWithoutServer(t *testing.T) {
	h := fakeHooks(&hookSteps{}, nil)
	h.API = func(string) agenthook.API { return nil }
	var out bytes.Buffer
	if h.Prompt(&out, aHook(`{"session_id":"S","prompt":"hi"}`), agenthook.Talk{}); !strings.Contains(out.String(), "a note waits") {
		t.Errorf("talk: %q", out.String())
	}
	out.Reset()
	in := aHook(`{"session_id":"S","model":"m"}`)
	h.AfterCompact(&out, in)
	h.Model(&out, in)
	if out.Len() != 0 {
		t.Errorf("answered without a server: %q", out.String())
	}
}

// fakeHooks は、作り物の常駐を使う口（順は s に）
func fakeHooks(s *hookSteps, replies map[string]string) Hooks {
	p := s.ports(replies)
	p.RenameWorkspace = nil
	return Hooks{Ports: p}
}

// ターンの始まりは、待つアノテーションを添えて伝え、プロセス id を添えない
func TestPrompt(t *testing.T) {
	s := &hookSteps{}
	var out bytes.Buffer
	in := aHook(`{"session_id":"S","prompt":"hi"}`)
	in.Woken = true
	fakeHooks(s, nil).Prompt(&out, in, agenthook.Talk{Replaces: "OLD"})
	s.check(t, "notes", "talked")
	if b := s.bodies["talked"]; b["host"] != "" || b["woken"] != true || b["replaces"] != "OLD" {
		t.Errorf("talked: %v", b)
	}
	if !strings.Contains(out.String(), "a note waits") {
		t.Errorf("answer: %q", out.String())
	}
}

// 常駐がモデルを受け取れなければ、送ったと答えない
func TestModelNotTaken(t *testing.T) {
	h := fakeHooks(&hookSteps{}, nil)
	h.API = func(string) agenthook.API {
		return func([]byte) ([]byte, error) { return nil, errors.New("down") }
	}
	var out bytes.Buffer
	h.Model(&out, aHook(`{"session_id":"S","model":"m"}`))
	if out.Len() != 0 {
		t.Errorf("answered: %q", out.String())
	}
}

// プラグインが渡すコンテキストの量とモデルを、会話の id で知らせる
func TestUseAndModel(t *testing.T) {
	s := &hookSteps{}
	h := fakeHooks(s, nil)
	h.ContextUse(strings.NewReader(`{"session_id":"S","used":10,"limit":100}`))
	var out bytes.Buffer
	h.Model(&out, aHook(`{"session_id":"S","model":"m","effort":{"level":"high"}}`))
	if out.String() != "{\"sent\":true}\n" {
		t.Errorf("model answer: %q", out.String())
	}
	h.ContextUse(strings.NewReader("broken"))
	s.check(t, "context-use", "model")
	if use, _ := s.bodies["context-use"]["contextUse"].(map[string]any); use["used"] != 10.0 || s.bodies["model"]["effort"] != "high" {
		t.Errorf("bodies: %v", s.bodies)
	}
}

// ツールの使い終わりとターンの終わりは、別に知らせている量を消さないよう、量に触れない。ターンの終わりには、フォルダの git から読んだ事を添える
func TestToolUsedAndTurnEnded(t *testing.T) {
	s := &hookSteps{}
	h := fakeHooks(s, nil)
	h.Git.Worktree = func(dir string) (aiwire.Worktree, bool) { return aiwire.Worktree{Local: dir}, true }
	h.Git.BranchOnly = func(dir string) (aiwire.TurnBranch, bool) { return aiwire.TurnBranch{Branch: dir}, true }
	sent := func(send func(agenthook.Input), in string) string {
		send(aHook(in))
		b, _ := json.Marshal(s.bodies["context-use"])
		return string(b)
	}
	for _, c := range []struct{ got, want string }{
		{sent(h.ToolUsed, `{"session_id":"S"}`), `{"event":"tool-used","host":"","hostSpace":"","sessionId":"S"}`},
		{sent(h.ToolUsed, `{"session_id":"S","agent_id":"A"}`), `{"event":"tool-used","host":"","hostSpace":"","sessionId":"S","subagent":true}`},
		{sent(h.TurnEnded, `{"session_id":"S","cwd":"/w"}`), `{"branch":{"branch":"/w","head":"","only":0},"event":"turn-ended","host":"","hostSpace":"","sessionId":"S","worktree":{"local":"/w"}}`},
	} {
		if c.got != c.want {
			t.Errorf("sent %s\nwant %s", c.got, c.want)
		}
	}
}

// 会話のコンパクトのあとは、参加を伝える文を joined で返す
func TestCompacted(t *testing.T) {
	s := &hookSteps{}
	var out bytes.Buffer
	fakeHooks(s, map[string]string{"compacted": `{"text":"you joined"}`}).AfterCompact(&out, aHook(`{"session_id":"S"}`))
	s.check(t, "compacted")
	var got agenthook.TalkedSplit
	if json.Unmarshal(out.Bytes(), &got) != nil || got.Joined != "you joined" {
		t.Errorf("answer: %q", out.String())
	}
}

// 画面に出ていない会話の集まりは、無くても空の並びで伝え、読めない入力と常駐の無いときは何もしない
func TestOffscreen(t *testing.T) {
	for _, c := range []struct {
		in, sent string // 送る中身の sessions（送らないなら空）
		server   bool
	}{
		{`{"sessions":["A","B"]}`, `["A","B"]`, true},
		{`{}`, `[]`, true},
		{`{`, "", true},
		{`{"sessions":["A"]}`, "", false},
	} {
		sent := ""
		h := Hooks{Ports: agenthook.Ports{API: func(path string) agenthook.API {
			if !c.server || path != aiwire.OffscreenPath {
				return nil
			}
			return func(body []byte) ([]byte, error) {
				var b struct {
					Host     string          `json:"host"`
					Sessions json.RawMessage `json:"sessions"`
				}
				if json.Unmarshal(body, &b) != nil || b.Host != "7" {
					t.Errorf("%s: sent %s", c.in, body)
				}
				sent = string(b.Sessions)
				return nil, nil
			}
		}}}
		h.Offscreen(strings.NewReader(c.in), "7")
		if sent != c.sent {
			t.Errorf("%s: sessions %q, want %q", c.in, sent, c.sent)
		}
	}
}
