package agenthook

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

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
	serving(f.api).WriteTalked(&out, Input{SessionID: "S1", TranscriptPath: path}, "NOTE", FormatHook, Talk{Titled: true})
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
	serving(f.api).WriteTalked(&out, Input{SessionID: "S1", TranscriptPath: path}, "NOTE", FormatHook, Talk{})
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
	serving(api).WriteTalked(&out, Input{SessionID: "S2", Host: "300", TranscriptPath: transcript}, "", FormatHook, Talk{Thread: thread})
	if len(bodies) != 2 || bodies[0]["chatThread"] != "T1" || bodies[1]["chatThread"] != "T1" || !strings.Contains(out.String(), `"additionalContext":"CARRIED"`) || strings.Contains(out.String(), "systemMessage") {
		t.Fatalf("calls = %v, out = %s", bodies, out.String())
	}
	bodies = nil
	serving(api).WriteTalked(&out, Input{SessionID: "S2"}, "", FormatHook, Talk{Thread: func(string, string) string { return "" }})
	if len(bodies) != 1 || bodies[0]["chatThread"] != nil || bodies[0]["joinedMax"] != nil {
		t.Fatalf("calls = %v", bodies)
	}
	// 部品が名指した前の会話は、ターンの始まりの知らせに添える（名指さなければ添えない）
	bodies = nil
	serving(api).WriteTalked(&out, Input{SessionID: "S2"}, "", FormatSplit, Talk{Replaces: "S1"})
	if len(bodies) != 1 || bodies[0]["replaces"] != "S1" {
		t.Fatalf("calls = %v", bodies)
	}
	// 参加を伝える文の字数の上限は、名乗ったときだけ添える。会話の記録から結ばせる知らせにも添える（結んだその答えで参加を伝えるため）
	bodies = nil
	serving(api).WriteTalked(&out, Input{SessionID: "S2", TranscriptPath: transcript}, "", FormatHook, Talk{JoinedMax: 9000})
	if len(bodies) != 2 || bodies[0]["joinedMax"] != float64(9000) || bodies[1]["joinedMax"] != float64(9000) {
		t.Fatalf("calls = %v", bodies)
	}
}

// 常駐が無いときと、伝えることが無いときは、渡された文だけを書く（文も無ければ何も書かない）
func TestTalkedWithoutNewsPrintsTheContextOnly(t *testing.T) {
	var out bytes.Buffer
	serving(nil).WriteTalked(&out, Input{}, "NOTE\n", FormatHook, Talk{})
	if out.String() != "NOTE\n" {
		t.Fatalf("out = %q", out.String())
	}
	out.Reset()
	serving((&fakeTalk{bound: true, told: true}).api).WriteTalked(&out, Input{SessionID: "S1"}, "", FormatHook, Talk{})
	if out.String() != "" {
		t.Fatalf("out = %q", out.String())
	}
}

// 起こす知らせが届かないままだという文は、参加者が結ばれている会話でだけ、待つアノテーションの文に足す
func TestTalkedTellsThatWakesStoppedOnlyToAParticipant(t *testing.T) {
	for joined, want := range map[string]string{aiwire.JoinedHeld: "NOTE\nSTOPPED", aiwire.JoinedNone: "NOTE"} {
		var out bytes.Buffer
		api := func([]byte) ([]byte, error) { return json.Marshal(aiwire.SessionTalk{Joined: joined}) }
		serving(api).WriteTalked(&out, Input{SessionID: "S1"}, "NOTE", FormatSplit, Talk{WakesStopped: "STOPPED"})
		var split TalkedSplit
		if err := json.Unmarshal(out.Bytes(), &split); err != nil || split.ForAI != want {
			t.Errorf("%s: forAi = %q, %v", joined, split.ForAI, err)
		}
	}
}

// 裏の知らせで始まったターン（--woken を渡したフックか、部品が入力から見分けた物）は woken を付けて知らせる。利用者トリガートークには付けない
func TestTalkedTellsWhetherTheTurnWasWoken(t *testing.T) {
	for _, c := range []struct {
		hook  Input
		woken bool
	}{
		{Input{SessionID: "S1", Prompt: "matomezu: the user accepted your request to join", Woken: true}, true},
		{Input{SessionID: "S1", Prompt: "こんにちは"}, false},
	} {
		f := &fakeTalk{bound: true, told: true}
		serving(f.api).WriteTalked(&bytes.Buffer{}, c.hook, "", FormatHook, Talk{})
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
	serving(welcome).WriteTalked(&out, Input{SessionID: "S1"}, "NOTE\n", FormatSplit, Talk{})
	if out.String() != `{"message":"参加しました","forAi":"You joined\nNOTE","sessionTitle":"ひよこ（空き）"}`+"\n" {
		t.Fatalf("welcome: %q", out.String())
	}
	out.Reset()
	serving(nil).WriteTalked(&out, Input{SessionID: "S1"}, "NOTE\n", FormatSplit, Talk{})
	if out.String() != `{"forAi":"NOTE"}`+"\n" {
		t.Fatalf("context only: %q", out.String())
	}
	out.Reset()
	// 伝えることが無くても、作業名は毎ターン書く
	serving((&fakeTalk{bound: true, told: true}).api).WriteTalked(&out, Input{SessionID: "S1"}, " \n", FormatSplit, Talk{})
	if out.String() != `{"sessionTitle":"ひよこ M-0001 作業"}`+"\n" {
		t.Fatalf("title only: %q", out.String())
	}
	out.Reset()
	serving(func([]byte) ([]byte, error) { return []byte(`{"welcomes":[]}`), nil }).WriteTalked(&out, Input{SessionID: "S1"}, " \n", FormatSplit, Talk{})
	if out.String() != "" {
		t.Fatalf("nothing: %q", out.String())
	}
}

// --joined=split（JoinedApart）: 参加の知らせと前の会話から移した文は joined に分け、結ばれているかを joinedState に写す。常駐に joined の apart を添える。
// 名乗らなければ forAi に混ぜ、apart を添えない
func TestTalkedSplitJoinedApart(t *testing.T) {
	var bodies []map[string]any
	api := func(answer string) API {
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
		serving(api(c.answer)).WriteTalked(&out, Input{SessionID: "S1"}, "NOTE\n", FormatSplit, Talk{JoinedApart: c.apart})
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
		serving(welcome).WriteTalked(&out, Input{SessionID: "S1", HookEventName: c.in}, "NOTE", FormatHook, Talk{})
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

// sessionTitle は、それを読む AI のプログラム（Titled）にだけ書く。Codex は知らない項目のある答えを捨てる
func TestTalkedWritesTheTitleOnlyWhenTitled(t *testing.T) {
	welcome := func([]byte) ([]byte, error) {
		return []byte(`{"welcomes":[{"workroom":"ひよこ","message":"m","forAi":"a"}],"unbound":false,"workTitle":"ひよこ（空き）"}`), nil
	}
	for _, titled := range []bool{true, false} {
		var out bytes.Buffer
		serving(welcome).WriteTalked(&out, Input{SessionID: "S1"}, "", FormatHook, Talk{Titled: titled})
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
	serving(api).WriteTalked(&out, Input{SessionID: "S1", Prompt: "matomezu from AI \"a\": \"x\""}, "NOTE", FormatHook, Talk{})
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
	renaming(titled, rename).WriteTalked(&out, Input{SessionID: "S1", Cwd: "/w"}, "NOTE", FormatHook, Talk{Titled: true})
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
	renaming(titled, rename).WriteTalked(&out, Input{SessionID: "S1", Cwd: "/w"}, "NOTE", FormatHook, Talk{})
	if out.String() != "NOTE\n" || len(renamed) != 2 {
		t.Fatalf("codex: %q, renamed = %v", out.String(), renamed)
	}
	// 名前が無ければ、どちらも書かない
	out.Reset()
	renaming(untitled, rename).WriteTalked(&out, Input{SessionID: "S1", Cwd: "/w"}, "NOTE", FormatHook, Talk{Titled: true})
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
	renaming(left, rename).WriteTalked(&out, Input{SessionID: "S1", Cwd: "/w"}, "", FormatHook, Talk{Titled: true})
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
	renaming(api, rename).WorkTitle(Input{SessionID: "S1", Cwd: "/w"})
	if asked["sessionId"] != "S1" || len(renamed) != 1 || renamed[0] != "/w|ひよこ（空き）" {
		t.Fatalf("asked %v, renamed %v", asked, renamed)
	}
	renaming(func([]byte) ([]byte, error) { return []byte(`{"workTitle":""}`), nil }, rename).WorkTitle(Input{SessionID: "S1", Cwd: "/w"})
	renaming(nil, rename).WorkTitle(Input{SessionID: "S1", Cwd: "/w"})
	if len(renamed) != 1 {
		t.Fatalf("renamed %v", renamed)
	}
}

// Claude Code のターンの終わりのフックは、AI がターンを終える前にする事があれば、止めて続けさせる答えを出す。
// 止めて続けさせたターンの終わり・サブエージェント・する事が無い・常駐に届かないときは何も出さない
func TestHandoffDueKeepsTheTurnGoingOnce(t *testing.T) {
	t.Parallel()
	var asked map[string]any
	api := func(body []byte) ([]byte, error) {
		_ = json.Unmarshal(body, &asked)
		return []byte(`{"text":"perform refresh-request"}`), nil
	}
	if got := serving(api).HandoffDue(Input{SessionID: "S1"}); asked["sessionId"] != "S1" || got != "perform refresh-request" {
		t.Fatalf("asked %v, got %q", asked, got)
	}
	for _, in := range []Input{{SessionID: "S1", StopHookActive: true}, {SessionID: "S1", AgentID: "sub"}, {}} {
		if got := serving(api).HandoffDue(in); got != "" {
			t.Fatalf("%+v: %q", in, got)
		}
	}
	nothing := func([]byte) ([]byte, error) { return []byte(`{"text":""}`), nil }
	for _, p := range []Ports{serving(nothing), serving(nil)} {
		if got := p.HandoffDue(Input{SessionID: "S1"}); got != "" {
			t.Fatalf("got %q", got)
		}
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
	serving(f.api).WriteTalked(&bytes.Buffer{}, Input{SessionID: "S1", TranscriptPath: path, Host: "100"}, "", FormatHook, Talk{})
	if len(f.bodies) < 2 {
		t.Fatalf("bodies = %v", f.bodies)
	}
	for _, b := range f.bodies {
		if b["hostSpace"] != process.Space() {
			t.Errorf("body without the host space: %v", b)
		}
	}
	if got := HostSpace(""); got != "" {
		t.Errorf("hostSpace without a host = %q", got)
	}
}

// 部品のほうが新しいとき、常駐が受けたなら常駐に任せ（1 度だけ伝えるのは常駐）、受けない古い常駐や常駐が無いときはフックが自分で AI に伝える
func TestTalkedTellsThePartMismatchWhenTheServerDoesNot(t *testing.T) {
	m := &aiwire.PartMismatch{Program: "Claude Code", Exe: "/old/matomezu", Version: "0.3.1", Remove: "claude plugin uninstall matomezu@matomezu"}
	var out bytes.Buffer
	serving(nil).WriteTalked(&out, Input{SessionID: "S1"}, "", FormatHook, Talk{PartMismatch: m})
	if !strings.Contains(out.String(), "/old/matomezu update") {
		t.Fatalf("without a server: %q", out.String())
	}
	var sent string
	seen := func(body []byte) ([]byte, error) {
		sent = string(body)
		return []byte(`{"partMismatchSeen":true}`), nil
	}
	out.Reset()
	serving(seen).WriteTalked(&out, Input{SessionID: "S1"}, "", FormatHook, Talk{PartMismatch: m})
	if out.String() != "" || !strings.Contains(sent, `"partMismatch":{"program":"Claude Code"`) {
		t.Fatalf("seen: out %q, sent %q", out.String(), sent)
	}
	old := func([]byte) ([]byte, error) { return []byte(`{}`), nil }
	out.Reset()
	serving(old).WriteTalked(&out, Input{SessionID: "S1"}, "", FormatHook, Talk{PartMismatch: m})
	if !strings.Contains(out.String(), "/old/matomezu update") {
		t.Fatalf("an old server: %q", out.String())
	}
}

func TestTalkedSeparatesSessionAndWorkspaceTitles(t *testing.T) {
	for _, name := range []string{"room M-0001", ""} {
		api := func([]byte) ([]byte, error) {
			return json.Marshal(map[string]string{"workTitle": "M-0001 room", "sessionTitle": name})
		}
		var session, workspace string
		p := renaming(api, func(_, n string) { workspace = n })
		p.RenameSession = func(id, n string) { session = id + " " + n }
		hook := Input{SessionID: "S"}
		var out bytes.Buffer
		p.WriteTalked(&out, hook, "", FormatHook, Talk{Titled: true})
		want := ""
		if name != "" {
			want = "S " + name
		}
		if workspace != "M-0001 room" || session != want || strings.Contains(out.String(), "sessionTitle") != (name != "") || strings.Contains(out.String(), "M-0001 room") {
			t.Fatal(workspace, session, out.String())
		}
		session, workspace = "", ""
		p.WorkTitle(hook)
		if workspace != "M-0001 room" || session != want {
			t.Fatal(workspace, session)
		}
	}
}

// Claude Code と Codex の、ターンを終えずに続けさせる答え
func TestKeepTurnGoing(t *testing.T) {
	var out bytes.Buffer
	KeepTurnGoing(&out, "go on")
	var got struct{ Decision, Reason string }
	if json.Unmarshal(out.Bytes(), &got) != nil || got.Decision != "block" || got.Reason != "go on" {
		t.Fatalf("%q", out.String())
	}
}
