package server

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
)

// 渡せる通り道の無い間に入った知らせは、常駐を起動し直しても残り、その会話の新しいプロセスが通り道を開いたら渡る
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
	if len(got) != 1 || got[0] != `matomezu from AI "ひよこ": "答え"`+messageWorkflow {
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
	if strings.Join(got, "|") != `matomezu from AI "ひよこ": "一つ目"`+messageWorkflow+`|matomezu from AI "ひよこ": "二つ目"`+messageWorkflow {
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

// 承認待ちは、常駐を起動し直しても残り、承認できる。残した承認待ちの封筒は覚え直すので、同じ封筒をほかのホストが送り直しても二重に入らない
func TestPendingOutlivesARestart(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	s, hub := joinWorld(t, store)
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	fromHost(hub, b, "m1", "hi")
	s2, again := joinWorld(t, store)
	got := pendingNow(again)
	if len(got) != 1 || got[0].ID != "m1" || got[0].Receiver != b || got[0].SenderHostName != "h2" || got[0].toRoom != "すずめ" ||
		got[0].rallyKey() != (rallyKey{fromHost: "H2", fromRoom: "ひよこ", to: b}) {
		t.Fatalf("pending = %+v", got)
	}
	fromHost(again, b, "m1", "hi")
	if n := len(pendingNow(again)); n != 1 {
		t.Fatalf("pending after the resend = %d", n)
	}
	if out := answerPending(t, s2.URL, "/api/message/approve", "m1"); !strings.Contains(out, `"ok":true`) {
		t.Fatalf("approve = %s", out)
	}
	_, third := joinWorld(t, store)
	if len(pendingNow(third)) != 0 {
		t.Fatalf("pending came back after the approval: %+v", pendingNow(third))
	}
	if got := wakesWith(third, "200", aiwire.AsUserMark+`: "hi"`); len(got) != 1 {
		t.Fatalf("messages = %q", got)
	}
}

// リプライを待つ 1 通と、承認を待つかもしれない 1 通は、常駐を起動し直しても、入れた順と中身のまま残る
func TestReplyAndApprovalWaitsOutliveARestart(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	_, hub := joinWorld(t, store)
	to := engine.ReceiverDestination{Receiver: "@x/y:r", On: "o1"}
	spent := 3
	sent := pendingReceive{envelope: "e1", to: to, args: json.RawMessage(`{"a":1}`), participant: "p1", pairedHost: "H2", from: engine.PayloadSender{Kind: "ai", Workroom: "w"},
		inReplyTo: "q0", hops: 2, fromWindow: true, spent: &spent, undelivered: &to, plugin: "@x/y"}
	hub.mu.Lock()
	hub.keepReplyHeld("q1", replyWait{to: to, recipient: "p1", plugin: "@x/y"})
	hub.keepReplyHeld("q2", replyWait{peer: "H2"})
	hub.undeliveredWaits.keep(undeliveredWaitKey("H2", "e1"), sent, undeliveredWaitsMax)
	for _, kept := range []*pendingReceive{keepWake(wakeItem{failed: &sent, undelivered: true}).item().failed, keepPending(pendingMessage{failed: &sent}).pending().failed} {
		if kept == nil || kept.envelope != "e1" || kept.undelivered == nil || *kept.undelivered != to || *kept.spent != 3 || kept.participant != "p1" {
			t.Fatalf("the undelivered kept with the message = %+v", kept)
		}
	}
	if !keepWake(wakeItem{undelivered: true}).item().undelivered {
		t.Fatal("the mark of the undelivered was lost")
	}
	hub.mu.Unlock()
	_, again := joinWorld(t, store)
	again.mu.Lock()
	defer again.mu.Unlock()
	var keys []string
	again.replies.each(func(k string, _ replyWait) { keys = append(keys, k) })
	if w, _ := again.replies.get("q1"); strings.Join(keys, ",") != "q1,q2" || w != (replyWait{to: to, recipient: "p1", plugin: "@x/y"}) {
		t.Fatalf("replies = %q %+v", keys, w)
	}
	r, ok := again.undeliveredWaits.get(undeliveredWaitKey("H2", "e1"))
	if !ok || r.spent == nil || *r.spent != 3 || r.undelivered == nil || *r.undelivered != to || string(r.args) != `{"a":1}` ||
		r.envelope != "e1" || r.participant != "p1" || r.pairedHost != "H2" || r.from != sent.from || r.inReplyTo != "q0" || r.hops != 2 || !r.fromWindow || r.plugin != "@x/y" {
		t.Fatalf("approval wait = %+v (ok %v)", r, ok)
	}
}

// 未配達のメッセージは、常駐を起動し直しても、送った順のまま残り、送り直す間が立つ
func TestHeldMessagesOutliveARestart(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	_, hub := joinWorld(t, store)
	slowRetries(hub)
	now := time.Now()
	for _, id := range []string{"h1", "h2"} {
		d := delivery{toHost: "H2", host: "h2", from: "p1", envelope: Envelope{ID: id, From: WorkroomAddress{Workroom: "ひよこ"}, To: WorkroomAddress{Host: "H2", Workroom: "すずめ"}, Text: id, Sender: "ai"}}
		if sent, added := hub.addHeldMessage(d, now, MessageSent{Reason: reasonUnreachable}); !sent.OK || !added {
			t.Fatalf("held %s = %+v", id, sent)
		}
	}
	_, again := joinWorld(t, store)
	held, _ := again.heldRows()
	rows := held["H2"]
	if len(rows) != 2 || rows[0].ID != "h1" || rows[1].ID != "h2" || rows[0].To != "すずめ" {
		t.Fatalf("held = %+v", rows)
	}
	again.hostQueues.mu.Lock()
	hq := again.hostQueues.held["H2"]
	m := hq.items[0]
	timed := hq.timer != nil
	again.hostQueues.mu.Unlock()
	if !timed || m.d.from != "p1" || m.d.host != "h2" || !m.heldAt.Equal(now) {
		t.Fatalf("held item = %+v (timer %v)", m, timed)
	}
	again.DropHeldMessage("H2", "h1")
	_, third := joinWorld(t, store)
	if held, _ := third.heldRows(); len(held["H2"]) != 1 {
		t.Fatalf("held after the drop = %+v", held)
	}
}

// ペアリングを解いたら、そのホストから届いた承認待ちは知らせずに消える
func TestUnpairingDropsThePending(t *testing.T) {
	t.Parallel()
	as, bs, a, b := pairedWorlds(t)
	lb := aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	if sent := sendTo(t, as.URL, s1, lb, "s2", "やあ"); !sent.OK {
		t.Fatalf("sent = %+v", sent)
	}
	if n := len(pendingNow(b)); n != 1 {
		t.Fatalf("pending = %d", n)
	}
	rec := b.pairedHostRecords()[0]
	if out, err := b.Perform(performOne("@matomezu/network:paired-host-remove", json.RawMessage(`{}`), &engine.On{Record: rec.ID})); err != nil || !out.OK {
		t.Fatalf("remove = %+v, %v", out, err)
	}
	waitFor(t, "B drops the pending", func() bool { return len(pendingNow(b)) == 0 })
}

// 起動し直したあと、残した物が運んだ封筒は、ほかのホストが送り直しても二重に入らない: キューだけに残る知らせ・承認待ちだけに残る物・運ばれたキャンセル、のそれぞれ
func TestKeptEnvelopesAreSeenAfterARestart(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	s, hub := joinWorld(t, store)
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	fromHost(hub, b, "p1", "承認待ちだけ")
	queued := remoteDelivery(b, "q1", "キューだけ")
	queued.asUser = true
	cancel := Envelope{ID: "c1", Cancel: "x1", From: WorkroomAddress{Host: "H2", Workroom: "ひよこ"}, Text: "取り消し"}
	hub.mu.Lock()
	hub.deliver(queued)
	keep := func(id string) {
		hub.sentAway.keep(sentAwayKey("H2", id), sentAway{from: b, to: "ひよこ", gist: "頼み"}, seenEnvelopesMax)
	}
	keep("x1")
	keep("x2")
	hub.receiveCancelHeld(cancel, "h2")
	hub.mu.Unlock()
	_, again := joinWorld(t, store)
	again.mu.Lock()
	again.deliver(queued)
	again.deliver(remoteDelivery(b, "p1", "承認待ちだけ"))
	again.receiveCancelHeld(cancel, "h2")
	// 送った控えも残るので、起動し直したあとに初めて届いたキャンセルも知らせる
	again.receiveCancelHeld(Envelope{ID: "c2", Cancel: "x2", From: cancel.From}, "h2")
	again.mu.Unlock()
	got := wakesWith(again, "200", "")
	if len(got) != 3 || !strings.Contains(got[0], "キューだけ") || !strings.Contains(got[1], `cancelled message "x1"`) || !strings.Contains(got[2], `cancelled message "x2"`) {
		t.Fatalf("wakes = %q", got)
	}
	if n := len(pendingNow(again)); n != 1 {
		t.Fatalf("pending = %d", n)
	}
}

// clearedTwice は、MCP を会話 SA で立て、/clear のあとの会話 SB で通り道を開き、もう一度 /clear して会話 SC に居る AI「すずめ」（プロセス id 200）と、
// それに知らせを送る AI「ひよこ」を置き、通り道を閉じる。ひよこの参加の id を返す
func clearedTwice(t *testing.T, url string, hub *Hub) string {
	t.Helper()
	a := joinedIn(t, url, "LA", "100", "S1", "ひよこ")
	b := claudeIn(t, url, "LB", "200", "SA", "すずめ")
	noticeOf(t, url, a)
	noticeOf(t, url, b)
	talkedAs(t, url, `{"sessionId":"SB","host":"200"}`)
	line := hub.OpenWakesWith("200", "", "SB", WakeLimits{})
	talkedAs(t, url, `{"sessionId":"SC","host":"200"}`)
	wakes(hub, line)
	sendMessage(t, url, a, "すずめ", "前")
	if got := wakes(hub, line); len(got) != 1 || !strings.Contains(got[0], "前") {
		t.Fatalf("wakes before the restart = %q", got)
	}
	hub.CloseWakes(line)
	return a
}

// 常駐を起動し直したあと、通り道が開き直される前に、立てたときの会話を名乗る MCP の呼び出しが来ても、開き直した通り道に知らせが届く
// （AI のプログラムのプロセス id をたどれず、セッション id だけを名乗る通り道にも）
func TestACallBeforeTheLineReopensKeepsTheWakeTarget(t *testing.T) {
	t.Parallel()
	for name, host := range map[string]string{"the line knows its program": "200", "the line knows only its session": ""} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			store := joinStore(t)
			s, hub := joinWorld(t, store)
			a := clearedTwice(t, s.URL, hub)
			s2, again := joinWorld(t, store)
			call(t, "GET", s2.URL+"/api/ai/settings", "", map[string]string{aiwire.HostSessionHeader: "SA", aiwire.HostHeader: "200"})
			line := again.OpenWakesWith(host, "", "SB", WakeLimits{})
			sendMessage(t, s2.URL, a, "すずめ", "答え")
			if got := wakes(again, line); len(got) != 1 || !strings.Contains(got[0], "答え") {
				t.Fatalf("wakes = %q", got)
			}
		})
	}
}

// 送り先エッジが、通り道の届かない古い会話のまま残っていても、同じプログラムの通り道が開けば、後の会話に居る参加者に届く。
// プロセス id が使い回された、その会話を知らない通り道には届かない
func TestAReopenedLineTakesTheParticipantOfALaterSession(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	s, hub := joinWorld(t, store)
	a := clearedTwice(t, s.URL, hub)
	hub.mu.Lock()
	for id, n := range hub.participantNotes {
		if n.SessionID == "SC" {
			n.WakeSession = "SA"
			hub.participantNotes[id] = n
		}
	}
	err := hub.putParticipantNotes()
	hub.mu.Unlock()
	if err != nil {
		t.Fatal(err)
	}
	s2, again := joinWorld(t, store)
	sendMessage(t, s2.URL, a, "すずめ", "答え")
	if got := wakes(again, again.OpenWakesWith("200", "", "S9", WakeLimits{})); len(got) != 0 {
		t.Fatalf("a line of another program got %q", got)
	}
	if got := wakes(again, again.OpenWakesWith("200", "", "SB", WakeLimits{})); len(got) != 1 || !strings.Contains(got[0], "答え") {
		t.Fatalf("wakes = %q", got)
	}
}
