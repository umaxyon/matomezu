package server

import (
	"github.com/umaxyon/matomezu/internal/aiwire"
	"testing"
	"time"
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
