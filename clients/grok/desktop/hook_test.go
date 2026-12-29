package desktop

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/clients/agenthook"
	grokprogram "github.com/umaxyon/matomezu/clients/grok/program"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// noGit は、git のリポジトリの外
var noGit = agenthook.GitPorts{
	BranchOnly: func(string) (aiwire.TurnBranch, bool) { return aiwire.TurnBranch{}, false },
	Worktree:   func(string) (aiwire.Worktree, bool) { return aiwire.Worktree{}, false },
}

const watchText = "start the watch"

// testHooks は、常駐の代わりに answers（POST の path → 答え）を使う口
func testHooks(t *testing.T, answers map[string]string) Hooks {
	return Hooks{
		Held:  grokprogram.Held{Dir: t.TempDir()},
		Tools: []string{"join", "view"}, WatchText: func() string { return watchText }, AppWakes: func() (time.Time, bool) { return time.Time{}, false },
		Ports: agenthook.Ports{
			Git:         noGit,
			Annotations: func(string) string { return "" },
			API: func(path string) agenthook.API {
				return func([]byte) ([]byte, error) {
					if a, ok := answers[path]; ok {
						return []byte(a), nil
					}
					return []byte("{}"), nil
				}
			},
		},
	}
}

func TestPromptAsksForTheWatch(t *testing.T) {
	h := testHooks(t, map[string]string{"api/ai/talked": `{"forAi":"hello from matomezu"}`, aiwire.WatchDuePath: `{"due":true}`})
	got := string(h.Prompt(Input{ConversationID: "C"}, nil))
	for _, want := range []string{"additional_context", "hello from matomezu", watchText} {
		if !strings.Contains(got, want) {
			t.Errorf("%q is missing: %s", want, got)
		}
	}
	if got := h.PostTool(Input{ConversationID: "C"}); !strings.Contains(string(got), watchText) {
		t.Errorf("after a tool: %s", got)
	}
	// アプリに頼んで起こすプロセスがいれば、待ち始めてしばらくたっても会話を受けないときに、ツールのあとにだけ伝える
	for _, c := range []struct {
		waits        time.Duration
		talked, tool bool
	}{{0, false, false}, {2 * appWakesSoon, false, true}} {
		h.AppWakes = func() (time.Time, bool) { return time.Now().Add(-c.waits), true }
		if got := string(h.Prompt(Input{ConversationID: "C"}, nil)); strings.Contains(got, watchText) != c.talked || !strings.Contains(got, "hello from matomezu") {
			t.Errorf("waits %v, talked: %s", c.waits, got)
		}
		if got := string(h.PostTool(Input{ConversationID: "C"})); strings.Contains(got, watchText) != c.tool {
			t.Errorf("waits %v, after a tool: %s", c.waits, got)
		}
	}
}

func TestSubagentCallsCountAsTheParent(t *testing.T) {
	h := testHooks(t, nil)
	h.Prompt(Input{ConversationID: "P"}, nil)
	in := ReadInput([]byte(`{"conversation_id":"S","generation_id":"P","tool_name":"MCP:view","tool_input":{"matomezu_call":{}}}`))
	if got := string(h.PreTool(in)); !strings.Contains(got, `"sessionId":"P"`) || !strings.Contains(got, `"own":"S"`) {
		t.Errorf("view: %s", got)
	}
	in.ToolName = "MCP:join"
	if got := string(h.PreTool(in)); !strings.Contains(got, `"deny"`) {
		t.Errorf("join: %s", got)
	}
	in.ToolInput = []byte(`{}`)
	if got := h.PreTool(in); got != nil {
		t.Errorf("another MCP's join: %s", got)
	}
}

// 会話のコンパクトのあと、参加を伝える文を、次のツールのあとに 1 度だけ渡し直す
func TestCompactHandsTheJoinedTextAgain(t *testing.T) {
	h := testHooks(t, map[string]string{"api/ai/compacted": `{"text":"you joined matomezu"}`})
	api, told := h.API, ""
	h.API = func(path string) agenthook.API {
		return func(b []byte) ([]byte, error) {
			if path == "api/ai/compacted" {
				told = string(b)
			}
			return api(path)(b)
		}
	}
	in := Input{ConversationID: "C"}
	if got := h.PreCompact(in); got != nil {
		t.Errorf("preCompact: %s", got)
	}
	if !strings.Contains(told, `"phase":"starting"`) {
		t.Errorf("told = %s", told)
	}
	if got := string(h.PostTool(in)); !strings.Contains(got, "you joined matomezu") {
		t.Errorf("after a tool: %s", got)
	}
	if got := h.PostTool(in); got != nil {
		t.Errorf("given twice: %s", got)
	}
}

// ターンの終わり: コンテキストの量・作業名・引き継ぎの順に常駐へ伝えて訊き、続けさせないときだけリフレッシュを始めてよいと伝える。途中で止まったターンは量だけを伝える
func TestStopOrder(t *testing.T) {
	for _, c := range []struct {
		name, handoff string
		in            Input
		want          []string
	}{
		{"completed", "", Input{Status: "completed"}, []string{"context-use turn-ended", "work-title", "handoff-due", "refresh-ready"}},
		{"goes on", `{"text":"write the notes"}`, Input{Status: "completed"}, []string{"context-use turn-ended", "work-title", "handoff-due"}},
		{"went on once", `{"text":"write the notes"}`, Input{Status: "completed", LoopCount: 1}, []string{"context-use turn-ended", "work-title", "refresh-ready"}},
		{"aborted", "", Input{Status: "aborted"}, []string{"context-use turn-ended"}},
	} {
		h := testHooks(t, map[string]string{aiwire.HandoffDuePath: c.handoff})
		var did []string
		answer := h.API
		h.API = func(path string) agenthook.API {
			return func(body []byte) ([]byte, error) {
				var b struct{ Event string }
				_ = json.Unmarshal(body, &b)
				did = append(did, strings.TrimSpace(strings.TrimPrefix(path, "api/ai/")+" "+b.Event))
				return answer(path)(body)
			}
		}
		h.RenameSession = func(_, _ string) {}
		c.in.ConversationID, c.in.Event = "C", "stop"
		h.Stop(c.in)
		if !slices.Equal(did, c.want) {
			t.Errorf("%s: %q, want %q", c.name, did, c.want)
		}
	}
}

func TestStopKeepsTheTurnOnce(t *testing.T) {
	h := testHooks(t, nil)
	h.Hold("C", "waiting text")
	for _, in := range []Input{{Status: "aborted"}, {Status: "completed", LoopCount: 1}} {
		in.ConversationID, in.Event = "C", "stop"
		if got := h.Stop(in); got != nil {
			t.Errorf("%+v: %s", in, got)
		}
	}
	if got := string(h.Stop(Input{ConversationID: "C", Event: "stop", Status: "completed"})); !strings.Contains(got, "waiting text") {
		t.Errorf("completed: %s", got)
	}
}

// 続けさせずに終わるターンだけ、watch が会話のコンパクトを始めてよいと伝える
func TestStopTellsReady(t *testing.T) {
	for _, c := range []struct {
		name string
		held string
		in   Input
		want int
	}{
		{"completed", "", Input{Status: "completed"}, 1},
		{"kept once", "", Input{Status: "completed", LoopCount: 1}, 1},
		{"goes on", "waiting text", Input{Status: "completed"}, 0},
		{"aborted", "", Input{Status: "aborted"}, 0},
	} {
		h := testHooks(t, nil)
		api, ready := h.API, 0
		h.API = func(path string) agenthook.API {
			if path == aiwire.RefreshReadyPath {
				return func([]byte) ([]byte, error) { ready++; return nil, nil }
			}
			return api(path)
		}
		if c.held != "" {
			h.Hold("C", c.held)
		}
		c.in.ConversationID, c.in.Event = "C", "stop"
		h.Stop(c.in)
		if ready != c.want {
			t.Errorf("%s: ready %d times, want %d", c.name, ready, c.want)
		}
	}
}

// 作業フォルダを移して作り直された会話: 話しかけの無いまま続くので、最初のツールのフックから、記録にある自分の join の link で参加を引き継がせる。
// 移るまで頼み直し、移ったら参加を伝える文を渡して、もう頼まない。その会話のサブエージェントは、親の会話として見分ける
func TestMovedConversationAsksToBeCarried(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	transcript := filepath.Join(home, ".grok", "agent-host-daemon", "projects", "c-work", "agent-transcripts", "C", "C.jsonl")
	if err := os.MkdirAll(filepath.Dir(transcript), 0o700); err != nil {
		t.Fatal(err)
	}
	const lines = `{"role":"assistant","message":{"content":[{"type":"tool_use","name":"CallDynamicTool","input":{"namespace":"plugin-matomezu-matomezu-app","toolName":"join","arguments":{"model":"Grok","link":"L1"}}}]}}
{"role":"assistant","message":{"content":[{"type":"tool_use","name":"CallDynamicTool","input":{"namespace":"another","toolName":"join","arguments":{"link":"L2"}}}]}}
{"role":"user","message":{"content":[{"type":"text","text":"\"toolName\":\"join\",\"arguments\":{\"link\":\"L3\"}"}]}}
`
	answer := `{"joined":"none"}`
	var asked []string
	h := testHooks(t, nil)
	h.API = func(path string) agenthook.API {
		return func(body []byte) ([]byte, error) {
			var ask struct {
				SessionID  string   `json:"sessionId"`
				Candidates []string `json:"candidates"`
				Moved      bool     `json:"moved"`
			}
			if path != "api/ai/talked" || json.Unmarshal(body, &ask) != nil || !ask.Moved {
				return []byte("{}"), nil
			}
			asked = append(asked, ask.SessionID+" "+strings.Join(ask.Candidates, ","))
			return []byte(answer), nil
		}
	}
	in := Input{ConversationID: "C", ToolName: "Shell"}
	h.PreTool(in)
	if len(asked) != 0 {
		t.Fatalf("asked before the transcript is there: %v", asked)
	}
	if err := os.WriteFile(transcript, []byte(lines), 0o600); err != nil {
		t.Fatal(err)
	}
	h.PreTool(in)
	if err := os.Remove(transcript); err != nil {
		t.Fatal(err)
	}
	answer = `{"joined":"held","carried":"you are still joined"}`
	if got := string(h.PostTool(in)); !strings.Contains(got, "you are still joined") {
		t.Errorf("after a tool: %s", got)
	}
	h.PreTool(in)
	h.PreTool(Input{ConversationID: "S", GenerationID: "C", ToolName: "Shell"})
	if got := strings.Join(asked, " | "); got != "C L1 | C L1" {
		t.Errorf("asked = %s", got)
	}
}

// 常駐が立っていなくても、フックは落ちずに終わる（作り直された会話の、書き留めた link があっても。link は残し、常駐が立ってから頼む）
func TestHooksWithoutServer(t *testing.T) {
	h := testHooks(t, nil)
	h.API = func(string) agenthook.API { return nil }
	links := h.File("C", linksSuffix)
	if err := os.WriteFile(links, []byte("L1"), 0o600); err != nil {
		t.Fatal(err)
	}
	in := Input{ConversationID: "C"}
	for name, run := range map[string]func() []byte{
		"session-start": func() []byte { return h.SessionStart(in) },
		"prompt":        func() []byte { return h.Prompt(in, nil) },
		"pre-tool":      func() []byte { return h.PreTool(in) },
		"post-tool":     func() []byte { return h.PostTool(in) },
		"pre-compact":   func() []byte { return h.PreCompact(in) },
		"stop":          func() []byte { return h.Stop(in) },
	} {
		if got := string(run()); strings.Contains(got, "additional_context") {
			t.Errorf("%s: %s", name, got)
		}
	}
	if _, err := os.Stat(links); err != nil {
		t.Errorf("the links are gone: %v", err)
	}
}

// 作業フォルダを移すツールの前に行き先を書き留め、作り直された会話の最初のツールのフックが、前の会話を名指して参加を引き継がせる。
// 届かなければ頼み直し、移ったら参加を伝える文と watch の動かし方を渡す。利用者が同じフォルダで始めた会話と、サブエージェントは引き継がない
func TestMoveNamesTheConversationItLeft(t *testing.T) {
	answer := "{}"
	var asked []string
	h := testHooks(t, nil)
	h.API = func(path string) agenthook.API {
		return func(body []byte) ([]byte, error) {
			var ask struct {
				SessionID string `json:"sessionId"`
				Replaces  string `json:"replaces"`
				Woken     bool   `json:"woken"`
			}
			if path != "api/ai/talked" || json.Unmarshal(body, &ask) != nil || ask.Replaces == "" {
				return []byte("{}"), nil
			}
			asked = append(asked, fmt.Sprint(ask.SessionID, "<", ask.Replaces, " ", ask.Woken))
			return []byte(answer), nil
		}
	}
	h.Prompt(Input{ConversationID: "OLD"}, nil)
	move := Input{ConversationID: "OLD", ToolName: "MCP:move_agent_to_root", ToolInput: json.RawMessage(`{"rootPath":"C:\\wk\\new"}`)}
	h.PreTool(move)
	in := func(session, generation string) Input {
		return Input{ConversationID: session, GenerationID: generation, ToolName: "Shell", WorkspaceRoots: []string{`c:\wk\new`}}
	}
	h.Prompt(in("USER", ""), nil)
	h.PreTool(in("USER", ""))
	h.PreTool(in("SUB", "OLD"))
	if len(asked) != 0 {
		t.Fatalf("carried into another conversation: %v", asked)
	}
	h.PreTool(in("NEW", ""))
	answer = `{"joined":"held","carried":"you are still joined"}`
	h.PreTool(in("NEW", ""))
	if got := string(h.PostTool(in("NEW", ""))); !strings.Contains(got, "you are still joined") || !strings.Contains(got, watchText) {
		t.Errorf("after a tool: %s", got)
	}
	h.PreTool(in("NEW", ""))
	h.PreTool(in("LATER", ""))
	if got := strings.Join(asked, " | "); got != "NEW<OLD true | NEW<OLD true" {
		t.Errorf("asked = %s", got)
	}
	h.PreTool(move)
	h.Prompt(Input{ConversationID: "OLD"}, nil)
	h.PreTool(in("AFTER", ""))
	if len(asked) != 2 {
		t.Errorf("carried though the user went on in the old conversation: %v", asked)
	}
	stayed, _ := json.Marshal(Moving{From: "OLD", To: `C:\wk\new`, At: time.Now().Add(-time.Minute)})
	if err := os.WriteFile(h.File("OLD", movingSuffix), stayed, 0o600); err != nil {
		t.Fatal(err)
	}
	h.PreTool(Input{ConversationID: "OLD", ToolName: "Shell"})
	h.PreTool(in("AFTER", ""))
	if len(asked) != 2 {
		t.Errorf("carried though the old conversation went on: %v", asked)
	}
}

// 起こす知らせの watch を動かすよう伝えるかを訊くとき、利用者が話しかけたターンの始まりだけ talked を添える
func TestWatchDueTellsWhetherTheUserTalked(t *testing.T) {
	var asked []string
	h := testHooks(t, nil)
	h.API = func(path string) agenthook.API {
		return func(body []byte) ([]byte, error) {
			if path == aiwire.WatchDuePath {
				asked = append(asked, string(body))
			}
			return []byte("{}"), nil
		}
	}
	in := Input{ConversationID: "C", ToolName: "Shell"}
	h.Prompt(in, nil)
	h.PostTool(in)
	if got := strings.Join(asked, " "); got != `{"sessionId":"C","talked":true} {"sessionId":"C","talked":false}` {
		t.Errorf("asked = %s", got)
	}
}

func TestSessionName(t *testing.T) {
	answers := map[string]string{
		aiwire.WorkTitlePath: `{"sessionTitle":"room first","workTitle":"first room"}`,
		aiwire.TalkedPath:    `{"sessionTitle":"room next","forAi":"still delivered"}`,
	}
	h := testHooks(t, answers)
	var names []string
	h.RenameSession = func(id, title string) { names = append(names, id+" "+title) }
	join := Input{ConversationID: "C", ToolName: "MCP:join"}
	h.PostTool(join)
	if out := h.Prompt(Input{ConversationID: "C"}, nil); !strings.Contains(string(out), "still delivered") {
		t.Fatal(string(out))
	}
	h.PostTool(Input{ConversationID: "child", GenerationID: "C", ToolName: "MCP:join"})
	h.PostTool(Input{ConversationID: "C", ToolName: "Read"})
	answers[aiwire.WorkTitlePath] = `{"sessionTitle":"room done"}`
	stop := Input{ConversationID: "C", Event: "stop", Status: "completed"}
	h.Stop(stop)
	answers[aiwire.WorkTitlePath] = `{"sessionTitle":"","workTitle":"ignored"}`
	answers[aiwire.TalkedPath] = answers[aiwire.WorkTitlePath]
	h.PostTool(join)
	h.Prompt(join, nil)
	h.Stop(stop)
	if !slices.Equal(names, []string{"C room first", "C room next", "C room done"}) {
		t.Fatal(names)
	}
}

// ツールのあととターンの終わりのフックは、アプリの会話の記録から読んだ量を常駐に送る
func TestHooksSendTheContextUse(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	record(t, home, manifestAB, rootBlob(300, 1000))
	var sent []string
	h := testHooks(t, nil)
	h.API = func(path string) agenthook.API {
		return func(body []byte) ([]byte, error) {
			var b struct {
				ContextUse json.RawMessage `json:"contextUse"`
			}
			_ = json.Unmarshal(body, &b)
			if path == aiwire.ContextUsePath {
				sent = append(sent, string(b.ContextUse))
			}
			return nil, nil
		}
	}
	h.PostTool(Input{ConversationID: "C", ToolName: "Read"})
	h.Stop(Input{ConversationID: "C", Event: "stop", Status: "completed"})
	const read = `{"used":300,"aiScale":1000}`
	if !slices.Equal(sent, []string{read, read}) {
		t.Errorf("sent %q", sent)
	}
}
