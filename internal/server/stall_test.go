package server

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// 作業中のまま 12 分動かない AI は停滞し、窓に様子を知らせ、その AI に 1 度だけ知らせる。ツールを使って動いたら停滞が解け、また止まればまた知らせる
func TestStalledAIIsToldOnceUntilItUsesATool(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	var project string
	project = projectOf(t, s.URL)
	if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"鳥","lane":"Doing","assignees":["ひよこ"]}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
		t.Fatalf("ticket-add = %d %s", code, got)
	}
	lines := func() string {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		return strings.Join(hub.takeCallLines(a), "\n")
	}
	lines()
	stalled := func() bool { return hub.ParticipantLive()[a].Stalled }
	check := func(at time.Time) {
		t.Helper()
		if err := hub.CheckStalls(at); err != nil {
			t.Fatal(err)
		}
	}
	t0 := time.Now()
	notice := `matomezu (from plugin @matomezu/base): "You have had no movement for`
	check(t0.Add(5 * time.Minute))
	if stalled() || strings.Contains(lines(), notice) {
		t.Fatal("stalled before 12 minutes")
	}
	check(t0.Add(13 * time.Minute))
	if got := lines(); !stalled() || strings.Count(got, notice) != 1 || !strings.Contains(got, "wait-allow") {
		t.Fatalf("after 13 minutes: stalled %v, lines %s", stalled(), got)
	}
	check(t0.Add(14 * time.Minute))
	if got := lines(); !stalled() || strings.Contains(got, notice) {
		t.Fatalf("told twice: %s", got)
	}
	// ツールを使い終えた知らせで動いたとし、停滞が解ける。また 12 分止まれば、また知らせる
	if err := hub.HeardHookEvent("SA", aiProgram{}, aiwire.EventToolUsed, hookTool{}, t0.Add(15*time.Minute)); err != nil {
		t.Fatal(err)
	}
	if stalled() {
		t.Fatal("still stalled after a tool was used")
	}
	check(t0.Add(20 * time.Minute))
	if stalled() || strings.Contains(lines(), notice) {
		t.Fatal("stalled right after a tool was used")
	}
	check(t0.Add(28 * time.Minute))
	if got := lines(); !stalled() || strings.Count(got, notice) != 1 {
		t.Fatalf("not told again after it moved: %s", got)
	}
	// ツールを使った知らせでないコンテキストの量の知らせ（ターンの終わりなど）では、動いたとしない
	if err := hub.HeardHookEvent("SA", aiProgram{}, aiwire.EventTurnEnded, hookTool{}, t0.Add(29*time.Minute)); err != nil {
		t.Fatal(err)
	}
	if !stalled() {
		t.Fatal("a context use without a tool counted as moving")
	}
}

// 停滞・続行催促・マージ催促を知らせた覚えは常駐だけが持ち、常駐を起動し直すと消える（同じ置き場で作り直した常駐は、また知らせる）
func TestStallAndNudgesAreForgottenOnRestart(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	s, hub := joinWorld(t, store)
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	var project string
	project = projectOf(t, s.URL)
	if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"鳥","lane":"Doing","assignees":["ひよこ"],"makeCurrent":true}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
		t.Fatalf("ticket-add = %d %s", code, got)
	}
	lines := func() string {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		return strings.Join(hub.takeCallLines(a), "\n")
	}
	lines()
	stall := `matomezu (from plugin @matomezu/base): "You have had no movement for`
	goOn := `matomezu (from plugin @matomezu/base): "You are ending your turn while holding your current work`
	merge := `matomezu (from plugin @matomezu/base): "You ended your turn while holding your current work`
	told := func(at time.Time) string {
		t.Helper()
		if err := hub.CheckStalls(at); err != nil {
			t.Fatal(err)
		}
		return lines()
	}
	ended := func() string {
		t.Helper()
		if err := hub.HeardTurnBranch("SA", aiProgram{}, aiwire.TurnBranch{Branch: "feat/x", Only: 1, Head: "h1"}); err != nil {
			t.Fatal(err)
		}
		return lines()
	}
	nudged := func(when string) {
		t.Helper()
		if got, err := hub.TurnEndDue("SA"); err != nil || !strings.HasPrefix(got, goOn) {
			t.Fatalf("go-on nudge %s: %q %v", when, got, err)
		}
		if got := ended(); strings.Count(got, merge) != 1 {
			t.Fatalf("merge nudge %s: %s", when, got)
		}
	}
	t0 := time.Now()
	if got := told(t0.Add(13 * time.Minute)); strings.Count(got, stall) != 1 {
		t.Fatalf("stall before the restart: %s", got)
	}
	if got := told(t0.Add(14 * time.Minute)); strings.Contains(got, stall) {
		t.Fatalf("stall told twice before the restart: %s", got)
	}
	nudged("before the restart")
	if got, _ := hub.TurnEndDue("SA"); got != "" {
		t.Fatalf("go-on nudge twice before the restart: %q", got)
	}
	if got := ended(); strings.Contains(got, merge) {
		t.Fatalf("merge nudge twice before the restart: %s", got)
	}
	_, hub = joinWorld(t, store)
	if got := told(t0.Add(15 * time.Minute)); strings.Count(got, stall) != 1 {
		t.Fatalf("stall after the restart: %s", got)
	}
	nudged("after the restart")
}

// 停滞を知らせたあと、ターンが始まっただけ（ツールを使わない）では知らせた覚えは消えず、また止まっても 2 度は知らせない。
// 待つと答えた作業で利用者がまだ話していない間は停滞しない。承認待ちの AI 間メッセージがあっても停滞する
func TestStallIsNotToldAgainAfterOnlyATurnAndWaitsForTheUser(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	var project string
	project = projectOf(t, s.URL)
	if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"鳥","lane":"Doing","assignees":["ひよこ"],"waitingAssignees":["ひよこ"]}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
		t.Fatalf("ticket-add = %d %s", code, got)
	}
	lines := func() string {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		return strings.Join(hub.takeCallLines(a), "\n")
	}
	lines()
	stalled := func() bool { return hub.ParticipantLive()[a].Stalled }
	check := func(at time.Time) {
		t.Helper()
		if err := hub.CheckStalls(at); err != nil {
			t.Fatal(err)
		}
	}
	notice := `matomezu (from plugin @matomezu/base): "You have had no movement for`
	t0 := time.Now()
	// 待つと答えた作業: 利用者が話しかけるまでは停滞しない
	check(t0.Add(13 * time.Minute))
	if stalled() || strings.Contains(lines(), notice) {
		t.Fatal("stalled while waiting for the user's instructions")
	}
	hub.UserTalkedIn("SA")
	check(t0.Add(13 * time.Minute))
	if !stalled() || strings.Count(lines(), notice) != 1 {
		t.Fatal("not stalled after the user talked on the work")
	}
	// ターンが始まると停滞は解けるが、知らせた覚えは消えない
	call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"SA","woken":true}`, nil)
	if stalled() {
		t.Fatal("still stalled after a turn started")
	}
	t1 := time.Now()
	check(t1.Add(13 * time.Minute))
	if !stalled() || strings.Contains(lines(), notice) {
		t.Fatal("told again after only a turn")
	}
	// 承認待ちの AI 間メッセージがあっても、AI はそれを知らず待っていないので、停滞のまま
	hub.mu.Lock()
	hub.pending = append(hub.pending, pendingMessage{PendingMessage: PendingMessage{ID: "x", Receiver: a}})
	hub.mu.Unlock()
	check(t1.Add(14 * time.Minute))
	if !stalled() {
		t.Fatal("a message waiting for approval hid the stall")
	}
}

// 利用者にツールの許可を求めている間は停滞しない。許可を求めたあと、ツールを使わずにターンが終わったら（断られたなど）、また停滞になる。
// 許可を求めている印はツールごとに持ち、ほかのツールを使い終えても下りず、そのツールを使い終えた・ターンが始まったときに下りる。
// 量を添えない知らせ（POST /api/ai/context-use の event だけ）は、コンテキストの量を変えない
func TestAskingPermissionKeepsTheAIFromStalling(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	var project string
	project = projectOf(t, s.URL)
	if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"鳥","lane":"Doing","assignees":["ひよこ"]}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
		t.Fatalf("ticket-add = %d %s", code, got)
	}
	stalled := func() bool { return hub.ParticipantLive()[a].Stalled }
	check := func(at time.Time) {
		t.Helper()
		if err := hub.CheckStalls(at); err != nil {
			t.Fatal(err)
		}
	}
	heard := func(event, tool string, at time.Time) {
		t.Helper()
		if err := hub.HeardHookEvent("SA", aiProgram{}, event, hookTool{key: tool}, at); err != nil {
			t.Fatal(err)
		}
	}
	use := aiwire.ContextUse{Used: 5, AIScale: 10}
	t0 := time.Now()
	if err := hub.HeardContextUse("SA", aiProgram{}, use, t0); err != nil {
		t.Fatal(err)
	}
	heard(aiwire.EventToolUsed, "", t0)
	check(t0.Add(13 * time.Minute))
	if !stalled() {
		t.Fatal("not stalled after 13 minutes")
	}
	// 許可を求めた: 停滞が解け、許可を求めている間は停滞しない
	heard(aiwire.EventPermissionAsked, "A", t0.Add(14*time.Minute))
	if stalled() {
		t.Fatal("still stalled after it asked for permission")
	}
	check(t0.Add(40 * time.Minute))
	if stalled() {
		t.Fatal("stalled while asking the user for permission")
	}
	// 断られ、ツールを使わずにターンが終わった: また停滞になる
	heard(aiwire.EventTurnEnded, "", t0.Add(41*time.Minute))
	check(t0.Add(42 * time.Minute))
	if !stalled() {
		t.Fatal("not stalled after the turn ended without a tool")
	}
	// 量を添えずにツールを使い終えたと知らせる口（サブエージェントの中のフック）: 動いたとし、コンテキストの量は変えない
	call(t, "POST", s.URL+"/api/ai/context-use", `{"sessionId":"SA","event":"tool-used","tool":"X"}`, nil)
	if stalled() || hub.ParticipantLive()[a].ContextUse != use {
		t.Fatalf("after a tool without the context use: stalled %v, context %v", stalled(), hub.ParticipantLive()[a].ContextUse)
	}
	// ツール A の許可を待つ間に、並んだツール B を使い終えても、A の印は下りない。A を使い終えたら下りる
	t1 := time.Now()
	heard(aiwire.EventPermissionAsked, "A", t1)
	heard(aiwire.EventToolUsed, "B", t1)
	check(t1.Add(13 * time.Minute))
	if stalled() {
		t.Fatal("stalled while A waits for permission after B was used")
	}
	heard(aiwire.EventToolUsed, "A", t1)
	check(t1.Add(13 * time.Minute))
	if !stalled() {
		t.Fatal("not stalled 13 minutes after the permitted tool")
	}
	// 許可を求めたあと、ターンが始まったら（中断して利用者が話しかけたなど）、許可を求めている印は下りる
	heard(aiwire.EventPermissionAsked, "C", t1.Add(14*time.Minute))
	call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"SA"}`, nil)
	check(t1.Add(40 * time.Minute))
	if !stalled() {
		t.Fatal("not stalled after a turn started while it asked for permission")
	}
	// 長く待たせた問いに答えた（許した・断った・どの問いか分からない）: 答えた時点で呼ばれたと数え、答えたあとに始まった長いツールの間は停滞しない。
	// 答えてから 12 分動かなければ停滞する
	for i, tool := range []string{"D", ""} {
		t2 := t1.Add(time.Duration(i+1) * time.Hour)
		heard(aiwire.EventPermissionAsked, "D", t2)
		heard(aiwire.EventPermissionAnswered, tool, t2.Add(30*time.Minute))
		check(t2.Add(31 * time.Minute))
		if stalled() {
			t.Fatalf("stalled right after the user answered a long-waiting question (key %q)", tool)
		}
		check(t2.Add(43 * time.Minute))
		if !stalled() {
			t.Fatalf("not stalled 13 minutes after the answer (key %q)", tool)
		}
	}
	// 許可を求めている問いが無いときの答え（問いの無いときの割り込み）: 呼ばれたとは数えず、停滞のまま
	heard(aiwire.EventPermissionAnswered, "", t1.Add(3*time.Hour))
	if !stalled() {
		t.Fatal("not stalled after an answer with no question waiting")
	}
}

// 許可を求めている様子（askingPermission）は、窓の参加者の様子に載せ、変わったときに 1 度だけ知らせる。利用者が答えた知らせ（ツールの鍵があればその問い、
// 無ければ全部。合わなければどれも下ろさない）・ツールを使い終えた・ターンが終わった・始まったときに下ろす。context-use の口は permission-answered を受ける
func TestAskingPermissionIsToldToTheWindow(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	p := joinedIn(t, s.URL, "L1", "100", "S1", "ひよこ")
	live := watchEvents(hub, "participant-live")
	asking := func() bool { return hub.ParticipantLive()[p].AskingPermission }
	post := func(body string) {
		t.Helper()
		if got, _ := call(t, "POST", s.URL+"/api/ai/context-use", body, nil); got != "{}" {
			t.Fatalf("context-use %s = %q", body, got)
		}
	}
	// told は、知らせた様子それぞれの askingPermission
	told := func(want ...bool) {
		t.Helper()
		var got []bool
		for _, e := range live() {
			var l struct {
				Participant      string `json:"participant"`
				AskingPermission bool   `json:"askingPermission"`
			}
			if json.Unmarshal([]byte(e), &l) != nil || l.Participant != p {
				t.Fatalf("participant-live = %s", e)
			}
			got = append(got, l.AskingPermission)
		}
		if !slices.Equal(got, want) {
			t.Fatalf("participant-live askingPermission = %v, want %v", got, want)
		}
	}
	on, off := true, false
	live()
	// 2 つのツールの許可を求めた: 知らせは最初の 1 度だけ
	post(`{"sessionId":"S1","event":"permission-asked","tool":"A"}`)
	post(`{"sessionId":"S1","event":"permission-asked","tool":"B"}`)
	told(on)
	// A の問いに答えた: B が残るので下ろさない。B を使い終えたら下ろす
	post(`{"sessionId":"S1","event":"permission-answered","tool":"A"}`)
	if !asking() {
		t.Fatal("not asking while B waits")
	}
	told()
	post(`{"sessionId":"S1","event":"tool-used","tool":"B"}`)
	if asking() {
		t.Fatal("still asking after B was used")
	}
	told(off)
	// 鍵が合わない答えは、どの印も下ろさない（並んだサブエージェントの別の問いが待っているかもしれない）。その問いは使い終えたときに下りる
	post(`{"sessionId":"S1","event":"permission-asked","tool":"G"}`)
	post(`{"sessionId":"S1","event":"permission-answered","tool":"other"}`)
	if !asking() {
		t.Fatal("not asking after an answer to another question")
	}
	post(`{"sessionId":"S1","event":"tool-used","tool":"G"}`)
	told(on, off)
	// どの問いへの答えか分からない（鍵の無い）答えは、全部を下ろす
	post(`{"sessionId":"S1","event":"permission-asked","tool":"C"}`)
	post(`{"sessionId":"S1","event":"permission-asked","tool":"D"}`)
	post(`{"sessionId":"S1","event":"permission-answered"}`)
	told(on, off)
	// 下ろしたあとの答え・使い終えた知らせは、知らせ直さない
	post(`{"sessionId":"S1","event":"permission-answered"}`)
	post(`{"sessionId":"S1","event":"tool-used","tool":"D"}`)
	told()
	// ターンが終わった・始まったときも下ろす
	post(`{"sessionId":"S1","event":"permission-asked","tool":"E"}`)
	post(`{"sessionId":"S1","event":"turn-ended"}`)
	told(on, off)
	post(`{"sessionId":"S1","event":"permission-asked","tool":"F"}`)
	call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"S1"}`, nil)
	if asking() {
		t.Fatal("still asking after a turn started")
	}
	told(on, off)
}

// ターンを終えた AI のブランチにだけあるコミットがあり、作業中で利用者を待っていなければ、マージを催促する。同じ作業と先頭のコミットの組には続けて催促せず、
// 先頭が進むか作業が替われば催促し直す。催促したあとは、AI がツールを使うまで停滞の知らせを重ねない
func TestMergeNudgeIsToldOncePerHeadAndWork(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	var project string
	project = projectOf(t, s.URL)
	lines := func() string {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		return strings.Join(hub.takeCallLines(a), "\n")
	}
	lines()
	ended := func(head string, only int) string {
		t.Helper()
		if err := hub.HeardTurnBranch("SA", aiProgram{}, aiwire.TurnBranch{Branch: "feat/x", Only: only, Head: head}); err != nil {
			t.Fatal(err)
		}
		return lines()
	}
	nudge := `matomezu (from plugin @matomezu/base): "You ended your turn while holding your current work`
	if got := ended("h1", 2); strings.Contains(got, nudge) {
		t.Fatalf("nudged without a work: %s", got)
	}
	add := func(name string) {
		t.Helper()
		if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"`+name+`","lane":"Doing","assignees":["ひよこ"],"makeCurrent":true}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
			t.Fatalf("ticket-add = %d %s", code, got)
		}
		lines()
		// 今の作業を続けるよう促すまでは、マージを催促しない（TestGoOnNudgeIsGivenOncePerWork）
		if got, err := hub.TurnEndDue("SA"); err != nil || got == "" {
			t.Fatalf("no nudge to go on: %q %v", got, err)
		}
	}
	add("鳥")
	if got := ended("h1", 2); strings.Count(got, nudge) != 1 || !strings.Contains(got, "feat/x has 2 commits") {
		t.Fatalf("first nudge: %s", got)
	}
	if got := ended("h1", 2); strings.Contains(got, nudge) {
		t.Fatalf("nudged twice for the same head: %s", got)
	}
	if got := ended("h2", 0); strings.Contains(got, nudge) {
		t.Fatalf("nudged with no commits only on the branch: %s", got)
	}
	if got := ended("h2", 3); strings.Count(got, nudge) != 1 {
		t.Fatalf("not nudged for a new head: %s", got)
	}
	// 催促したあとは、ツールを使うまで停滞の知らせを重ねない
	if err := hub.CheckStalls(time.Now().Add(13 * time.Minute)); err != nil {
		t.Fatal(err)
	}
	if got := lines(); strings.Contains(got, "no movement for") {
		t.Fatalf("stall notice after a nudge: %s", got)
	}
	add("次")
	if got := ended("h2", 3); strings.Count(got, nudge) != 1 || !strings.Contains(got, "次") {
		t.Fatalf("not nudged for a new work: %s", got)
	}
}

// 作業中で利用者を待っていない AI がターンを終えようとすると、ターンの終わりのフックへの答え（TurnEndDue）で、作業ごとに 1 度だけ今の作業を続けるよう促す。
// 促したら停滞の知らせを重ねない。促すまでは、その作業にマージを催促しない
func TestGoOnNudgeIsGivenOncePerWork(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	var project string
	project = projectOf(t, s.URL)
	lines := func() string {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		return strings.Join(hub.takeCallLines(a), "\n")
	}
	due := func() string {
		t.Helper()
		got, err := hub.TurnEndDue("SA")
		if err != nil {
			t.Fatal(err)
		}
		return got
	}
	add := func(name string) {
		t.Helper()
		if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"`+name+`","lane":"Doing","assignees":["ひよこ"],"makeCurrent":true}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
			t.Fatalf("ticket-add = %d %s", code, got)
		}
		lines()
	}
	nudge := `matomezu (from plugin @matomezu/base): "You are ending your turn while holding your current work`
	if got := due(); got != "" {
		t.Fatalf("due without a work: %s", got)
	}
	add("鳥")
	if got := due(); !strings.HasPrefix(got, nudge) || !strings.Contains(got, "鳥") {
		t.Fatalf("first turn end: %s", got)
	}
	if got := due(); got != "" {
		t.Fatalf("nudged twice for the same work: %s", got)
	}
	if err := hub.CheckStalls(time.Now().Add(13 * time.Minute)); err != nil {
		t.Fatal(err)
	}
	if got := lines(); strings.Contains(got, "no movement for") {
		t.Fatalf("stall notice after a nudge: %s", got)
	}
	// 前の作業のコミットがブランチに残っていても、新しい作業には先に続けるよう促し、マージの催促はそのあと
	add("次")
	branch := func() string {
		t.Helper()
		if err := hub.HeardTurnBranch("SA", aiProgram{}, aiwire.TurnBranch{Branch: "feat/x", Only: 1, Head: "h1"}); err != nil {
			t.Fatal(err)
		}
		return lines()
	}
	merge := "has 1 commit that no other branch"
	if got := branch(); strings.Contains(got, merge) {
		t.Fatalf("a merge nudge before the nudge to go on: %s", got)
	}
	if got := due(); !strings.HasPrefix(got, nudge) || !strings.Contains(got, "次") {
		t.Fatalf("not nudged for a new work with commits on the branch: %s", got)
	}
	if got := branch(); !strings.Contains(got, merge) {
		t.Fatalf("no merge nudge after the nudge to go on: %s", got)
	}
	// 前の作業に戻っても、促し直さない
	var first string
	for id, r := range recordsOf(t, s.URL, "@matomezu/taskboard:ticket") {
		if r["name"] == "鳥" {
			first = id
		}
	}
	for _, args := range []string{`{"assignees":[]}`, `{"assignees":["ひよこ"],"makeCurrent":true}`} {
		if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-update","args":`+args+`,"on":{"record":"`+first+`"}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
			t.Fatalf("ticket-update %s = %d %s", args, code, got)
		}
	}
	lines()
	if got := due(); got != "" {
		t.Fatalf("nudged again after coming back to a work: %s", got)
	}
}

// 作業が替わった知らせは、窓の利用者が替えたときは利用者の頼みの印を付け、管理者でない AI が替えたときは付けない（窓でなく常駐が利用者として行った物にも付けない。TestHostMessageWakesTheAssignedAI）
func TestWorkChangeIsMarkedWhenTheUserChangesIt(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	b := joinedIn(t, s.URL, "LB", "101", "SB", "すずめ")
	noticeOf(t, s.URL, a)
	noticeOf(t, s.URL, b)
	var project string
	project = projectOf(t, s.URL)
	lines := func(p string) string {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		return strings.Join(hub.takeCallLines(p), "\n")
	}
	lines(a)
	lines(b)
	add := func(name, to string) string {
		return `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"` + project + `","name":"` + name + `","lane":"Doing","assignees":["` + to + `"]}}`
	}
	save := `{"action":"@matomezu/workflow:workflow-save","args":{"project":"` + project + `","change":{"kind":"git","git":"pr"}},"client":"c1"}`
	if code, got := postPerform(t, s.URL, save); code != 200 || !strings.Contains(got, `"ok":true`) {
		t.Fatalf("save workflow = %d %s", code, got)
	}
	if code, got := postPerform(t, s.URL, strings.TrimSuffix(add("鳥", "ひよこ"), "}")+`,"client":"c1"}`); code != 200 || !strings.Contains(got, `"ok":true`) {
		t.Fatalf("ticket-add = %d %s", code, got)
	}
	marked := `matomezu (from plugin @matomezu/base) (as your user's request): "Your current work is now`
	if got := lines(a); !strings.Contains(got, marked) {
		t.Fatalf("the user's change is not marked: %s", got)
	} else if !strings.Contains(got, "\n"+`matomezu (from plugin @matomezu/workflow): "Workflow instructions`) || !strings.Contains(got, "Before pushing to GitHub") || !strings.Contains(got, "open a PR") {
		t.Fatalf("missing instructions for the selected Git workflow: %s", got)
	}
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", add("次", "すずめ"), map[string]string{aiwire.ParticipantHeader: a}); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("ticket-add by an AI = %s", got)
	}
	got := lines(b)
	if !strings.Contains(got, `matomezu (from plugin @matomezu/base): "Your current work is now`) || strings.Contains(got, marked) {
		t.Fatalf("an AI's change is marked or not told: %s", got)
	}
	// 利用者が選んだ管理者のワークルームの AI が替えたら、印を付ける（自動で決まった管理者には付けない。上の「次」）
	roomA := ""
	for id, r := range recordsOf(t, s.URL, "@matomezu/base:workroom") {
		if r["name"] == "ひよこ" {
			roomA = id
		}
	}
	if _, got := postPerform(t, s.URL, `{"action":"@matomezu/base:admin-set","args":{"workroom":"`+roomA+`"},"on":{"record":"admin"},"lang":"ja","now":"2026-11-08T01:01:00.000Z"}`); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("admin-set = %s", got)
	}
	lines(b)
	byAdmin := `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"` + project + `","name":"三","lane":"Doing","assignees":["すずめ"],"makeCurrent":true}}`
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", byAdmin, map[string]string{aiwire.ParticipantHeader: a}); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("ticket-add by the administrator = %s", got)
	}
	if got := lines(b); !strings.Contains(got, `matomezu (from plugin @matomezu/base) (as your user's request): "Your current work`) {
		t.Fatalf("the chosen administrator's change is not marked: %s", got)
	}
}

// 作業中の AI が利用者を待ったまま 60 分動かなければ、待ち催促の郵便が 1 通だけ届き、ワークルームに催促した AI待機対象を覚える（常駐の覚えが消えても重ねない）。
// AI が生きていなくても（起こす知らせの通り道が無く有効時間を過ぎた）、閉じてよいかの確認の AI待機対象は催促する。AI待機対象に全部答えたら、郵便は既読にならずに答えた時点を持つ
func TestWaitNudgeIsSentOnceAndAnswered(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	var project string
	project = projectOf(t, s.URL)
	if code, got := postPerform(t, s.URL, `{"action":"@matomezu/workflow:workflow-save","args":{"project":"`+project+`","change":{"kind":"git","git":"none"}}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
		t.Fatalf("workflow save = %d %s", code, got)
	}
	if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"鳥","lane":"Doing","assignees":["ひよこ"]}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
		t.Fatalf("ticket-add = %d %s", code, got)
	}
	check := func(at time.Time) {
		t.Helper()
		if err := hub.CheckStalls(at); err != nil {
			t.Fatal(err)
		}
	}
	nudges := func() []map[string]any {
		var out []map[string]any
		for _, m := range recordsOf(t, s.URL, "@matomezu/base:mail") {
			if m["mail"] == "@matomezu/base:wait-nudge" {
				out = append(out, m)
			}
		}
		return out
	}
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:close-request-open","args":{"title":"閉じてよいか","checked":[],"unchecked":[]}}`, map[string]string{aiwire.ParticipantHeader: a}); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("close-request-open = %s", got)
	}
	t0 := time.Now()
	check(t0.Add(59 * time.Minute))
	if got := nudges(); len(got) != 0 {
		t.Fatalf("nudged before 60 minutes: %v", got)
	}
	hub.mu.Lock()
	alive, err := hub.aliveLocked(a, t0.Add(61*time.Minute))
	hub.mu.Unlock()
	if err != nil || alive {
		t.Fatalf("alive after 61 minutes = %v, %v", alive, err)
	}
	check(t0.Add(61 * time.Minute))
	got := nudges()
	if len(got) != 1 || got[0]["senderKind"] != "matomezu" {
		t.Fatalf("nudges after 60 minutes = %v", got)
	}
	// 常駐の覚えが消えても（起動し直したときと同じ）、同じ AI待機対象には重ねない
	hub.mu.Lock()
	hub.stalls = nil
	hub.mu.Unlock()
	check(t0.Add(62 * time.Minute))
	if got := nudges(); len(got) != 1 {
		t.Fatalf("nudged again: %v", got)
	}
	// AI待機対象に答えたら、答えた時点を持つ（既読にはしない）
	for id := range recordsOf(t, s.URL, "@matomezu/base:close-request") {
		if got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:close-request-withdraw","args":{},"on":{"record":"`+id+`"}}`, map[string]string{aiwire.ParticipantHeader: a}); !strings.Contains(got, `"ok":true`) {
			t.Fatalf("close-request-withdraw = %s", got)
		}
	}
	check(t0.Add(63 * time.Minute))
	got = nudges()
	props, _ := got[0]["props"].(map[string]any)
	if len(got) != 1 || props["answeredAt"] == nil || got[0]["seenAt"] != nil {
		t.Fatalf("after answering: %v", got)
	}
}

// ワークフローの守りで続きの催促を止めたプロジェクトでは、停滞の印は出し、AI には知らせない
func TestStallIsMarkedButNotToldWhenGoOnNudgeIsOff(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	project := projectOf(t, s.URL)
	for _, body := range []string{
		`{"action":"@matomezu/workflow:workflow-save","args":{"project":"` + project + `","change":{"kind":"guard","guard":"goOnNudge","on":false}}}`,
		`{"action":"@matomezu/taskboard:ticket-add","args":{"project":"` + project + `","name":"鳥","lane":"Doing","assignees":["ひよこ"]}}`,
	} {
		if code, got := postPerform(t, s.URL, body); code != 200 || !strings.Contains(got, `"ok":true`) {
			t.Fatalf("%s = %d %s", body, code, got)
		}
	}
	lines := func() string {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		return strings.Join(hub.takeCallLines(a), "\n")
	}
	lines()
	if err := hub.CheckStalls(time.Now().Add(13 * time.Minute)); err != nil {
		t.Fatal(err)
	}
	if got := lines(); !hub.ParticipantLive()[a].Stalled || got != "" {
		t.Fatalf("stalled %v, lines %s", hub.ParticipantLive()[a].Stalled, got)
	}
}

// 続きの催促を止めたプロジェクトでも、マージ催促は届く（促すまで待つ決まりは、促さないときは掛からない）。マージ催促を止めると届かない
func TestMergeNudgeComesWhenGoOnNudgeIsOff(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	project := projectOf(t, s.URL)
	perform := func(body string) {
		t.Helper()
		if code, got := postPerform(t, s.URL, body); code != 200 || !strings.Contains(got, `"ok":true`) {
			t.Fatalf("%s = %d %s", body, code, got)
		}
	}
	guard := func(name string, on bool) {
		perform(`{"action":"@matomezu/workflow:workflow-save","args":{"project":"` + project + `","change":{"kind":"guard","guard":"` + name + `","on":` + map[bool]string{true: "true", false: "false"}[on] + `}}}`)
	}
	guard("goOnNudge", false)
	perform(`{"action":"@matomezu/taskboard:ticket-add","args":{"project":"` + project + `","name":"鳥","lane":"Doing","assignees":["ひよこ"],"makeCurrent":true}}`)
	lines := func() string {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		return strings.Join(hub.takeCallLines(a), "\n")
	}
	lines()
	if got, err := hub.TurnEndDue("SA"); err != nil || got != "" {
		t.Fatalf("nudged to go on: %q %v", got, err)
	}
	ended := func(head string) string {
		t.Helper()
		if err := hub.HeardTurnBranch("SA", aiProgram{}, aiwire.TurnBranch{Branch: "feat/x", Only: 2, Head: head}); err != nil {
			t.Fatal(err)
		}
		return lines()
	}
	nudge := `matomezu (from plugin @matomezu/base): "You ended your turn while holding your current work`
	if got := ended("h1"); strings.Count(got, nudge) != 1 {
		t.Fatalf("no merge nudge: %s", got)
	}
	guard("mergeNudge", false)
	if got := ended("h2"); strings.Contains(got, nudge) {
		t.Fatalf("merge nudge while it is off: %s", got)
	}
}

// 起こす知らせの通り道が切れたままでも、ターンの途中なら窓に知らせ、ターンが終われば下ろす。通り道があるうちは知らせない
func TestWorkingWhileUnreachedIsToldToTheWindow(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	p := joinedIn(t, s.URL, "L1", "100", "S1", "ひよこ")
	post := func(event string) {
		t.Helper()
		if got, _ := call(t, "POST", s.URL+"/api/ai/context-use", `{"sessionId":"S1","event":"`+event+`","tool":"A"}`, nil); got != "{}" {
			t.Fatalf("%s = %q", event, got)
		}
	}
	working := func() bool { return hub.ParticipantLive()[p].WorkingUnreached }
	post("tool-used")
	if working() {
		t.Error("told while the line is not lost")
	}
	hub.mu.Lock()
	hub.wakeLostAt = map[string]time.Time{p: time.Now().Add(-wakeLostGrace)}
	hub.mu.Unlock()
	if !working() {
		t.Error("not told while a turn runs and the line is lost")
	}
	live := watchEvents(hub, "participant-live")
	post("turn-ended")
	if told := live(); working() || len(told) != 1 || strings.Contains(told[0], "workingUnreached") {
		t.Errorf("after the turn: working %v, told %v", working(), told)
	}
	post("tool-used")
	if told := live(); !working() || len(told) != 1 || !strings.Contains(told[0], `"workingUnreached":true`) {
		t.Errorf("working again: %v, told %v", working(), told)
	}
}
