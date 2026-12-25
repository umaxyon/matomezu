package server

import (
	"fmt"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"strings"
	"testing"
	"time"
)

// worktree 重複通知は、ほかの参加者の居る worktree を編集したときにだけ、編集した AI には答えで、居る AI には次の呼び出しの返事で、組ごとに 1 度だけ届く
func TestWorktreeNudgeIsToldOncePerPairWhenEditingWhereAnotherIs(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	noticeOf(t, s.URL, a)
	noticeOf(t, s.URL, b)
	lines := func(id string) string {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		return strings.Join(hub.takeCallLines(id), "\n")
	}
	lines(a)
	lines(b)
	edit := func(at, to string) string {
		t.Helper()
		got, err := hub.HeardWorktreeEdit("SA", aiProgram{}, &aiwire.Worktree{Local: at}, aiwire.Worktree{Local: to}, false, time.Now())
		if err != nil {
			t.Fatal(err)
		}
		return got
	}
	if got := edit("A", "W"); got != "" {
		t.Fatalf("told while nobody is in the worktree: %s", got)
	}
	if err := hub.HeardWorktreeAt("SB", aiProgram{}, aiwire.Worktree{Local: "W"}); err != nil {
		t.Fatal(err)
	}
	// 居る所が同じなだけ（a は自分の居る A を編集する）では知らせない
	if err := hub.HeardWorktreeAt("SB", aiProgram{}, aiwire.Worktree{Local: "A"}); err != nil {
		t.Fatal(err)
	}
	if got := edit("A", "A"); !strings.Contains(got, "workroom すずめ is working too") {
		t.Fatalf("the AI that edited where another is was not told: %q", got)
	}
	if got := lines(b); !strings.Contains(got, "workroom ひよこ started editing files") {
		t.Fatalf("the AI in the worktree was not told: %q", got)
	}
	if got := edit("A", "A"); got != "" {
		t.Fatalf("told twice for the same pair: %s", got)
	}
	// 相手が編集しても、同じ組には知らせ直さない
	got, err := hub.HeardWorktreeEdit("SB", aiProgram{}, nil, aiwire.Worktree{Local: "A"}, false, time.Now())
	if err != nil || got != "" {
		t.Fatalf("told again when the other edited: %q %v", got, err)
	}
	if got := lines(a); strings.Contains(got, "started editing") {
		t.Fatalf("told the pair again: %s", got)
	}
}

// サブエージェントが編集したら、答え（サブエージェントに渡る）のほかに、親の会話にも次の呼び出しの結果で別の文を 1 度だけ渡す。サブエージェントの居る所は、親の会話の居る所にしない
func TestWorktreeNudgeOfASubagentIsAlsoToldToItsConversation(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	noticeOf(t, s.URL, a)
	noticeOf(t, s.URL, b)
	if err := hub.HeardWorktreeAt("SB", aiProgram{}, aiwire.Worktree{Local: "W"}); err != nil {
		t.Fatal(err)
	}
	edit := `{"sessionId":"SA","host":"100","at":{"local":"SUB"},"edit":{"local":"W"},"subagent":"C1"}`
	if got, _ := call(t, "POST", s.URL+"/api/ai/worktree-edit", edit, nil); !strings.Contains(got, "You are editing files") || strings.Contains(got, "Your subagent") {
		t.Fatalf("the subagent was not told: %q", got)
	}
	if got := noticeOf(t, s.URL, a); !strings.Contains(got, "Your subagent is editing files") || !strings.Contains(got, "workroom すずめ is working too") {
		t.Fatalf("the conversation was not told: %q", got)
	}
	if got, _ := call(t, "POST", s.URL+"/api/ai/worktree-edit", edit, nil); strings.Contains(got, "notice") {
		t.Fatalf("told again: %q", got)
	}
	if got := noticeOf(t, s.URL, a); got != "" {
		t.Fatalf("the conversation was told again: %q", got)
	}
	hub.mu.Lock()
	defer hub.mu.Unlock()
	if at, ok := hub.worktreeAt[a]; ok {
		t.Fatalf("the subagent's worktree was taken as the conversation's: %+v", at)
	}
}

// 環境（プロセス id の範囲の印）が違う参加者どうしは、環境をまたぐ値でだけ比べる
func TestSameWorktreeComparesCrossValuesAcrossSpaces(t *testing.T) {
	t.Parallel()
	a := aiwire.Worktree{Local: "L1", Cross: "C"}
	if !sameWorktree(worktreeValue{a, "s"}, worktreeValue{aiwire.Worktree{Local: "L1"}, "s"}) {
		t.Fatal("same space, same local: not the same")
	}
	if sameWorktree(worktreeValue{a, "s"}, worktreeValue{aiwire.Worktree{Local: "L1"}, "t"}) {
		t.Fatal("other space, same local only: the same")
	}
	if !sameWorktree(worktreeValue{a, "s"}, worktreeValue{aiwire.Worktree{Local: "L2", Cross: "C"}, "t"}) {
		t.Fatal("other space, same cross: not the same")
	}
	if sameWorktree(worktreeValue{aiwire.Worktree{Local: "L"}, "s"}, worktreeValue{aiwire.Worktree{Local: "M"}, "t"}) {
		t.Fatal("no cross values: the same")
	}
}

// セッションのプロセスを名乗らない AI（1 つのプロセスがいくつもの会話を持つ Grok Build など）とも、フックが伝えた環境で比べる
func TestWorktreeNudgeComparesTheSpaceTheHookTells(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	noticeOf(t, s.URL, a)
	noticeOf(t, s.URL, b)
	hub.mu.Lock()
	n := hub.participantNotes[b]
	n.SessionPid, n.SessionPidSpace = "", "s"
	hub.participantNotes[b] = n
	hub.mu.Unlock()
	edit := func(space string) string {
		t.Helper()
		got, err := hub.HeardWorktreeEdit("SA", aiProgram{"100", space}, nil, aiwire.Worktree{Local: "W"}, false, time.Now())
		if err != nil {
			t.Fatal(err)
		}
		return got
	}
	if err := hub.HeardWorktreeAt("SB", aiProgram{"200", "s"}, aiwire.Worktree{Local: "W"}); err != nil {
		t.Fatal(err)
	}
	if got := edit("t"); got != "" {
		t.Fatalf("told across spaces by the local value: %q", got)
	}
	if got := edit("s"); !strings.Contains(got, "workroom すずめ is working too") {
		t.Fatalf("not told in the space the hook told: %q", got)
	}
}

// 常駐の入口を通しても同じ: ターンが終わった知らせの worktree が居る所になり、編集の知らせ（edit の無い物は断る）に文で答える。
// 守りで止めた組は知らせ済みにせず、生きていない相手には知らせず、抜けた参加者の居る所と組は片付ける
func TestWorktreeEditOverTheAPI(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	noticeOf(t, s.URL, a)
	noticeOf(t, s.URL, b)
	lines := func(id string) string {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		return strings.Join(hub.takeCallLines(id), "\n")
	}
	lines(a)
	lines(b)
	post := func(path, body string) string {
		t.Helper()
		got, _ := call(t, "POST", s.URL+path, body, nil)
		return got
	}
	post("/api/ai/context-use", `{"sessionId":"SB","host":"200","event":"turn-ended","worktree":{"local":"W"}}`)
	// 同じ所に居るだけ（誰も編集していない）では、どちらにも知らせない
	post("/api/ai/context-use", `{"sessionId":"SA","host":"100","event":"turn-ended","worktree":{"local":"W"}}`)
	if got := lines(a) + lines(b); strings.Contains(got, "worktree") {
		t.Fatalf("told without an edit: %s", got)
	}
	if got := post("/api/ai/worktree-edit", `{"sessionId":"SA","host":"100","edit":{"local":""}}`); !strings.Contains(got, "edit") {
		t.Fatalf("an edit without a value was not refused: %s", got)
	}
	// 生きていない相手には知らせない（知らせ済みにもしない）
	if got, err := hub.HeardWorktreeEdit("SA", aiProgram{}, nil, aiwire.Worktree{Local: "W"}, false, time.Now().Add(48*time.Hour)); err != nil || got != "" {
		t.Fatalf("told about an AI that is not alive: %q %v", got, err)
	}
	project := projectOf(t, s.URL)
	guard := func(on string) {
		t.Helper()
		if code, got := postPerform(t, s.URL, `{"action":"@matomezu/workflow:workflow-save","args":{"project":"`+project+`","change":{"kind":"guard","guard":"worktreeNudge","on":`+on+`}}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
			t.Fatalf("guard = %d %s", code, got)
		}
	}
	for _, room := range []string{"ひよこ", "すずめ"} {
		if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"`+room+`","lane":"Doing","assignees":["`+room+`"],"makeCurrent":true}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
			t.Fatalf("ticket-add = %d %s", code, got)
		}
	}
	guard("false")
	edit := `{"sessionId":"SA","host":"100","edit":{"local":"W"}}`
	if got := post("/api/ai/worktree-edit", edit); strings.Contains(got, "notice") {
		t.Fatalf("told while the guard is off: %s", got)
	}
	guard("true")
	if got := post("/api/ai/worktree-edit", edit); !strings.Contains(got, "workroom すずめ is working too") {
		t.Fatalf("not told once the guard is on again: %s", got)
	}
	if got := lines(b); !strings.Contains(got, "workroom ひよこ started editing files") {
		t.Fatalf("the AI in the worktree was not told: %q", got)
	}
	if err := hub.leave(b, "test"); err != nil {
		t.Fatal(err)
	}
	if err := hub.CheckStalls(time.Now()); err != nil {
		t.Fatal(err)
	}
	hub.mu.Lock()
	defer hub.mu.Unlock()
	if _, ok := hub.worktreeAt[b]; ok || len(hub.worktreeTold) != 0 {
		t.Fatalf("kept the place or the pair of the AI that left: %v %v", hub.worktreeAt, hub.worktreeTold)
	}
}

// 同機ホストの参加者の居る worktree（環境をまたぐ値）を編集したら、編集した AI にだけ、相手のホストエイリアスつきで組ごとに 1 度知らせる。
// 守りで止めた組は知らせ済みにしない。機の鍵が無い・違うホストには問わず、問われても答えない
func TestWorktreeNudgeReachesSameMachineHosts(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name, ma, mb string
		forced       bool // a だけが b を同機ホストと見る（b は答えないはず）
		told         bool
	}{
		{"same", "m1", "m1", false, true},
		{"no key", "", "", false, false},
		{"other key", "m1", "m2", false, false},
		{"asked by a host that is not a same-machine host", "m1", "", true, false},
	} {
		as, bs, a, b := pairedWorldsOn(t, c.ma, c.mb)
		pa := joinedIn(t, as.URL, "LA", "100", "SA", "ひよこ")
		pb := joinedIn(t, bs.URL, "LB", "200", "SB", "すずめ")
		noticeOf(t, as.URL, pa)
		noticeOf(t, bs.URL, pb)
		bID := a.HostPeers().Paired[0].HostID
		switch {
		case c.told:
			waitFor(t, "a sees b as a same-machine host", func() bool { a.CheckPeers(); return a.sameMachinePeer(bID) })
			waitFor(t, "b sees a as a same-machine host", func() bool { b.CheckPeers(); return b.sameMachinePeer(b.HostPeers().Paired[0].HostID) })
		case c.forced:
			e := a.entrance.Load()
			e.peers.mu.Lock()
			e.peers.live[bID].sameMachine = true
			e.peers.mu.Unlock()
		default:
			a.CheckPeers()
			if a.sameMachinePeer(bID) {
				t.Fatalf("%s: a same-machine host", c.name)
			}
		}
		if err := b.HeardWorktreeAt("SB", aiProgram{}, aiwire.Worktree{Local: "LB", Cross: "C"}); err != nil {
			t.Fatal(err)
		}
		edit := func() string {
			t.Helper()
			got, err := a.HeardWorktreeEdit("SA", aiProgram{}, nil, aiwire.Worktree{Local: "LA", Cross: "C"}, true, time.Now())
			if err != nil {
				t.Fatal(err)
			}
			return got
		}
		if !c.told {
			if got := edit(); got != "" {
				t.Fatalf("%s: told about a host that is not a same-machine host: %s", c.name, got)
			}
			continue
		}
		project := projectOf(t, as.URL)
		guard := func(on string) {
			t.Helper()
			if code, got := postPerform(t, as.URL, `{"action":"@matomezu/workflow:workflow-save","args":{"project":"`+project+`","change":{"kind":"guard","guard":"worktreeNudge","on":`+on+`}}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
				t.Fatalf("guard = %d %s", code, got)
			}
		}
		if code, got := postPerform(t, as.URL, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"ひよこ","lane":"Doing","assignees":["ひよこ"],"makeCurrent":true}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
			t.Fatalf("ticket-add = %d %s", code, got)
		}
		guard("false")
		if got := edit(); got != "" {
			t.Fatalf("told while the guard is off: %s", got)
		}
		guard("true")
		got := edit()
		if !strings.Contains(got, "workroom すずめ on host "+aliasIn(t, a)+" is working too") {
			t.Fatalf("the editor was not told about the same-machine host: %q", got)
		}
		// 編集したのはサブエージェントなので、親の会話にも別の文を渡す
		if got := noticeOf(t, as.URL, pa); !strings.Contains(got, "Your subagent is editing files") || !strings.Contains(got, "on host "+aliasIn(t, a)) {
			t.Fatalf("the conversation was not told about the same-machine host: %q", got)
		}
		if again := edit(); again != "" {
			t.Fatalf("told twice: %s", again)
		}
		b.mu.Lock()
		lines := strings.Join(b.takeCallLines(pb), "\n")
		b.mu.Unlock()
		if strings.Contains(lines, "started editing") {
			t.Fatalf("told the AI that is only there on the other host: %s", lines)
		}
	}
}

// 同機ホストの答えは、ワークルームの名前に合う物だけを、数の上限まで読む
func TestReadFarRooms(t *testing.T) {
	t.Parallel()
	got := readFarRooms([]farRoom{{""}, {"a\nb"}, {"a\x1b[2J"}, {strings.Repeat("x", 200)}, {"すずめ"}})
	if len(got) != 2 || got[0].Name != "a b" || got[1].Name != "すずめ" {
		t.Fatalf("rooms %q", got)
	}
	var many []farRoom
	for i := range worktreeFarRoomsMax + 5 {
		many = append(many, farRoom{fmt.Sprintf("r%d", i)})
	}
	if got := readFarRooms(many); len(got) != worktreeFarRoomsMax {
		t.Fatalf("%d rooms", len(got))
	}
}
