package server

import (
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
)

// 未配達のメッセージ（AI 未達）の数: held があれば後ろの物も数え、通り道が無ければ全部数える。通り道が切れてから lost になるまでの猶予の間・
// 役目を終えた物・会話が終わった参加者・準備中の参加者は数えない。数が変わったら窓に知らせた数（waitingShown）も変わる
func TestWaitingWakesCount(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	noticeOf(t, s.URL, b)
	now := time.Now()
	enqueue := func(lines ...string) {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		for _, line := range lines {
			hub.enqueueWake(wakeItem{participant: b, kind: wakeHost, line: line})
		}
	}
	count := func(want int, why string) {
		t.Helper()
		hub.mu.Lock()
		defer hub.mu.Unlock()
		if got := hub.waitingWakesLocked(b, time.Now(), hub.joinedParticipantsHeld()); got != want {
			t.Fatalf("%s: waiting %d, want %d", why, got, want)
		}
		if got := hub.waitingShown[b]; got != want {
			t.Fatalf("%s: shown %d, want %d", why, got, want)
		}
	}

	enqueue("matomezu: one", "matomezu: two")
	count(2, "no line has ever reached it")

	l := hub.OpenWakesWith("200", "", "", WakeLimits{Ahead: true})
	count(0, "a line reaches it")
	it, ok := hub.nextWake(l, now)
	if !ok {
		t.Fatal("nothing went out")
	}
	count(0, "lent")
	hub.AckWake(l.id, it.ID, aiwire.WakeHeld, now)
	enqueue("matomezu: three")
	count(3, "held, with the ones behind it")

	hub.CloseWakes(l)
	count(0, "the line is gone, within the grace")
	hub.mu.Lock()
	hub.wakeLostAt[b] = now.Add(-wakeLostGrace)
	hub.mu.Unlock()
	hub.recheckWakes()
	count(3, "lost")

	hub.mu.Lock()
	hub.enqueueWake(wakeItem{participant: b, kind: wakeAccepted, line: "matomezu: accepted"}) // 参加を伝えたあとなので役目を終えている
	hub.mu.Unlock()
	count(3, "a stale one")

	hub.mu.Lock()
	n := hub.participantNotes[b]
	n.Ended = true
	hub.participantNotes[b] = n
	hub.mu.Unlock()
	hub.recheckWakes()
	count(0, "the conversation ended")

	hub.mu.Lock()
	n.Ended, n.Told, n.BoundBy = false, false, ""
	hub.participantNotes[b] = n
	hub.mu.Unlock()
	hub.recheckWakes()
	count(0, "preparing")
}

// キューが変わらずに知らせが役目を終えたら（ここでは参加を伝えた知らせ）、参加者の見回りで数を知らせ直す
func TestWaitingWakesRecountOnSweep(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	noticeOf(t, s.URL, b)
	hub.mu.Lock()
	n := hub.participantNotes[b]
	n.Told, n.BoundBy = false, boundByJoin
	hub.participantNotes[b] = n
	hub.enqueueWake(wakeItem{participant: b, kind: wakeAccepted, line: "matomezu: accepted"})
	shown := hub.waitingShown[b]
	n.Told = true
	hub.participantNotes[b] = n
	hub.mu.Unlock()
	if shown != 1 {
		t.Fatalf("shown %d before it was told", shown)
	}
	if err := hub.SweepParticipants(); err != nil {
		t.Fatal(err)
	}
	hub.mu.Lock()
	defer hub.mu.Unlock()
	if got := hub.waitingShown[b]; got != 0 {
		t.Fatalf("shown %d after the sweep", got)
	}
}

// 決まり文で起こした（woken）なら、溜まっている物を全部、流し直さずに次の呼び出しの結果で渡し、通り道は届くと数える。
// AI が MCP 公開ツールを呼ばずにターンを終えたら、未配達のメッセージと数える。あとから届いた物では、また起こす
func TestWokenGoesByCall(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	noticeOf(t, s.URL, b)
	enqueue := func(line string) {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		hub.enqueueWake(wakeItem{participant: b, kind: wakeHost, line: line})
	}
	waiting := func(want int, why string) {
		t.Helper()
		hub.mu.Lock()
		defer hub.mu.Unlock()
		if got := hub.waitingWakesLocked(b, time.Now(), hub.joinedParticipantsHeld()); got != want || hub.waitingShown[b] != want {
			t.Fatalf("%s: waiting %d, shown %d, want %d", why, got, hub.waitingShown[b], want)
		}
	}
	wake := func(result string) {
		t.Helper()
		for l := range hub.wakeLines {
			it, ok := hub.nextWake(l, time.Now())
			if !ok {
				t.Fatal("nothing went out")
			}
			hub.AckWake(l.id, it.ID, result, time.Now())
		}
	}
	l := hub.OpenWakesWith("200", "", "", WakeLimits{})
	enqueue("matomezu: one")
	wake(aiwire.WakeAbsent)
	enqueue("matomezu: two")
	enqueue("matomezu: three")
	wake(aiwire.WakeWoken)
	if _, ok := hub.nextWake(l, time.Now().Add(time.Hour)); ok {
		t.Fatal("a notice went out after the conversation was woken")
	}
	hub.mu.Lock()
	reaches := hub.wakeReachLocked(b)
	hub.mu.Unlock()
	if reaches != engine.WakeReaches {
		t.Fatalf("reach = %q", reaches)
	}
	waiting(0, "woken")
	ended := func() {
		t.Helper()
		if err := hub.HeardHookEvent("SB", aiProgram{}, aiwire.EventTurnEnded, hookTool{}, time.Now()); err != nil {
			t.Fatal(err)
		}
	}
	ended()
	waiting(3, "the turn ended without a call")
	if _, ok := hub.nextWake(l, time.Now().Add(time.Hour)); ok {
		t.Fatal("woken again for the same notices")
	}
	enqueue("matomezu: four")
	wake(aiwire.WakeWoken)
	waiting(0, "woken by a later notice")
	hub.mu.Lock()
	late := hub.waitingWakesLocked(b, time.Now().Add(wakeUnreadAfter), hub.joinedParticipantsHeld())
	hub.mu.Unlock()
	if late != 4 {
		t.Fatalf("nobody told the end of the turn: waiting %d", late)
	}
	got := noticeOf(t, s.URL, b)
	at := []int{strings.Index(got, "one"), strings.Index(got, "two"), strings.Index(got, "three"), strings.Index(got, "four")}
	if at[0] < 0 || !slices.IsSorted(at) {
		t.Fatalf("notice = %q", got)
	}
	ended()
	waiting(0, "read")
}

// 起こす決まり文だけで始まったターンは、利用者の話しかけではない（何度でも）。利用者の文が混じれば話しかけ
func TestWokenByTheCallText(t *testing.T) {
	t.Parallel()
	_, hub := joinWorld(t, joinStore(t))
	for range 2 {
		if !hub.WokenBy(aiwire.WakeCallText + "\n") {
			t.Fatal("the call text")
		}
	}
	if hub.WokenBy(aiwire.WakeCallText + "\nhello") {
		t.Fatal("the user's text with it")
	}
}
