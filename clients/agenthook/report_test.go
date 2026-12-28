package agenthook

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/process"
)

// noGit は、git の読めない口
var noGit = GitPorts{
	BranchOnly: func(string) (aiwire.TurnBranch, bool) { return aiwire.TurnBranch{}, false },
	Worktree:   func(string) (aiwire.Worktree, bool) { return aiwire.Worktree{}, false },
}

// モデルのフックは、SessionStart の model と PostModelSwitch の to_model を、セッション id とAI のプログラムのプロセス id を添えて送る。どちらも無ければ送らない
func TestModelHookSendsTheModel(t *testing.T) {
	var sent []string
	api := func(body []byte) ([]byte, error) { sent = append(sent, string(body)); return []byte("{}"), nil }
	for _, in := range []string{
		`{"session_id":"S1","hook_event_name":"SessionStart","model":"claude-opus-5-5"}`,
		`{"session_id":"S1","hook_event_name":"PostModelSwitch","from_model":"claude-opus-5-5","to_model":"claude-sonnet-5"}`,
		`{"session_id":"S2","hook_event_name":"SessionStart","source":"clear"}`,
	} {
		hook := ReadInput(strings.NewReader(in))
		hook.Host = "100"
		SendModel(hook, api)
	}
	space, _ := json.Marshal(process.Space())
	want := []string{
		`{"host":"100","hostSpace":` + string(space) + `,"model":"claude-opus-5-5","sessionId":"S1"}`,
		`{"host":"100","hostSpace":` + string(space) + `,"model":"claude-sonnet-5","sessionId":"S1"}`,
	}
	if strings.Join(sent, "\n") != strings.Join(want, "\n") {
		t.Fatalf("sent = %v", sent)
	}
}

// コンテキストの量のフックは、読めた量と上限を、読めなければ読めないと、セッション id と AI のプログラムのプロセス id と、ツールを使い終えた・ターンが終わった印を添えて送る。
// サブエージェントの中のフックは量を読まずにツールを使い終えた・許可を求めた・許可の問いに答えた印だけを送り、セッション id の無い入力は送らない。常駐が立っていなければ何もしない。
// 許可の問いに答えた知らせ（matomezu の mod の PermissionAnswered と Interrupt）は量を読まず、mod の物はツールの鍵を添える
func TestContextUseHookSendsTheUse(t *testing.T) {
	var sent []string
	api := func(body []byte) ([]byte, error) { sent = append(sent, string(body)); return []byte("{}"), nil }
	reads := 0
	read := func(hook Input) (aiwire.ContextUse, bool) {
		reads++
		if hook.TranscriptPath == "" {
			return aiwire.ContextUse{}, false
		}
		return aiwire.ContextUse{Used: 120000, AIScale: 300000}, true
	}
	for _, in := range []string{
		`{"session_id":"S1","transcript_path":"/t/S1.jsonl","hook_event_name":"PostToolUse","tool_name":"Bash"}`,
		`{"session_id":"S1","hook_event_name":"Stop"}`,
		`{"session_id":"S1","transcript_path":"/t/S1.jsonl","hook_event_name":"PostToolUse","agent_id":"a1"}`,
		`{"session_id":"S1","transcript_path":"/t/S1.jsonl","hook_event_name":"PermissionRequest","agent_id":"a1","tool_name":"Bash"}`,
		`{"session_id":"S1","transcript_path":"/t/S1.jsonl","hook_event_name":"UserPromptSubmit","agent_id":"a1"}`,
		`{"hook_event_name":"PostToolUse","transcript_path":"/t/S1.jsonl"}`,
		`{"session_id":"S1","transcript_path":"/t/S1.jsonl","hook_event_name":"PermissionAnswered","tool_name":"Bash"}`,
		`{"session_id":"S1","transcript_path":"/t/S1.jsonl","hook_event_name":"PermissionAnswered","agent_id":"a1","tool_name":"Bash"}`,
		`{"session_id":"S1","transcript_path":"/t/S1.jsonl","hook_event_name":"Interrupt"}`,
	} {
		hook := ReadInput(strings.NewReader(in))
		hook.Host = "100"
		if hook.HookEventName == "Stop" {
			hook.LastTools = []string{"t1"}
		}
		SendContextUse(hook, read, noGit, api)
	}
	SendContextUse(Input{SessionID: "S1"}, read, noGit, nil)
	space, _ := json.Marshal(process.Space())
	bash := ToolKey(Input{ToolName: "Bash"})
	sub := ToolKey(Input{ToolName: "Bash", AgentID: "a1"})
	want := []string{
		`{"contextUse":{"used":120000,"aiScale":300000},"event":"tool-used","host":"100","hostSpace":` + string(space) + `,"sessionId":"S1","tool":"` + bash + `"}`,
		`{"contextUse":"unknown","event":"turn-ended","host":"100","hostSpace":` + string(space) + `,"lastTools":["t1"],"sessionId":"S1"}`,
		`{"event":"tool-used","host":"100","hostSpace":` + string(space) + `,"sessionId":"S1","subagent":true}`,
		`{"event":"permission-asked","host":"100","hostSpace":` + string(space) + `,"sessionId":"S1","tool":"` + sub + `"}`,
		`{"event":"permission-answered","host":"100","hostSpace":` + string(space) + `,"sessionId":"S1","tool":"` + bash + `"}`,
		`{"event":"permission-answered","host":"100","hostSpace":` + string(space) + `,"sessionId":"S1","tool":"` + sub + `"}`,
		`{"event":"permission-answered","host":"100","hostSpace":` + string(space) + `,"sessionId":"S1"}`,
	}
	if strings.Join(sent, "\n") != strings.Join(want, "\n") || reads != 2 {
		t.Fatalf("sent = %v, reads = %d", sent, reads)
	}
}

// コンテキストの量のフックは、作業フォルダの git を親の会話のターンの終わりにだけ読み、読めた物を添える（ツールを使うたびに git を動かさない）
func TestContextUseHookReadsGitAtTheTurnEnd(t *testing.T) {
	noUse := func(Input) (aiwire.ContextUse, bool) { return aiwire.ContextUse{}, false }
	for _, c := range []struct {
		name string
		hook Input
		read bool // git を読めるか
		want []string
	}{
		{"turn end", Input{HookEventName: "Stop"}, true, []string{"branch /w", "worktree /w"}},
		{"unreadable", Input{HookEventName: "Stop"}, false, []string{"branch /w", "worktree /w"}},
		{"tool used", Input{HookEventName: "PostToolUse", ToolName: "Bash"}, true, nil},
		{"permission", Input{HookEventName: "PermissionRequest", ToolName: "Bash"}, true, nil},
		{"subagent", Input{HookEventName: "Stop", AgentID: "a1"}, true, nil},
	} {
		var asked []string
		git := GitPorts{
			BranchOnly: func(dir string) (aiwire.TurnBranch, bool) {
				asked = append(asked, "branch "+dir)
				return aiwire.TurnBranch{Branch: "b", Head: "h", Only: 2}, c.read
			},
			Worktree: func(dir string) (aiwire.Worktree, bool) {
				asked = append(asked, "worktree "+dir)
				return aiwire.Worktree{Local: "l"}, c.read
			},
		}
		var body aiwire.ContextReport
		c.hook.SessionID, c.hook.Cwd = "S1", "/w"
		SendContextUse(c.hook, noUse, git, func(b []byte) ([]byte, error) { return []byte("{}"), json.Unmarshal(b, &body) })
		if !slices.Equal(asked, c.want) {
			t.Errorf("%s: asked git %q, want %q", c.name, asked, c.want)
		}
		sent := body.Branch != nil && body.Branch.Only == 2 && body.Worktree != nil && body.Worktree.Local == "l"
		if none := body.Branch == nil && body.Worktree == nil; sent != (c.read && c.want != nil) || none == sent {
			t.Errorf("%s: sent %+v %+v", c.name, body.Branch, body.Worktree)
		}
	}
}

// 部品が読んだ effort は、モデルの知らせと、ツールを使い終えた・ターンが終わった知らせに添える。読めなければ添えず、effort の無いモデルなら空で送る。
// 会話の始まり・許可を求めた・サブエージェントの中のフックには添えない
func TestHooksSendTheEffort(t *testing.T) {
	high, none := "high", ""
	noUse := func(Input) (aiwire.ContextUse, bool) { return aiwire.ContextUse{}, false }
	context := func(hook Input, api API) { SendContextUse(hook, noUse, noGit, api) }
	for _, c := range []struct {
		name string
		send func(Input, API)
		hook Input
		want any // 送った effort（添えなければ nil）
	}{
		{"model", SendModel, Input{Model: "m", Effort: &high}, "high"},
		{"model without effort", SendModel, Input{Model: "m"}, nil},
		{"tool used", context, Input{HookEventName: "PostToolUse", Effort: &high}, "high"},
		{"turn end, a model with no effort", context, Input{HookEventName: "Stop", Effort: &none}, ""},
		{"unreadable", context, Input{HookEventName: "Stop"}, nil},
		{"session start", context, Input{HookEventName: "SessionStart", Effort: &none}, nil},
		{"permission", context, Input{HookEventName: "PermissionRequest", Effort: &high}, nil},
		{"subagent", context, Input{HookEventName: "PostToolUse", AgentID: "a1", Effort: &high}, nil},
	} {
		var body map[string]any
		c.hook.SessionID = "S1"
		c.send(c.hook, func(b []byte) ([]byte, error) { return []byte("{}"), json.Unmarshal(b, &body) })
		if body == nil || body["effort"] != c.want {
			t.Errorf("%s: sent %v, want effort %v", c.name, body, c.want)
		}
	}
	if in := ReadInput(strings.NewReader(`{"effort":{"level":"xhigh"}}`)); in.EffortSetting.Level != "xhigh" {
		t.Errorf("read effort %q", in.EffortSetting.Level)
	}
}

// ツールの鍵は、許可を求めたフックと使い終えたフックで、同じサブエージェントの同じツール・同じ入力なら（キーの並びが違っても）同じになり、ほかは違う
func TestToolKeyMatchesTheAskedToolWithTheUsedOne(t *testing.T) {
	asked := ReadInput(strings.NewReader(`{"hook_event_name":"PermissionRequest","agent_id":"a1","tool_name":"Bash","tool_input":{"command":"ls","timeout":5}}`))
	used := ReadInput(strings.NewReader(`{"hook_event_name":"PostToolUse","agent_id":"a1","tool_name":"Bash","tool_use_id":"x","tool_input":{"timeout":5, "command":"ls"}}`))
	if ToolKey(asked) == "" || ToolKey(asked) != ToolKey(used) {
		t.Fatalf("asked %q, used %q", ToolKey(asked), ToolKey(used))
	}
	for _, other := range []string{
		`{"agent_id":"a2","tool_name":"Bash","tool_input":{"command":"ls","timeout":5}}`,
		`{"agent_id":"a1","tool_name":"Bash","tool_input":{"command":"pwd","timeout":5}}`,
		`{"agent_id":"a1","tool_name":"Read","tool_input":{"command":"ls","timeout":5}}`,
	} {
		if ToolKey(ReadInput(strings.NewReader(other))) == ToolKey(asked) {
			t.Fatalf("%s has the same key", other)
		}
	}
	if ToolKey(Input{}) != "" {
		t.Fatal("a key without a tool name")
	}
}
