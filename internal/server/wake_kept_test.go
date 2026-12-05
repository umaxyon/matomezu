package server

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// 渡せる通り道の無い間に入った知らせは、常駐を起動し直しても残り、その会話の新しいプロセスが通り道を開いたら渡る（M-0450 の再現）
func TestQueuedWakeOutlivesARestart(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	s, _ := joinWorld(t, store)
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	noticeOf(t, s.URL, a)
	if sent, _ := sendMessage(t, s.URL, a, "すずめ", "答え"); !sent.OK || !sent.Queued {
		t.Fatalf("sent = %+v", sent)
	}
	_, again := joinWorld(t, store)
	got := wakes(again, again.OpenWakesWith("300", "", "SB", WakeLimits{}))
	if len(got) != 1 || got[0] != `matomezu from AI "ひよこ": "答え"` {
		t.Fatalf("wakes = %q", got)
	}
	_, third := joinWorld(t, store)
	if got := wakes(third, third.OpenWakesWith("300", "", "SB", WakeLimits{})); len(got) != 0 {
		t.Fatalf("delivered twice: %q", got)
	}
}

// 通り道に貸したまま結果を受けずに起動し直した知らせは、もう一度渡る。起動し直したあとに振る番号は、残した知らせと重ならない
func TestLentWakeComesAgainAfterARestart(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	s, hub := joinWorld(t, store)
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	noticeOf(t, s.URL, a)
	sendMessage(t, s.URL, a, "すずめ", "一つ目")
	if _, ok := hub.nextWake(hub.OpenWakesWith("200", "", "SB", WakeLimits{}), time.Now()); !ok {
		t.Fatal("not lent")
	}
	s2, again := joinWorld(t, store)
	sendMessage(t, s2.URL, a, "すずめ", "二つ目")
	got := wakes(again, again.OpenWakesWith("200", "", "SB", WakeLimits{}))
	if strings.Join(got, "|") != `matomezu from AI "ひよこ": "一つ目"|matomezu from AI "ひよこ": "二つ目"` {
		t.Fatalf("wakes = %q", got)
	}
}

// /clear のあとの会話で参加した AI への知らせも、起動し直したあと、その AI のプログラムが立てたときのセッション id で開き直した通り道に渡る
func TestWakeForALaterSessionOutlivesARestart(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	s, hub := joinWorld(t, store)
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	line := hub.OpenWakesWith("200", "WSL", "S0", WakeLimits{})
	call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"S2","host":"200","hostSpace":"WSL"}`, nil)
	got, _ := call(t, "POST", s.URL+"/api/ai/join", `{"ai":"claude","model":"opus","env":"wsl-linux","link":"LB","sessionId":"S2"}`,
		map[string]string{aiwire.HostHeader: "200", aiwire.HostSessionHeader: "S2"})
	var joined Joined
	if json.Unmarshal([]byte(got), &joined) != nil || joined.Participant == "" {
		t.Fatalf("join = %s", got)
	}
	acceptIn(t, s.URL, joined.Participant, makeRoom(t, s.URL, "すずめ"))
	noticeOf(t, s.URL, a)
	hub.CloseWakes(line)
	if sent, _ := sendMessage(t, s.URL, a, "すずめ", "答え"); !sent.OK || !sent.Queued {
		t.Fatalf("sent = %+v", sent)
	}
	_, again := joinWorld(t, store)
	if got := wakes(again, again.OpenWakesWith("200", "WSL", "S0", WakeLimits{})); len(got) != 1 || !strings.Contains(got[0], "答え") {
		t.Fatalf("wakes = %q", got)
	}
}
