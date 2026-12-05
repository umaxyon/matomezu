package server

import (
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// 作業中のまま 12 分動かない AI は停滞し、窓に様子を知らせ、その AI に 1 度だけ知らせる。道具を使って動いたら停滞が解け、また止まればまた知らせる
func TestStalledAIIsToldOnceUntilItUsesATool(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	var project string
	for id := range recordsOf(t, s.URL, "@matomezu/taskboard:project") {
		project = id
	}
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
	// 道具を使い終えた知らせで動いたとし、停滞が解ける。また 12 分止まれば、また知らせる
	if err := hub.HeardHookEvent("SA", aiProgram{}, aiwire.EventToolUsed, t0.Add(15*time.Minute)); err != nil {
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
	// 道具を使った知らせでないコンテキストの量の知らせ（ターンの終わりなど）では、動いたとしない
	if err := hub.HeardHookEvent("SA", aiProgram{}, aiwire.EventTurnEnded, t0.Add(29*time.Minute)); err != nil {
		t.Fatal(err)
	}
	if !stalled() {
		t.Fatal("a context use without a tool counted as moving")
	}
}

// 停滞を知らせたあと、ターンが始まっただけ（道具を使わない）では知らせた覚えは消えず、また止まっても 2 度は知らせない。
// 承認待ちの AI 間メッセージがある間と、待つと答えた作業で利用者がまだ話していない間は停滞しない
func TestStallIsNotToldAgainAfterOnlyATurnAndWaitsForTheUser(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	var project string
	for id := range recordsOf(t, s.URL, "@matomezu/taskboard:project") {
		project = id
	}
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
	// 承認待ちの AI 間メッセージがある間は停滞しない
	hub.mu.Lock()
	hub.pending = append(hub.pending, pendingMessage{PendingMessage: PendingMessage{ID: "x", Receiver: a}})
	hub.mu.Unlock()
	check(t1.Add(14 * time.Minute))
	if stalled() {
		t.Fatal("stalled while a message waits for approval")
	}
}

// 利用者に道具の許可を求めている間は停滞しない。許可を求めたあと、道具を使わずにターンが終わったら（断られたなど）、また停滞になる。
// 許可を求めている印は、道具を使い終えた・ターンが始まったときにも下りる。量を添えない知らせ（POST /api/ai/context-use の event だけ）は、コンテキストの量を変えない
func TestAskingPermissionKeepsTheAIFromStalling(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	var project string
	for id := range recordsOf(t, s.URL, "@matomezu/taskboard:project") {
		project = id
	}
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
	heard := func(event string, at time.Time) {
		t.Helper()
		if err := hub.HeardHookEvent("SA", aiProgram{}, event, at); err != nil {
			t.Fatal(err)
		}
	}
	post := func(body string) {
		t.Helper()
		call(t, "POST", s.URL+"/api/ai/context-use", body, nil)
	}
	use := contextUse{Used: 5, AIScale: 10}
	t0 := time.Now()
	if err := hub.HeardContextUse("SA", aiProgram{}, use, t0); err != nil {
		t.Fatal(err)
	}
	heard(aiwire.EventToolUsed, t0)
	check(t0.Add(13 * time.Minute))
	if !stalled() {
		t.Fatal("not stalled after 13 minutes")
	}
	// 許可を求めた: 停滞が解け、許可を求めている間は停滞しない
	heard(aiwire.EventPermissionAsked, t0.Add(14*time.Minute))
	if stalled() {
		t.Fatal("still stalled after it asked for permission")
	}
	check(t0.Add(40 * time.Minute))
	if stalled() {
		t.Fatal("stalled while asking the user for permission")
	}
	// 断られ、道具を使わずにターンが終わった: また停滞になる
	heard(aiwire.EventTurnEnded, t0.Add(41*time.Minute))
	check(t0.Add(42 * time.Minute))
	if !stalled() {
		t.Fatal("not stalled after the turn ended without a tool")
	}
	// 量を添えずに道具を使い終えたと知らせる口（サブエージェントの中のフック）: 動いたとし、コンテキストの量は変えない
	post(`{"sessionId":"SA","event":"tool-used"}`)
	if stalled() || hub.ParticipantLive()[a].ContextUse != use {
		t.Fatalf("after a tool without the context use: stalled %v, context %v", stalled(), hub.ParticipantLive()[a].ContextUse)
	}
	// 許可を求めたあと、許されて道具を使い終えたら、許可を求めている印は下りる
	t1 := time.Now()
	heard(aiwire.EventPermissionAsked, t1)
	heard(aiwire.EventToolUsed, t1)
	check(t1.Add(13 * time.Minute))
	if !stalled() {
		t.Fatal("not stalled 13 minutes after the permitted tool")
	}
	// 許可を求めたあと、ターンが始まったら（中断して利用者が話しかけたなど）、許可を求めている印は下りる
	heard(aiwire.EventPermissionAsked, t1.Add(14*time.Minute))
	call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"SA"}`, nil)
	check(t1.Add(40 * time.Minute))
	if !stalled() {
		t.Fatal("not stalled after a turn started while it asked for permission")
	}
}
