package program

import (
	"bytes"
	"context"
	"encoding/json"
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

const stopInput = `{"session_id":"S","hook_event_name":"Stop","transcript_path":"/none/rollout.jsonl"}`

func fakeHooks(t *testing.T, replies map[string]string) (Hooks, *hookSteps) {
	t.Setenv("CODEX_HOME", t.TempDir())
	s := &hookSteps{}
	ports := s.ports(replies)
	ports.RenameSession = func(_, title string) { s.add("title " + title) }
	return Hooks{
		Ports: ports,
		Run: agenthook.RunPorts{
			Notify:       func(event, _, _ string) { s.add("run " + event) },
			Away:         func() bool { return true },
			Pending:      func() bool { return false },
			RefreshModes: func() []string { return []string{aiwire.RefreshClear, aiwire.RefreshCompact} },
			ClearThen:    func(_, text string) { s.add("clear then " + text) },
			Compact:      func(string) { s.add("compact") },
		},
	}, s
}

// Codex のターンの終わり: 作業名・呼び出しの結果に載せた知らせ・コンテキストの量の順に伝え、続けさせないときだけ、matomezu run に入力待ちとリフレッシュリクエストを伝える。
// 割り込まれたなら、ターンの終わりを先に伝える。割り込まれたか matomezu run が頼みを待っているなら、続けさせるかもリフレッシュリクエストも訊かない。やり方が無くても、続けさせるかは訊く
func TestStop(t *testing.T) {
	const handoff, interrupt = `{"text":"go on"}`, `{"session_id":"S","hook_event_name":"Interrupt","transcript_path":"/none/rollout.jsonl"}`
	idle := "run " + RunEventIdle
	told := []string{"work-title", "rename T", "title C", "replied-notices", "context-use"}
	for name, c := range map[string]struct {
		in, handoff, refresh string
		pending, noWay       bool
		want                 []string
	}{
		"keeps going":             {in: stopInput, handoff: handoff, want: []string{"handoff-due"}},
		"keeps going without run": {in: stopInput, handoff: handoff, noWay: true, want: []string{"handoff-due"}},
		"no way to refresh":       {in: stopInput, noWay: true, want: []string{"handoff-due", idle}},
		"nothing due":             {in: stopInput, want: []string{"handoff-due", idle, "refresh-due"}},
		"clears":                  {in: stopInput, refresh: `{"mode":"clear","text":"next"}`, want: []string{"handoff-due", idle, "refresh-due", "clear then next"}},
		"compacts":                {in: stopInput, refresh: `{"mode":"compact"}`, want: []string{"handoff-due", idle, "refresh-due", "compact"}},
		"run waits":               {in: stopInput, handoff: handoff, pending: true, want: []string{idle}},
		"interrupted":             {in: interrupt, handoff: handoff, want: []string{idle}},
	} {
		t.Run(name, func(t *testing.T) {
			h, s := fakeHooks(t, map[string]string{"work-title": `{"workTitle":"T","sessionTitle":"C"}`, "handoff-due": c.handoff, "refresh-due": c.refresh})
			h.Run.Pending = func() bool { return c.pending }
			if c.noWay {
				h.Run.RefreshModes = func() []string { return nil }
			}
			var out bytes.Buffer
			h.Stop(&out, aHook(c.in))
			want := append(slices.Clone(told), c.want...)
			if c.in == interrupt {
				// Codex は中断のフックを 1 秒で打ち切るので、ターンが終わった事を先に伝える
				want = []string{"context-use", idle, "replied-notices", "work-title", "rename T", "title C"}
			}
			s.check(t, want...)
			for _, due := range []string{"handoff-due", "refresh-due"} {
				if slices.Contains(s.opened, due) != slices.Contains(c.want, due) {
					t.Errorf("opened %q", s.opened)
				}
			}
			if keeps := strings.Contains(out.String(), "go on"); keeps != strings.HasPrefix(name, "keeps going") {
				t.Errorf("answer %q", out.String())
			}
			if b := s.bodies["context-use"]; b["event"] != aiwire.EventTurnEnded || b["checksReplies"] != true || b["host"] != "42" {
				t.Errorf("context-use %v", b)
			}
		})
	}
}

// Codex の許可の問いは、利用者が端末の前にいないときだけ待ち、答えたら、問いが出ないと matomezu run に伝える
func TestAsksForPermission(t *testing.T) {
	const in = `{"session_id":"S","hook_event_name":"PermissionRequest","tool_name":"Bash","tool_input":{"command":"ls"}}`
	asked := "run " + RunEvent(PermissionRequestName)
	h, s := fakeHooks(t, map[string]string{"permission": `{"decision":"allow"}`})
	var out bytes.Buffer
	h.ContextUse(&out, aHook(in))
	s.check(t, asked, "context-use", "permission", "run "+RunEventTool)
	if !strings.Contains(out.String(), "allow") {
		t.Errorf("answer: %q", out.String())
	}

	h, s = fakeHooks(t, nil)
	h.Run.Away = func() bool { return false }
	out.Reset()
	h.ContextUse(&out, aHook(in))
	s.check(t, asked, "context-use")
	if out.Len() != 0 {
		t.Errorf("answer at the terminal: %q", out.String())
	}
}

// Codex の会話のコンパクトのあとは済んだと伝え、サブエージェントのコンパクトでは何もしない
func TestCompacted(t *testing.T) {
	h, s := fakeHooks(t, nil)
	h.ContextUse(&bytes.Buffer{}, aHook(`{"session_id":"S","hook_event_name":"PostCompact"}`))
	s.check(t, "run "+RunEvent(PostCompactName), "context-use", "compacted")

	h, s = fakeHooks(t, nil)
	h.ContextUse(&bytes.Buffer{}, aHook(`{"session_id":"S","agent_id":"C","hook_event_name":"PostCompact"}`))
	s.check(t)
}

// Codex のターンの始まりは、matomezu run に伝えてから常駐に伝え、matomezu run ができるリフレッシュリクエストのやり方を名乗る
func TestPrompt(t *testing.T) {
	h, s := fakeHooks(t, nil)
	var out bytes.Buffer
	h.Prompt(&out, aHook(`{"session_id":"S","hook_event_name":"UserPromptSubmit","prompt":"hi"}`), nil)
	s.check(t, "run "+RunEvent("UserPromptSubmit"), "notes", "talked")
	if got, _ := json.Marshal(s.bodies["talked"]); !strings.Contains(string(got), `["clear","compact"]`) {
		t.Errorf("talked: %s", got)
	}
	if !strings.Contains(out.String(), "a note waits") {
		t.Errorf("answer: %q", out.String())
	}
}

// Codex の自動の判定が答える許可の問いは、常駐に伝えない
func TestAutoReviewedPermission(t *testing.T) {
	h, s := fakeHooks(t, nil)
	rollout := filepath.Join(t.TempDir(), "rollout.jsonl")
	line := `{"type":"turn_context","payload":{"approvals_reviewer":"auto_review"}}` + "\n"
	if err := os.WriteFile(rollout, []byte(line), 0o600); err != nil {
		t.Fatal(err)
	}
	if !AutoReviewed(rollout) {
		t.Fatal("the sample is not an auto-reviewed turn")
	}
	h.ContextUse(&bytes.Buffer{}, agenthook.Input{SessionID: "S", HookEventName: PermissionRequestName, ToolName: "Bash", TranscriptPath: rollout})
	s.check(t, "run "+RunEvent(PermissionRequestName))
}

// 許可をまとめて求めるツールの前は、問いが利用者に出るなら、許可を求めたと matomezu run と常駐に伝える。
// 問いが出ない設定のターンと、ほかのツールと、使い終えたあとでは、何も伝えない
func TestAsksForPermissions(t *testing.T) {
	asked := []string{"run " + RunEventAsk, "context-use"}
	for name, c := range map[string]struct {
		event, tool, turn string
		want              []string
	}{
		"asks":          {"PreToolUse", RequestPermissionsName, userTurnLine, asked},
		"no settings":   {"PreToolUse", RequestPermissionsName, messageLine, asked},
		"never asks":    {"PreToolUse", RequestPermissionsName, neverTurnLine, nil},
		"auto review":   {"PreToolUse", RequestPermissionsName, autoTurnLine, nil},
		"another tool":  {"PreToolUse", "Bash", userTurnLine, nil},
		"after the use": {"PostToolUse", RequestPermissionsName, userTurnLine, nil},
	} {
		t.Run(name, func(t *testing.T) {
			h, s := fakeHooks(t, nil)
			h.BeforeTool(agenthook.Input{SessionID: "S", HookEventName: c.event, ToolName: c.tool, ToolUseID: "u", TranscriptPath: writeRollout(t, lines(c.turn))})
			s.check(t, c.want...)
			if c.want == nil {
				return
			}
			if b := s.bodies["context-use"]; b["event"] != aiwire.EventPermissionAsked || b["host"] != "42" {
				t.Errorf("context-use %v", b)
			}
		})
	}
}

// 許可をまとめて求めたときの鍵は、使い終えたときの鍵と同じ（常駐が許可待ちの印を下ろせる）
func TestAskedPermissionsAreAnswered(t *testing.T) {
	h, s := fakeHooks(t, nil)
	const call = `"session_id":"S","tool_name":"request_permissions","tool_use_id":"u","tool_input":{"permissions":{"network":{"enabled":true}}}}`
	h.BeforeTool(aHook(`{"hook_event_name":"PreToolUse",` + call))
	asked := s.bodies["context-use"]["tool"]
	h.ContextUse(&bytes.Buffer{}, aHook(`{"hook_event_name":"PostToolUse",`+call))
	if used := s.bodies["context-use"]["tool"]; asked == nil || asked != used {
		t.Errorf("asked %v, used %v", asked, used)
	}
}

// サブエージェントのターンの始まりは、matomezu run にも常駐にも伝えない
func TestPromptOfASubagentTellsNobody(t *testing.T) {
	h, s := fakeHooks(t, nil)
	h.Prompt(&bytes.Buffer{}, aHook(`{"session_id":"S","agent_id":"C","hook_event_name":"UserPromptSubmit","prompt":"hi"}`), nil)
	s.check(t)
}

// ファイルを編集したあとのフックは、編集した worktree を伝え、答えの文を会話に足す
func TestEditTellsAboutTheWorktree(t *testing.T) {
	h, s := fakeHooks(t, map[string]string{"worktree-edit": `{"notice":"someone is here"}`})
	h.Git.Worktree = func(dir string) (aiwire.Worktree, bool) { return aiwire.Worktree{Local: dir}, true }
	in, _ := json.Marshal(map[string]any{
		"session_id": "S", "cwd": t.TempDir(), "hook_event_name": "PostToolUse", "tool_name": ApplyPatchName,
		"tool_input": map[string]any{"command": "*** Begin Patch\n*** Add File: a.txt\n+a\n*** End Patch"},
	})
	var out bytes.Buffer
	h.ContextUse(&out, aHook(string(in)))
	s.check(t, "run "+RunEvent("PostToolUse"), "context-use", "worktree-edit")
	if !strings.Contains(out.String(), "someone is here") {
		t.Errorf("answer: %q", out.String())
	}
}

// 常駐が立っていなくても、どのフックも落ちず、待つアノテーションの文は渡す
func TestHooksWithoutServer(t *testing.T) {
	h, _ := fakeHooks(t, nil)
	h.API = func(string) agenthook.API { return nil }
	h.Permission = func() agenthook.PermissionWaiter { return nil }
	var out bytes.Buffer
	if h.Prompt(&out, aHook(`{"session_id":"S","hook_event_name":"UserPromptSubmit","prompt":"hi"}`), nil); !strings.Contains(out.String(), "a note waits") {
		t.Errorf("talk: %q", out.String())
	}
	out.Reset()
	h.Stop(&out, aHook(stopInput))
	h.ContextUse(&out, aHook(`{"session_id":"S","hook_event_name":"PermissionRequest","tool_name":"Bash","tool_input":{"command":"ls"}}`))
	h.Model(&out, aHook(`{"session_id":"S","hook_event_name":"SessionStart","source":"compact"}`))
	if out.Len() != 0 {
		t.Errorf("answered without a server: %q", out.String())
	}
}
