package server

import (
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
)

// offscreen は、プロセス id host の AI の側の部品として、出ていないセッションの集まり sessions を伝える
func offscreen(t *testing.T, srv, host string, sessions ...string) {
	t.Helper()
	list := `"` + strings.Join(sessions, `","`) + `"`
	if len(sessions) == 0 {
		list = ""
	}
	if got, _ := call(t, "POST", srv+"/api/ai/offscreen", `{"host":"`+host+`","sessions":[`+list+`]}`, nil); got != "{}" {
		t.Fatalf("offscreen = %s", got)
	}
}

// 出ていないと伝えられたセッションの参加者は、通り道が届いていても lost で生きていない。その名前で頼むと断らず、引き継ぐかを利用者が選ぶ参加の要求になる。
// ほかのセッションだけになれば、届くに戻る。ほかのプログラムの伝えは、そのプログラムの集まりだけを入れ替える
func TestOffscreenSessionIsNotAliveUntilShownAgain(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	b := joinedIn(t, s.URL, "LB", "200", "S1", "すずめ")
	call(t, "GET", s.URL+"/api/ai/books", "", map[string]string{aiwire.ParticipantHeader: b}) // 呼ばれた: 参加の有効時間の内
	line := hub.OpenWakesWith("200", "", "", WakeLimits{})
	defer hub.CloseWakes(line)
	if got := hub.ParticipantLive()[b].Wake; got != engine.WakeReaches {
		t.Fatalf("shown: %q", got)
	}

	offscreen(t, s.URL, "200", "S1", "S9")
	offscreen(t, s.URL, "300", "S8") // ほかのプログラムの伝えは、200 の集まりを消さない
	if got := hub.ParticipantLive()[b].Wake; got != engine.WakeLost {
		t.Fatalf("offscreen: %q", got)
	}
	if alive, err := hub.alive(b, time.Now()); err != nil || alive {
		t.Fatalf("alive = %v, %v", alive, err)
	}
	asked, _ := call(t, "POST", s.URL+"/api/ai/join", joinWith("L2", "", `,"workroom":"すずめ","sessionId":"S2"`), nil)
	if !strings.Contains(asked, `"ok":true`) {
		t.Fatalf("join = %s", asked)
	}

	offscreen(t, s.URL, "200", "S9")
	if got := hub.ParticipantLive()[b].Wake; got != engine.WakeReaches {
		t.Fatalf("shown again: %q", got)
	}
}

// 送り直されないまま offscreenKeep を過ぎた伝えは忘れ、届くに戻る
func TestOffscreenIsForgottenWhenNotSentAgain(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	b := joinedIn(t, s.URL, "LB", "200", "S1", "すずめ")
	line := hub.OpenWakesWith("200", "", "", WakeLimits{})
	defer hub.CloseWakes(line)
	offscreen(t, s.URL, "200", "S1")
	if got := hub.ParticipantLive()[b].Wake; got != engine.WakeLost {
		t.Fatalf("offscreen: %q", got)
	}
	hub.mu.Lock()
	for p, set := range hub.offscreen {
		set.at = set.at.Add(-offscreenKeep - time.Second)
		hub.offscreen[p] = set
	}
	hub.mu.Unlock()
	hub.expireOffscreen()
	if got := hub.ParticipantLive()[b].Wake; got != engine.WakeReaches {
		t.Fatalf("forgotten: %q", got)
	}
}

// 出ていない間の起こす知らせは通り道に貸さずに持ち、また出たら流す
func TestOffscreenSessionGetsItsWakesWhenShownAgain(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	noticeOf(t, s.URL, a)
	line := hub.OpenWakesWith("200", "", "", WakeLimits{})
	defer hub.CloseWakes(line)
	wakes(hub, line) // 「参加しました」を流しておく

	offscreen(t, s.URL, "200", "SB")
	if sent, _ := sendMessage(t, s.URL, a, "すずめ", "やあ"); !sent.OK || !sent.Queued {
		t.Fatalf("sent = %+v", sent)
	}
	if got := wakes(hub, line); len(got) != 0 {
		t.Fatalf("lent while offscreen: %q", got)
	}
	offscreen(t, s.URL, "200")
	if got := wakes(hub, line); len(got) != 1 || !strings.Contains(got[0], "やあ") {
		t.Fatalf("wakes = %q", got)
	}
}

// あるプログラムの伝えが古くなったあと、ほかのプログラムが先に伝えても、古くなった集まりの参加者に待たせた知らせを流す
func TestOffscreenExpiredBeforeAnotherProgramTellsStillLetsWakesGo(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	noticeOf(t, s.URL, a)
	line := hub.OpenWakesWith("200", "", "", WakeLimits{})
	defer hub.CloseWakes(line)
	wakes(hub, line)
	offscreen(t, s.URL, "200", "SB")
	if sent, _ := sendMessage(t, s.URL, a, "すずめ", "やあ"); !sent.OK || !sent.Queued {
		t.Fatalf("sent = %+v", sent)
	}
	select { // 前の合図を捨てておく
	case <-line.ready:
	default:
	}
	hub.mu.Lock()
	for p, set := range hub.offscreen {
		set.at = set.at.Add(-offscreenKeep - time.Second)
		hub.offscreen[p] = set
	}
	hub.mu.Unlock()
	offscreen(t, s.URL, "300", "S8")
	select {
	case <-line.ready:
	default:
		t.Fatal("the line was not signalled")
	}
	if got := wakes(hub, line); len(got) != 1 || !strings.Contains(got[0], "やあ") {
		t.Fatalf("wakes = %q", got)
	}
}
