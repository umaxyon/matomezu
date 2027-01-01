package program

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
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

func fakeHooks(t *testing.T, replies map[string]string) (Hooks, *hookSteps) {
	t.Setenv("CLAUDE_CONFIG_DIR", t.TempDir())
	s := &hookSteps{}
	return Hooks{Ports: s.ports(replies), ReadsOnly: func(tool string) bool { return tool == "read_page" }, PaneServer: func() (*PaneServer, bool, error) { s.add("pane"); return nil, false, nil }}, s
}

// Claude Code のターンの終わり: 作業名・モデル・コンテキストの量の順に伝えてから、続けさせるかを訊く
func TestStop(t *testing.T) {
	h, s := fakeHooks(t, map[string]string{"work-title": `{"workTitle":"T"}`, "handoff-due": `{"text":"go on"}`})
	var out bytes.Buffer
	h.Stop(&out, aHook(`{"session_id":"S","hook_event_name":"Stop","model":"m","effort":{"level":"high"}}`))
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
func TestAsksForPermission(t *testing.T) {
	h, s := fakeHooks(t, map[string]string{"permission": `{"decision":"allow"}`})
	var out bytes.Buffer
	h.ContextUse(&out, aHook(`{"session_id":"S","hook_event_name":"PermissionRequest","tool_name":"Bash","tool_input":{"command":"ls"}}`))
	s.check(t, "context-use", "permission")
	if !strings.Contains(out.String(), "allow") {
		t.Errorf("answer: %q", out.String())
	}
}

// Claude Code の会話のコンパクトのあとの始まりは、モデルとコンテキストの量を伝えてから、参加を伝える文を渡し直す
func TestStartAfterCompact(t *testing.T) {
	h, s := fakeHooks(t, map[string]string{"compacted": `{"text":"you joined"}`})
	var out bytes.Buffer
	h.Model(&out, aHook(`{"session_id":"S","hook_event_name":"SessionStart","source":"compact","model":"m"}`))
	s.check(t, "model", "context-use", "compacted")
	if !strings.Contains(out.String(), "you joined") {
		t.Errorf("answer: %q", out.String())
	}
}

// Claude Code のターンの始まりは、裏の知らせで始まったかを、フックの入力から見分けて伝える
func TestPromptTellsWhetherTheTurnWasWoken(t *testing.T) {
	for prompt, want := range map[string]bool{"<task-notification>\n<summary>Monitor event: \"matomezu\"</summary>\n</task-notification>": true, "hi": false} {
		h, s := fakeHooks(t, nil)
		h.Prompt(io.Discard, agenthook.Input{SessionID: "S", Prompt: prompt}, nil, agenthook.UpdateReport{}, nil, "")
		if got := s.bodies["talked"]["woken"]; got != want {
			t.Errorf("%q: woken = %v", prompt, got)
		}
	}
}

// サブエージェントのターンの始まりは、常駐に伝えない
func TestPromptOfASubagentTellsNobody(t *testing.T) {
	const in = `{"session_id":"S","agent_id":"C","hook_event_name":"UserPromptSubmit","prompt":"hi"}`
	claude, s := fakeHooks(t, nil)
	claude.Prompt(&bytes.Buffer{}, aHook(in), nil, agenthook.UpdateReport{}, nil, "")
	s.check(t)
}

// Claude Code: 内蔵ブラウザへ終わりを知らせるのは割り込みと断りで、ツールを使い終えたときは知らせない。親の会話のツールの前では常駐を確かめない
func TestPaneAndAllow(t *testing.T) {
	h, s := fakeHooks(t, nil)
	h.ContextUse(&bytes.Buffer{}, aHook(`{"session_id":"S","hook_event_name":"PostToolUse","tool_use_id":"T","tool_name":"mcp__Claude_Browser__navigate"}`))
	s.check(t, "context-use")
	h, s = fakeHooks(t, nil)
	h.ContextUse(&bytes.Buffer{}, agenthook.Input{SessionID: "S", HookEventName: InterruptName})
	s.check(t, "pane", "context-use")
	h, s = fakeHooks(t, nil)
	h.Denied(agenthook.Input{SessionID: "S", HookEventName: PermissionDeniedName, ToolUseID: "T", ToolName: "mcp__Claude_Browser__navigate"})
	s.check(t, "tool-denied", "pane")
	h, s = fakeHooks(t, nil)
	h.Denied(agenthook.Input{SessionID: "S", HookEventName: PermissionDeniedName, ToolUseID: "T", ToolName: "Bash"})
	s.check(t, "tool-denied")
	h, s = fakeHooks(t, nil)
	h.Allow(&bytes.Buffer{}, aHook(`{"session_id":"S","tool_use_id":"T","tool_name":"mcp__plugin_matomezu_matomezu__perform"}`))
	if s.check(t); len(s.opened) != 0 {
		t.Errorf("opened %q", s.opened)
	}
}

// 自動判定の断りは、操作の中身とわけと呼び出しの id を送る。サブエージェントの中の断りは送らない
func TestTheRefusalOfAutoModeIsSent(t *testing.T) {
	var sent []aiwire.ToolDenied
	api := func(body []byte) ([]byte, error) {
		var d aiwire.ToolDenied
		if err := json.Unmarshal(body, &d); err != nil {
			t.Fatal(err)
		}
		sent = append(sent, d)
		return nil, nil
	}
	hook := agenthook.Input{SessionID: "S1", HookEventName: "PermissionDenied", ToolName: "Bash", ToolInput: json.RawMessage(`{"command":"git push"}`), ToolUseID: "t1", Reason: "[Git Push] not asked"}
	sendDenied(hook, api)
	hook.Reason = strings.Repeat("あ", agenthook.PermissionTextMax)
	sendDenied(hook, api)
	if got := sent[len(sent)-1].Reason; len(got) > agenthook.PermissionTextMax+len("…") || !strings.HasSuffix(got, "あ…") {
		t.Fatalf("the long reason has %d bytes", len(got))
	}
	sent = sent[:1]
	hook.AgentID = "sub"
	sendDenied(hook, api)
	if len(sent) != 1 || sent[0].ID != "t1" || sent[0].Reason != "[Git Push] not asked" || sent[0].Call.Text != "git push" {
		t.Fatalf("sent %+v", sent)
	}
}

// Claude Code のツールを使い終えた・ターンが終わったフックは、入力にある今のモデルを effort と一緒に知らせる。
// ほかのフックと、サブエージェントの中のフックと、モデルの無い入力（古い Claude Code）は知らせない
func TestModelNow(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{`{"session_id":"S1","hook_event_name":"PostToolUse","model":"claude-sonnet-5-6","effort":{"level":"high"}}`, "claude-sonnet-5-6 high"},
		{`{"session_id":"S1","hook_event_name":"Stop","model":"claude-haiku-5-5"}`, "claude-haiku-5-5 "},
		{`{"session_id":"S1","hook_event_name":"PostToolUse","model":"claude-haiku-5-5","agent_id":"a1"}`, ""},
		{`{"session_id":"S1","hook_event_name":"PermissionRequest","model":"claude-sonnet-5-6"}`, ""},
		{`{"session_id":"S1","hook_event_name":"PostToolUse"}`, ""},
	} {
		hook := agenthook.ReadInput(strings.NewReader(c.in))
		hook.Effort = &hook.EffortSetting.Level
		got := ""
		api := func(b []byte) ([]byte, error) {
			var body struct{ Model, Effort string }
			err := json.Unmarshal(b, &body)
			got = body.Model + " " + body.Effort
			return []byte("{}"), err
		}
		Hooks{Ports: agenthook.Ports{API: func(string) agenthook.API { return api }}}.modelNow(hook)
		if got != c.want {
			t.Errorf("%s: sent %q, want %q", c.in, got, c.want)
		}
	}
}

// 編集のフックは、編集した worktree を伝え、答えの文を会話に足す
func TestEditTellsAboutTheWorktree(t *testing.T) {
	h, s := fakeHooks(t, map[string]string{"worktree-edit": `{"notice":"someone is here"}`})
	h.Git.Worktree = func(dir string) (aiwire.Worktree, bool) { return aiwire.Worktree{Local: dir}, true }
	dir := t.TempDir()
	in, _ := json.Marshal(map[string]any{
		"session_id": "S", "cwd": dir, "hook_event_name": "PreToolUse", "tool_name": "Edit",
		"tool_input": map[string]any{"file_path": filepath.Join(dir, "a.txt")},
	})
	var out bytes.Buffer
	h.Edit(&out, aHook(string(in)))
	s.check(t, "worktree-edit")
	if !strings.Contains(out.String(), "someone is here") {
		t.Errorf("answer: %q", out.String())
	}
}

// サブエージェントが matomezu のツールを使うときだけ、呼び出しの id とサブエージェントの id を常駐に知らせる
func TestAllowTellsASubagentsCall(t *testing.T) {
	for _, c := range []struct {
		in, call string // 知らせる呼び出しとサブエージェント（知らせないなら空）
		allowed  bool
	}{
		{`{"tool_name":"mcp__plugin_matomezu_matomezu__perform","tool_use_id":"T","agent_id":"C"}`, "T C", false},
		{`{"tool_name":"mcp__plugin_matomezu_matomezu__read_page","tool_use_id":"T","agent_id":"C"}`, "T C", true},
		{`{"tool_name":"mcp__plugin_matomezu_matomezu__perform","tool_use_id":"T"}`, "", false},
		{`{"tool_name":"Bash","tool_use_id":"T","agent_id":"C"}`, "", false},
	} {
		h, s := fakeHooks(t, nil)
		var out bytes.Buffer
		h.Allow(&out, aHook(c.in))
		got := ""
		if b := s.bodies["subagent-call"]; b != nil {
			got = fmt.Sprint(b["toolUse"], " ", b["subagent"])
		}
		if allowed := strings.Contains(out.String(), `"allow"`); got != c.call || allowed != c.allowed {
			t.Errorf("%s: told %q, allowed %v", c.in, got, allowed)
		}
	}
}

// 常駐が立っていなくても、どのフックも落ちず、待つアノテーションの文は渡す
func TestHooksWithoutServer(t *testing.T) {
	h, _ := fakeHooks(t, nil)
	h.API = func(string) agenthook.API { return nil }
	h.Permission = func() agenthook.PermissionWaiter { return nil }
	var out bytes.Buffer
	if h.Prompt(&out, aHook(`{"session_id":"S","hook_event_name":"UserPromptSubmit","prompt":"hi"}`), nil, agenthook.UpdateReport{}, nil, ""); !strings.Contains(out.String(), "a note waits") {
		t.Errorf("talk: %q", out.String())
	}
	out.Reset()
	h.Stop(&out, aHook(`{"session_id":"S","hook_event_name":"Stop","model":"m"}`))
	h.ContextUse(&out, aHook(`{"session_id":"S","hook_event_name":"PermissionRequest","tool_name":"Bash","tool_input":{"command":"ls"}}`))
	h.Model(&out, aHook(`{"session_id":"S","hook_event_name":"SessionStart","source":"compact","model":"m"}`))
	h.Denied(agenthook.Input{SessionID: "S", HookEventName: PermissionDeniedName, ToolUseID: "T", ToolName: "Bash"})
	h.Allow(&out, aHook(`{"session_id":"S","tool_use_id":"T","agent_id":"C","tool_name":"mcp__plugin_matomezu_matomezu__perform"}`))
	if out.Len() != 0 {
		t.Errorf("answered without a server: %q", out.String())
	}
}

// 話しかけのフックが名乗るやり方: --refresh の並び、無く --refreshable なら会話のクリアだけ。
// Claude Code の手の会話のコンパクトが切られていれば（環境変数か設定の env の DISABLE_COMPACT）、会話のコンパクトを外す
func TestRefreshModes(t *testing.T) {
	config := t.TempDir()
	project := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", config)
	t.Setenv("DISABLE_COMPACT", "")
	both := []string{aiwire.RefreshClear, aiwire.RefreshCompact}
	check := func(name string, ways []string, refreshable bool, want []string) {
		t.Helper()
		if got := RefreshModes(ways, refreshable, project); !slices.Equal(got, want) {
			t.Errorf("%s: %v, want %v", name, got, want)
		}
	}
	check("both", both, true, both)
	check("only refreshable", nil, true, []string{aiwire.RefreshClear})
	check("none", nil, false, nil)
	t.Setenv("DISABLE_COMPACT", "1")
	check("compact disabled by the environment", both, true, []string{aiwire.RefreshClear})
	t.Setenv("DISABLE_COMPACT", "")
	if err := os.WriteFile(filepath.Join(config, "settings.json"), []byte(`{"env":{"DISABLE_COMPACT":"true"}}`), 0o644); err != nil {
		t.Fatal(err)
	}
	check("compact disabled by the settings", both, true, []string{aiwire.RefreshClear})
}

// 裏の知らせで始まったターンの入力は <task-notification> で包まれている。利用者の入力はそうでない
func TestWoken(t *testing.T) {
	if !Woken("<task-notification>\n<summary>Monitor event: \"matomezu\"</summary>\n</task-notification>") {
		t.Error("task-notification should be woken")
	}
	if Woken("こんにちは") {
		t.Error("a user's prompt should not be woken")
	}
}

// モデルの無い開き直しでも、端末の親会話だけは本体と会話を先に知らせる。
func TestModelOnResume(t *testing.T) {
	h, s := fakeHooks(t, nil)
	h.SessionEndsWithProgram = func() bool { return true }
	hook := aHook(`{"session_id":"S","hook_event_name":"SessionStart","source":"resume"}`)
	h.Model(io.Discard, hook)
	s.check(t, "opened", "context-use")
	if b := s.bodies["opened"]; b["host"] != "42" || b["hostSpace"] != agenthook.HostSpace("42") || b["endWithHost"] != true || fmt.Sprint(b["sessions"]) != "[S]" {
		t.Fatalf("opened: %v", b)
	}
	hook.AgentID = "sub"
	h.Model(io.Discard, hook)
	hook.AgentID = ""
	h.SessionEndsWithProgram = func() bool { return false }
	h.Model(io.Discard, hook)
	s.check(t, "opened", "context-use", "context-use")
}
