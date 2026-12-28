package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agentio"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/process"
)

// fakeTalk は常駐の /api/ai/talked の代わり。link が L1 の参加者が、候補に L1 が来たらセッション S1 に結ばれ、そのときに 1 度だけ伝える
type fakeTalk struct {
	bound  bool
	told   bool
	bodies []map[string]any
}

func (f *fakeTalk) api(body []byte) ([]byte, error) {
	var in map[string]any
	_ = json.Unmarshal(body, &in)
	f.bodies = append(f.bodies, in)
	if c, ok := in["candidates"].([]any); ok {
		for _, x := range c {
			if x == "6f1c2a3e-1111-4222-8333-444455556666" {
				f.bound = true
			}
		}
	}
	reply := map[string]any{"welcomes": []any{}, "unbound": !f.bound}
	if f.bound {
		reply["workTitle"] = "ひよこ M-0001 作業"
	}
	if f.bound && !f.told {
		f.told = true
		reply["welcomes"] = []any{map[string]any{"workroom": "ひよこ", "message": "matomezu に参加しました。ワークルーム名: ひよこ", "forAi": "You joined matomezu. Workroom name: ひよこ"}}
	}
	out, _ := json.Marshal(reply)
	return out, nil
}

// 会話の記録を後ろから調べて uuid を送り、結べたら systemMessage・sessionTitle・additionalContext の JSON を 1 つだけ出す。結べたあとは記録を読み進めず、文だけ出す
func TestTalkedBindsTheSessionAndWelcomes(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "t.jsonl")
	// 結ぶ uuid は、後ろから 1 つ目の塊の外（先頭に近い所）にある
	line := `{"type":"x","text":"` + strings.Repeat("a", 1000) + `"}` + "\n"
	body := `{"type":"tool_use","input":{"link":"6f1c2a3e-1111-4222-8333-444455556666"}}` + "\n" + strings.Repeat(line, 600)
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	f := &fakeTalk{}
	var out bytes.Buffer
	talked(&out, hookInput{SessionID: "S1", TranscriptPath: path, Titled: true}, "NOTE", formatHook, f.api)
	var got struct {
		SystemMessage string `json:"systemMessage"`
		Special       struct {
			Event   string `json:"hookEventName"`
			Title   string `json:"sessionTitle"`
			Context string `json:"additionalContext"`
		} `json:"hookSpecificOutput"`
	}
	if err := json.Unmarshal(out.Bytes(), &got); err != nil {
		t.Fatalf("not one JSON: %q", out.String())
	}
	if got.SystemMessage != "matomezu に参加しました。ワークルーム名: ひよこ" || got.Special.Title != "ひよこ M-0001 作業" || got.Special.Event != "UserPromptSubmit" ||
		got.Special.Context != "You joined matomezu. Workroom name: ひよこ\nNOTE" {
		t.Fatalf("output = %s", out.String())
	}
	// ターンの始まりを知らせる 1 回と、uuid が見つかった塊の 1 回だけ（uuid の無い塊は送らない）
	if len(f.bodies) != 2 || f.bodies[0]["candidates"] != nil || f.bodies[1]["candidates"] == nil {
		t.Fatalf("calls = %v", f.bodies)
	}
	// 結べたあと: 伝え済みなので文だけ（記録は読まない）
	f.bodies = nil
	out.Reset()
	talked(&out, hookInput{SessionID: "S1", TranscriptPath: path}, "NOTE", formatHook, f.api)
	if out.String() != "NOTE\n" || len(f.bodies) != 1 {
		t.Fatalf("after: %q, calls %v", out.String(), f.bodies)
	}
}

// チャットスレッドの id を読む物があれば、ターンの始まりの知らせにも、会話の記録から結ばせる知らせにも、読んだ id を添える（読めなければ添えない）。常駐が返す AI にだけの文は additionalContext に入る
func TestTalkedSendsTheChatThread(t *testing.T) {
	var bodies []map[string]any
	api := func(body []byte) ([]byte, error) {
		var m map[string]any
		_ = json.Unmarshal(body, &m)
		bodies = append(bodies, m)
		if m["candidates"] == nil {
			return []byte(`{"welcomes":[],"forAi":"CARRIED","unbound":true}`), nil
		}
		return []byte(`{"welcomes":[]}`), nil
	}
	transcript := filepath.Join(t.TempDir(), "t.jsonl")
	if err := os.WriteFile(transcript, []byte(`{"link":"11111111-2222-3333-4444-555555555555"}`+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	thread := func(host, session string) string {
		if host != "300" || session != "S2" {
			t.Fatalf("read %q %q", host, session)
		}
		return "T1"
	}
	talked(&out, hookInput{SessionID: "S2", Host: "300", TranscriptPath: transcript, Thread: thread}, "", formatHook, api)
	if len(bodies) != 2 || bodies[0]["chatThread"] != "T1" || bodies[1]["chatThread"] != "T1" || !strings.Contains(out.String(), `"additionalContext":"CARRIED"`) || strings.Contains(out.String(), "systemMessage") {
		t.Fatalf("calls = %v, out = %s", bodies, out.String())
	}
	bodies = nil
	talked(&out, hookInput{SessionID: "S2", Thread: func(string, string) string { return "" }}, "", formatHook, api)
	if len(bodies) != 1 || bodies[0]["chatThread"] != nil || bodies[0]["joinedMax"] != nil {
		t.Fatalf("calls = %v", bodies)
	}
	// 部品が名指した前の会話は、ターンの始まりの知らせに添える（名指さなければ添えない）
	bodies = nil
	talked(&out, hookInput{SessionID: "S2", Replaces: "S1"}, "", formatSplit, api)
	if len(bodies) != 1 || bodies[0]["replaces"] != "S1" {
		t.Fatalf("calls = %v", bodies)
	}
	// 参加を伝える文の字数の上限は、名乗ったときだけ添える。会話の記録から結ばせる知らせにも添える（結んだその答えで参加を伝えるため）
	bodies = nil
	talked(&out, hookInput{SessionID: "S2", JoinedMax: 9000, TranscriptPath: transcript}, "", formatHook, api)
	if len(bodies) != 2 || bodies[0]["joinedMax"] != float64(9000) || bodies[1]["joinedMax"] != float64(9000) {
		t.Fatalf("calls = %v", bodies)
	}
}

// 常駐が無いときと、伝えることが無いときは、渡された文だけを書く（文も無ければ何も書かない）
func TestTalkedWithoutNewsPrintsTheContextOnly(t *testing.T) {
	var out bytes.Buffer
	talked(&out, hookInput{}, "NOTE\n", formatHook, nil)
	if out.String() != "NOTE\n" {
		t.Fatalf("out = %q", out.String())
	}
	out.Reset()
	talked(&out, hookInput{SessionID: "S1"}, "", formatHook, (&fakeTalk{bound: true, told: true}).api)
	if out.String() != "" {
		t.Fatalf("out = %q", out.String())
	}
}

// 起こす知らせが届かないままだという文は、参加者が結ばれている会話でだけ、待つアノテーションの文に足す
func TestTalkedTellsThatWakesStoppedOnlyToAParticipant(t *testing.T) {
	for joined, want := range map[string]string{aiwire.JoinedHeld: "NOTE\nSTOPPED", aiwire.JoinedNone: "NOTE"} {
		var out bytes.Buffer
		api := func([]byte) ([]byte, error) { return json.Marshal(aiwire.SessionTalk{Joined: joined}) }
		talked(&out, hookInput{SessionID: "S1", WakesStopped: "STOPPED"}, "NOTE", formatSplit, api)
		var split talkedSplit
		if err := json.Unmarshal(out.Bytes(), &split); err != nil || split.ForAI != want {
			t.Errorf("%s: forAi = %q, %v", joined, split.ForAI, err)
		}
	}
	if text := wakesStoppedText("a\r\nb", "FIX."); strings.ContainsAny(text, "\r\n") || !strings.Contains(text, "(a b)") || !strings.HasSuffix(text, "FIX.") {
		t.Errorf("text = %q", text)
	}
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
		hook := readHookInput(strings.NewReader(in))
		hook.Host = "100"
		sendModel(hook, api)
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
	read := func(hook hookInput) (aiwire.ContextUse, bool) {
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
		hook := readHookInput(strings.NewReader(in))
		hook.Host = "100"
		if hook.HookEventName == "Stop" {
			hook.LastTools = []string{"t1"}
		}
		sendContextUse(hook, read, liveGit(), api)
	}
	sendContextUse(hookInput{SessionID: "S1"}, read, liveGit(), nil)
	space, _ := json.Marshal(process.Space())
	bash := toolKey(hookInput{ToolName: "Bash"})
	sub := toolKey(hookInput{ToolName: "Bash", AgentID: "a1"})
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
	noUse := func(hookInput) (aiwire.ContextUse, bool) { return aiwire.ContextUse{}, false }
	for _, c := range []struct {
		name string
		hook hookInput
		read bool // git を読めるか
		want []string
	}{
		{"turn end", hookInput{HookEventName: "Stop"}, true, []string{"branch /w", "worktree /w"}},
		{"unreadable", hookInput{HookEventName: "Stop"}, false, []string{"branch /w", "worktree /w"}},
		{"tool used", hookInput{HookEventName: "PostToolUse", ToolName: "Bash"}, true, nil},
		{"permission", hookInput{HookEventName: "PermissionRequest", ToolName: "Bash"}, true, nil},
		{"subagent", hookInput{HookEventName: "Stop", AgentID: "a1"}, true, nil},
	} {
		var asked []string
		git := gitPorts{
			branchOnly: func(dir string) (aiwire.TurnBranch, bool) {
				asked = append(asked, "branch "+dir)
				return aiwire.TurnBranch{Branch: "b", Head: "h", Only: 2}, c.read
			},
			worktree: func(dir string) (aiwire.Worktree, bool) {
				asked = append(asked, "worktree "+dir)
				return aiwire.Worktree{Local: "l"}, c.read
			},
		}
		var body aiwire.ContextReport
		c.hook.SessionID, c.hook.Cwd = "S1", "/w"
		sendContextUse(c.hook, noUse, git, func(b []byte) ([]byte, error) { return []byte("{}"), json.Unmarshal(b, &body) })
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
	noUse := func(hookInput) (aiwire.ContextUse, bool) { return aiwire.ContextUse{}, false }
	context := func(hook hookInput, api hookAPI) { sendContextUse(hook, noUse, liveGit(), api) }
	for _, c := range []struct {
		name string
		send func(hookInput, hookAPI)
		hook hookInput
		want any // 送った effort（添えなければ nil）
	}{
		{"model", sendModel, hookInput{Model: "m", Effort: &high}, "high"},
		{"model without effort", sendModel, hookInput{Model: "m"}, nil},
		{"tool used", context, hookInput{HookEventName: "PostToolUse", Effort: &high}, "high"},
		{"turn end, a model with no effort", context, hookInput{HookEventName: "Stop", Effort: &none}, ""},
		{"unreadable", context, hookInput{HookEventName: "Stop"}, nil},
		{"session start", context, hookInput{HookEventName: "SessionStart", Effort: &none}, nil},
		{"permission", context, hookInput{HookEventName: "PermissionRequest", Effort: &high}, nil},
		{"subagent", context, hookInput{HookEventName: "PostToolUse", AgentID: "a1", Effort: &high}, nil},
	} {
		var body map[string]any
		c.hook.SessionID = "S1"
		c.send(c.hook, func(b []byte) ([]byte, error) { return []byte("{}"), json.Unmarshal(b, &body) })
		if body == nil || body["effort"] != c.want {
			t.Errorf("%s: sent %v, want effort %v", c.name, body, c.want)
		}
	}
	if in := readHookInput(strings.NewReader(`{"effort":{"level":"xhigh"}}`)); in.EffortSetting.Level != "xhigh" {
		t.Errorf("read effort %q", in.EffortSetting.Level)
	}
}

// 裏の知らせで始まったターン（--woken を渡したフックか、AI の事情で入力から見分けた物。hookPorts.prompt）は woken を付けて知らせる。利用者トリガートークには付けない
func TestTalkedTellsWhetherTheTurnWasWoken(t *testing.T) {
	for _, c := range []struct {
		hook  hookInput
		woken bool
	}{
		{hookInput{SessionID: "S1", Prompt: "matomezu: the user accepted your request to join", Woken: true}, true},
		{hookInput{SessionID: "S1", Prompt: "こんにちは"}, false},
	} {
		f := &fakeTalk{bound: true, told: true}
		talked(&bytes.Buffer{}, c.hook, "", formatHook, f.api)
		if len(f.bodies) != 1 || f.bodies[0]["woken"] != c.woken {
			t.Errorf("%q (flag %v): calls = %v", c.hook.Prompt, c.hook.Woken, f.bodies)
		}
	}
}

// --format split: 利用者に見せる文・AI に足す文・題名を分けた 1 つの JSON。伝えることが無ければ context だけを forAi に、それも題名も無ければ何も書かない
func TestTalkedSplitAnswer(t *testing.T) {
	welcome := func([]byte) ([]byte, error) {
		return []byte(`{"welcomes":[{"workroom":"ひよこ","message":"参加しました","forAi":"You joined"}],"unbound":false,"workTitle":"ひよこ（空き）"}`), nil
	}
	var out bytes.Buffer
	talked(&out, hookInput{SessionID: "S1"}, "NOTE\n", formatSplit, welcome)
	if out.String() != `{"message":"参加しました","forAi":"You joined\nNOTE","sessionTitle":"ひよこ（空き）"}`+"\n" {
		t.Fatalf("welcome: %q", out.String())
	}
	out.Reset()
	talked(&out, hookInput{SessionID: "S1"}, "NOTE\n", formatSplit, nil)
	if out.String() != `{"forAi":"NOTE"}`+"\n" {
		t.Fatalf("context only: %q", out.String())
	}
	out.Reset()
	// 伝えることが無くても、作業名は毎ターン書く
	talked(&out, hookInput{SessionID: "S1"}, " \n", formatSplit, (&fakeTalk{bound: true, told: true}).api)
	if out.String() != `{"sessionTitle":"ひよこ M-0001 作業"}`+"\n" {
		t.Fatalf("title only: %q", out.String())
	}
	out.Reset()
	talked(&out, hookInput{SessionID: "S1"}, " \n", formatSplit, func([]byte) ([]byte, error) { return []byte(`{"welcomes":[]}`), nil })
	if out.String() != "" {
		t.Fatalf("nothing: %q", out.String())
	}
}

// --joined=split（JoinedApart）: 参加の知らせと前の会話から移した文は joined に分け、結ばれているかを joinedState に写す。常駐に joined の apart を添える。
// 名乗らなければ forAi に混ぜ、apart を添えない
func TestTalkedSplitJoinedApart(t *testing.T) {
	var bodies []map[string]any
	api := func(answer string) hookAPI {
		return func(body []byte) ([]byte, error) {
			var b map[string]any
			_ = json.Unmarshal(body, &b)
			bodies = append(bodies, b)
			return []byte(answer), nil
		}
	}
	for _, c := range []struct {
		name   string
		apart  bool
		answer string
		want   string
	}{
		{"welcome", true, `{"welcomes":[{"message":"参加しました","forAi":"You joined"}],"joined":"held"}`, `{"message":"参加しました","forAi":"NOTE","joined":"You joined","joinedState":"held"}`},
		{"carried", true, `{"welcomes":[],"forAi":"LEFT","carried":"CARRIED","joined":"held"}`, `{"forAi":"LEFT\nNOTE","joined":"CARRIED","joinedState":"held"}`},
		{"none", true, `{"welcomes":[],"joined":"none"}`, `{"forAi":"NOTE","joinedState":"none"}`},
		{"old resident", true, `{"welcomes":[],"forAi":"CARRIED"}`, `{"forAi":"CARRIED\nNOTE"}`},
		{"not asked", false, `{"welcomes":[{"message":"参加しました","forAi":"You joined"}]}`, `{"message":"参加しました","forAi":"You joined\nNOTE"}`},
	} {
		bodies = nil
		var out bytes.Buffer
		talked(&out, hookInput{SessionID: "S1", JoinedApart: c.apart}, "NOTE\n", formatSplit, api(c.answer))
		if out.String() != c.want+"\n" {
			t.Errorf("%s: %q", c.name, out.String())
		}
		if sent := bodies[0]["joined"]; (sent == aiwire.JoinedApart) != c.apart {
			t.Errorf("%s: sent joined %v", c.name, sent)
		}
	}
}

// 出力のイベント名は、入力のイベント名に合わせる（無ければ UserPromptSubmit）
func TestTalkedEchoesTheHookEventName(t *testing.T) {
	for _, c := range []struct{ in, want string }{{"", "UserPromptSubmit"}, {"UserPromptSubmit", "UserPromptSubmit"}, {"SessionStart", "SessionStart"}} {
		welcome := func([]byte) ([]byte, error) {
			return []byte(`{"welcomes":[{"workroom":"ひよこ","message":"m","forAi":"a"}],"unbound":false}`), nil
		}
		var out bytes.Buffer
		talked(&out, hookInput{SessionID: "S1", HookEventName: c.in}, "NOTE", formatHook, welcome)
		var got struct {
			Special struct {
				Event string `json:"hookEventName"`
			} `json:"hookSpecificOutput"`
		}
		if err := json.Unmarshal(out.Bytes(), &got); err != nil || got.Special.Event != c.want {
			t.Errorf("event %q: got %q (%v) in %s", c.in, got.Special.Event, err, out.String())
		}
	}
}

// ツールを使う前のフック: 読むだけの matomezu の MCP 公開ツール（自分で登録した物もプラグインの物も）は聞かずに通し、変える物・画面を切り替える物・参加を頼む物・ほかのツールには何も言わない
func TestPermissionAllowsOnlyTheToolsThatRead(t *testing.T) {
	for tool, allowed := range map[string]bool{
		"mcp__matomezu__list_books":                  true,
		"mcp__plugin_matomezu_matomezu__read_page":   true,
		"mcp__plugin_matomezu_matomezu__read_folder": true,
		"mcp__plugin_matomezu_matomezu__search":      true,
		"mcp__plugin_matomezu_matomezu__perform":     false,
		"mcp__plugin_matomezu_matomezu__show":        false,
		"mcp__plugin_matomezu_matomezu__join":        false,
		"mcp__other__list_books":                     false,
		"Bash":                                       false,
		"mcp__plugin_matomezu_matomezu__":            false,
	} {
		var out bytes.Buffer
		claudePermission(&out, readHookInput(strings.NewReader(`{"tool_name":"`+tool+`"}`)))
		if allowed != strings.Contains(out.String(), `"permissionDecision":"allow"`) {
			t.Errorf("%s: allowed = %v, out = %q", tool, allowed, out.String())
		}
		if !allowed && out.String() != "" {
			t.Errorf("%s: should say nothing, said %q", tool, out.String())
		}
	}
}

// sessionTitle は、それを読む AI のプログラム（Titled）にだけ書く。Codex は知らない項目のある答えを捨てる
func TestTalkedWritesTheTitleOnlyWhenTitled(t *testing.T) {
	welcome := func([]byte) ([]byte, error) {
		return []byte(`{"welcomes":[{"workroom":"ひよこ","message":"m","forAi":"a"}],"unbound":false,"workTitle":"ひよこ（空き）"}`), nil
	}
	for _, titled := range []bool{true, false} {
		var out bytes.Buffer
		talked(&out, hookInput{SessionID: "S1", Titled: titled}, "", formatHook, welcome)
		if got := strings.Contains(out.String(), `"sessionTitle"`); got != titled {
			t.Errorf("titled %v: %s", titled, out.String())
		}
	}
}

// 常駐が知らせで始まったターンと答えたら、利用者に見せる文は無く、AI に伝える文だけの JSON を書く（渡された文も添える）
func TestTalkedPassesTheWokenNoteToTheAI(t *testing.T) {
	api := func([]byte) ([]byte, error) {
		return []byte(`{"welcomes":[],"unbound":false,"forAi":"NOT THE USER"}`), nil
	}
	var out bytes.Buffer
	talked(&out, hookInput{SessionID: "S1", Prompt: "matomezu from AI \"a\": \"x\""}, "NOTE", formatHook, api)
	var got map[string]any
	if err := json.Unmarshal(out.Bytes(), &got); err != nil {
		t.Fatalf("not one JSON: %q", out.String())
	}
	special, _ := got["hookSpecificOutput"].(map[string]any)
	if _, ok := got["systemMessage"]; ok || special["additionalContext"] != "NOT THE USER\nNOTE" {
		t.Fatalf("output = %s", out.String())
	}
}

// 作業名は、伝えることが無いターンでも毎ターン書く（Titled の AI のプログラムだけ。Codex は文のまま）。
// 名前があれば、答えを書いたあとに、ADE のワークスペースの表示名にも書く。名前が無ければ（設定が止めている・参加していない）どちらも書かない
func TestTalkedWritesTheTitleEveryTurn(t *testing.T) {
	titled := func([]byte) ([]byte, error) {
		return []byte(`{"welcomes":[],"unbound":false,"workTitle":"ひよこ M-0001 作業"}`), nil
	}
	untitled := func([]byte) ([]byte, error) { return []byte(`{"welcomes":[],"unbound":false}`), nil }
	var renamed []string
	rename := func(dir, name string) { renamed = append(renamed, dir+"|"+name) }
	var out bytes.Buffer
	talked(&out, hookInput{SessionID: "S1", Titled: true, Cwd: "/w", Rename: rename}, "NOTE", formatHook, titled)
	var got struct {
		Special struct {
			Title   string `json:"sessionTitle"`
			Context string `json:"additionalContext"`
		} `json:"hookSpecificOutput"`
	}
	if err := json.Unmarshal(out.Bytes(), &got); err != nil || got.Special.Title != "ひよこ M-0001 作業" || got.Special.Context != "NOTE" {
		t.Fatalf("titled: %q", out.String())
	}
	if len(renamed) != 1 || renamed[0] != "/w|ひよこ M-0001 作業" {
		t.Fatalf("renamed = %v", renamed)
	}
	// Codex: 答えは文のまま。表示名には書く
	out.Reset()
	talked(&out, hookInput{SessionID: "S1", Cwd: "/w", Rename: rename}, "NOTE", formatHook, titled)
	if out.String() != "NOTE\n" || len(renamed) != 2 {
		t.Fatalf("codex: %q, renamed = %v", out.String(), renamed)
	}
	// 名前が無ければ、どちらも書かない
	out.Reset()
	talked(&out, hookInput{SessionID: "S1", Titled: true, Cwd: "/w", Rename: rename}, "NOTE", formatHook, untitled)
	if out.String() != "NOTE\n" || len(renamed) != 2 {
		t.Fatalf("untitled: %q, renamed = %v", out.String(), renamed)
	}
}

// ワークルームから外れた会話の名前は、セッション名にだけ書き、ADE のワークスペースの表示名には書かない（同じフォルダの、今の会話の名前を変えない）
func TestTalkedWritesTheLeftTitleOnlyToTheSession(t *testing.T) {
	left := func([]byte) ([]byte, error) {
		return []byte(`{"welcomes":[],"unbound":false,"forAi":"You are no longer a participant","leftTitle":"ひよこ（外れた）"}`), nil
	}
	var renamed []string
	rename := func(dir, name string) { renamed = append(renamed, dir+"|"+name) }
	var out bytes.Buffer
	talked(&out, hookInput{SessionID: "S1", Titled: true, Cwd: "/w", Rename: rename}, "", formatHook, left)
	var got struct {
		Special struct {
			Title   string `json:"sessionTitle"`
			Context string `json:"additionalContext"`
		} `json:"hookSpecificOutput"`
	}
	if err := json.Unmarshal(out.Bytes(), &got); err != nil || got.Special.Title != "ひよこ（外れた）" || got.Special.Context != "You are no longer a participant" {
		t.Fatalf("output = %q", out.String())
	}
	if len(renamed) != 0 {
		t.Fatalf("renamed = %v", renamed)
	}
}

// ターンの終わりのフック: 常駐に作業名を訊き、表示名に書く。何も出さない。名前が無い・常駐が無ければ書かない
func TestStopRenamesTheAdeWorkspace(t *testing.T) {
	var renamed []string
	rename := func(dir, name string) { renamed = append(renamed, dir+"|"+name) }
	var asked map[string]any
	api := func(body []byte) ([]byte, error) {
		_ = json.Unmarshal(body, &asked)
		return []byte(`{"workTitle":"ひよこ（空き）"}`), nil
	}
	workTitle(hookInput{SessionID: "S1", Cwd: "/w", Rename: rename}, api)
	if asked["sessionId"] != "S1" || len(renamed) != 1 || renamed[0] != "/w|ひよこ（空き）" {
		t.Fatalf("asked %v, renamed %v", asked, renamed)
	}
	workTitle(hookInput{SessionID: "S1", Cwd: "/w", Rename: rename}, func([]byte) ([]byte, error) { return []byte(`{"workTitle":""}`), nil })
	workTitle(hookInput{SessionID: "S1", Cwd: "/w", Rename: rename}, nil)
	if len(renamed) != 1 {
		t.Fatalf("renamed %v", renamed)
	}
}

// Claude Code のターンの終わりのフックは、AI がターンを終える前にする事があれば、止めて続けさせる答えを出す。
// 止めて続けさせたターンの終わり・サブエージェント・する事が無い・常駐に届かないときは何も出さない
func TestBlockForHandoffKeepsTheTurnGoingOnce(t *testing.T) {
	t.Parallel()
	var asked map[string]any
	api := func(body []byte) ([]byte, error) {
		_ = json.Unmarshal(body, &asked)
		return []byte(`{"text":"perform refresh-request"}`), nil
	}
	var out bytes.Buffer
	blockForHandoff(&out, hookInput{SessionID: "S1"}, api, agentio.KeepTurnGoing)
	var got struct{ Decision, Reason string }
	if asked["sessionId"] != "S1" || json.Unmarshal(out.Bytes(), &got) != nil || got.Decision != "block" || got.Reason != "perform refresh-request" {
		t.Fatalf("asked %v, printed %q", asked, out.String())
	}
	for _, in := range []hookInput{{SessionID: "S1", StopHookActive: true}, {SessionID: "S1", AgentID: "sub"}, {}} {
		out.Reset()
		blockForHandoff(&out, in, api, agentio.KeepTurnGoing)
		if out.Len() != 0 {
			t.Fatalf("%+v printed %q", in, out.String())
		}
	}
	out.Reset()
	blockForHandoff(&out, hookInput{SessionID: "S1"}, func([]byte) ([]byte, error) { return []byte(`{"text":""}`), nil }, agentio.KeepTurnGoing)
	blockForHandoff(&out, hookInput{SessionID: "S1"}, nil, agentio.KeepTurnGoing)
	if out.Len() != 0 {
		t.Fatalf("printed %q", out.String())
	}
}

// ターンの始まりのフックは、AI のプログラムのプロセス id の範囲の印を、どの問い合わせにも添える（プロセス id が分からなければ添えない）
func TestTalkedCarriesTheHostSpace(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "t.jsonl")
	if err := os.WriteFile(path, []byte(`{"type":"tool_use","input":{"link":"6f1c2a3e-1111-4222-8333-444455556666"}}`+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	f := &fakeTalk{}
	talked(&bytes.Buffer{}, hookInput{SessionID: "S1", TranscriptPath: path, Host: "100"}, "", formatHook, f.api)
	if len(f.bodies) < 2 {
		t.Fatalf("bodies = %v", f.bodies)
	}
	for _, b := range f.bodies {
		if b["hostSpace"] != process.Space() {
			t.Errorf("body without the host space: %v", b)
		}
	}
	if got := hostSpace(""); got != "" {
		t.Errorf("hostSpace without a host = %q", got)
	}
}

// 部品のほうが新しいとき、常駐が受けたなら常駐に任せ（1 度だけ伝えるのは常駐）、受けない古い常駐や常駐が無いときはフックが自分で AI に伝える
func TestTalkedTellsThePartMismatchWhenTheServerDoesNot(t *testing.T) {
	m := &aiwire.PartMismatch{Program: "Claude Code", Exe: "/old/matomezu", Version: "0.3.1", Remove: "claude plugin uninstall matomezu@matomezu"}
	var out bytes.Buffer
	talked(&out, hookInput{SessionID: "S1", PartMismatch: m}, "", formatHook, nil)
	if !strings.Contains(out.String(), "/old/matomezu update") {
		t.Fatalf("without a server: %q", out.String())
	}
	var sent string
	seen := func(body []byte) ([]byte, error) {
		sent = string(body)
		return []byte(`{"partMismatchSeen":true}`), nil
	}
	out.Reset()
	talked(&out, hookInput{SessionID: "S1", PartMismatch: m}, "", formatHook, seen)
	if out.String() != "" || !strings.Contains(sent, `"partMismatch":{"program":"Claude Code"`) {
		t.Fatalf("seen: out %q, sent %q", out.String(), sent)
	}
	old := func([]byte) ([]byte, error) { return []byte(`{}`), nil }
	out.Reset()
	talked(&out, hookInput{SessionID: "S1", PartMismatch: m}, "", formatHook, old)
	if !strings.Contains(out.String(), "/old/matomezu update") {
		t.Fatalf("an old server: %q", out.String())
	}
}

// ツールの鍵は、許可を求めたフックと使い終えたフックで、同じサブエージェントの同じツール・同じ入力なら（キーの並びが違っても）同じになり、ほかは違う
func TestToolKeyMatchesTheAskedToolWithTheUsedOne(t *testing.T) {
	asked := readHookInput(strings.NewReader(`{"hook_event_name":"PermissionRequest","agent_id":"a1","tool_name":"Bash","tool_input":{"command":"ls","timeout":5}}`))
	used := readHookInput(strings.NewReader(`{"hook_event_name":"PostToolUse","agent_id":"a1","tool_name":"Bash","tool_use_id":"x","tool_input":{"timeout":5, "command":"ls"}}`))
	if toolKey(asked) == "" || toolKey(asked) != toolKey(used) {
		t.Fatalf("asked %q, used %q", toolKey(asked), toolKey(used))
	}
	for _, other := range []string{
		`{"agent_id":"a2","tool_name":"Bash","tool_input":{"command":"ls","timeout":5}}`,
		`{"agent_id":"a1","tool_name":"Bash","tool_input":{"command":"pwd","timeout":5}}`,
		`{"agent_id":"a1","tool_name":"Read","tool_input":{"command":"ls","timeout":5}}`,
	} {
		if toolKey(readHookInput(strings.NewReader(other))) == toolKey(asked) {
			t.Fatalf("%s has the same key", other)
		}
	}
	if toolKey(hookInput{}) != "" {
		t.Fatal("a key without a tool name")
	}
}

// matomezu の Claude Code の mod が、許可の問いに答えたと渡すフックの入力のイベント名は、hookEvent が読む名前と同じ
func TestModAnswersWithTheEventNameTheHookReads(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("..", "..", "clients", "claude-code", "hooks", "answers.ts"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(data), `export const ANSWERED_EVENT = "`+PermissionAnsweredName+`"`) {
		t.Fatalf("answers.ts does not name %q", PermissionAnsweredName)
	}
	if hookEvent(PermissionAnsweredName) != aiwire.EventPermissionAnswered {
		t.Fatal("hookEvent does not read the mod's event")
	}
}

// Claude Code のツールを使い終えた・ターンが終わったフックは、入力にある今のモデルを effort と一緒に知らせる。
// ほかのフックと、サブエージェントの中のフックと、モデルの無い入力（古い Claude Code）は知らせない
func TestClaudeModelNow(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{`{"session_id":"S1","hook_event_name":"PostToolUse","model":"claude-sonnet-5-6","effort":{"level":"high"}}`, "claude-sonnet-5-6 high"},
		{`{"session_id":"S1","hook_event_name":"Stop","model":"claude-haiku-5-5"}`, "claude-haiku-5-5 "},
		{`{"session_id":"S1","hook_event_name":"PostToolUse","model":"claude-haiku-5-5","agent_id":"a1"}`, ""},
		{`{"session_id":"S1","hook_event_name":"PermissionRequest","model":"claude-sonnet-5-6"}`, ""},
		{`{"session_id":"S1","hook_event_name":"PostToolUse"}`, ""},
	} {
		hook := readHookInput(strings.NewReader(c.in))
		hook.Effort = &hook.EffortSetting.Level
		got := ""
		claudeModelNow(hook, func(b []byte) ([]byte, error) {
			var body struct{ Model, Effort string }
			err := json.Unmarshal(b, &body)
			got = body.Model + " " + body.Effort
			return []byte("{}"), err
		})
		if got != c.want {
			t.Errorf("%s: sent %q, want %q", c.in, got, c.want)
		}
	}
}

func TestTalkedSeparatesSessionAndWorkspaceTitles(t *testing.T) {
	for _, name := range []string{"room M-0001", ""} {
		api := func([]byte) ([]byte, error) {
			return json.Marshal(map[string]string{"workTitle": "M-0001 room", "sessionTitle": name})
		}
		var session, workspace string
		hook := hookInput{SessionID: "S", Titled: true, Rename: func(_, n string) { workspace = n }, RenameSession: func(id, n string) { session = id + " " + n }}
		var out bytes.Buffer
		talked(&out, hook, "", formatHook, api)
		want := ""
		if name != "" {
			want = "S " + name
		}
		if workspace != "M-0001 room" || session != want || strings.Contains(out.String(), "sessionTitle") != (name != "") || strings.Contains(out.String(), "M-0001 room") {
			t.Fatal(workspace, session, out.String())
		}
		session, workspace = "", ""
		workTitle(hook, api)
		if workspace != "M-0001 room" || session != want {
			t.Fatal(workspace, session)
		}
	}
}
