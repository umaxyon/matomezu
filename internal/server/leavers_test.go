package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
)

// 送り先の参加者が受け取る前に、利用者が「続ける」で同じワークルームに別の参加者を入れると、待っていた AI 間メッセージはその参加者へ移る。
// 送り手には何も知らせない。前の参加者だけに向けた物（参加の答え）は移らない
func TestContinuingMovesTheWaitingMessagesToTheNewParticipant(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	room := makeRoom(t, s.URL, "ひよこ")
	old := joinedWith(t, s.URL, "L1", "S1", room, "")
	sender := joinedIn(t, s.URL, "LS", "300", "SS", "すずめ")
	noticeOf(t, s.URL, sender) // 参加の答えを先に受けておく
	if sent, _ := sendMessage(t, s.URL, sender, "ひよこ", "一つ目"); !sent.OK {
		t.Fatalf("sent = %+v", sent)
	}
	if sent, _ := sendMessage(t, s.URL, sender, "ひよこ", "二つ目"); !sent.OK {
		t.Fatalf("sent = %+v", sent)
	}
	// 前の参加者だけに向けた物（参加の答え）は移らない
	hub.mu.Lock()
	hub.enqueueWake(wakeItem{participant: old, kind: wakeAccepted, line: "matomezu: joined as 前の答え"})
	hub.mu.Unlock()
	next := joinedWith(t, s.URL, "L2", "S2", room, old)
	hub.mu.Lock()
	for _, it := range hub.wakeQueue[next] {
		if strings.Contains(it.line, "前の答え") {
			t.Errorf("moved: %+v", it)
		}
	}
	hub.mu.Unlock()
	got := noticeOf(t, s.URL, next)
	first, second := strings.Index(got, "一つ目"), strings.Index(got, "二つ目")
	if first < 0 || second < first {
		t.Fatalf("the new participant got %q", got)
	}
	if got := noticeOf(t, s.URL, sender); strings.Contains(got, "dropped") {
		t.Fatalf("the sender was told %q", got)
	}
}

// 承認待ちを「続ける」で入った参加者へ移すと、承認したらその参加者に届き、リプライもできる。参加者を名指した 1 通は移らない
func TestContinuingMovesThePending(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	room := makeRoom(t, s.URL, "すずめ")
	old := joinedWith(t, s.URL, "L1", "S1", room, "")
	moves, stays := remoteDelivery(old, "m1", "いくつ？"), remoteDelivery(old, "m2", "名指し")
	moves.envelope.Reply, stays.pinned = true, true
	hub.mu.Lock()
	hub.deliver(moves)
	hub.deliver(stays)
	hub.mu.Unlock()
	next := joinedWith(t, s.URL, "L2", "S2", room, old)
	if got := pendingNow(hub); len(got) != 1 || got[0].ID != "m1" || got[0].Receiver != next {
		t.Fatalf("pending = %+v", got)
	}
	if got := noticeOf(t, s.URL, next); strings.Contains(got, "いくつ") {
		t.Fatalf("notice before the approval = %q", got)
	}
	if !hub.ApprovePending("m1") {
		t.Fatal("m1 is not pending")
	}
	if got := noticeOf(t, s.URL, next); !strings.Contains(got, aiwire.AsUserMark+`: "いくつ？" (replyTo "m1")`) {
		t.Fatalf("notice = %q", got)
	}
	hub.mu.Lock()
	w, ok := hub.replies.get("m1")
	hub.mu.Unlock()
	if !ok || w.recipient != next {
		t.Fatalf("reply wait = %+v %v", w, ok)
	}
}

// リプライを待つ 1 通を「続ける」で入った参加者へ移すと、リプライを待つ覚えも移り、入った参加者が返せる
func TestContinuingMovesTheReplyWait(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	room := makeRoom(t, s.URL, "ひよこ")
	old := joinedWith(t, s.URL, "L1", "S1", room, "")
	if _, err := hub.addFromDir("../../test/added-plugins/ex16"); err != nil {
		t.Fatal(err)
	}
	if out, err := hub.Perform(performOne("@matomezu/base:settings-set", json.RawMessage(`{"values":{"`+enabledPluginsSetting+`":["ex16"]}}`), nil)); err != nil || !out.OK {
		t.Fatalf("enable ex16 = %+v, %v", out, err)
	}
	ask := `[{"to":{"workroom":"ひよこ"},"text":"your move","replyReceiver":{"receiver":"ex16:tally-receive"}}]`
	if out, err := hub.Perform(fromWindow(ask, "")); err != nil || !out.OK {
		t.Fatalf("send = %+v, %v", out, err)
	}
	next := joinedWith(t, s.URL, "L2", "S2", room, old)
	envelope := regexp.MustCompile(`replyTo "([^"]+)"`).FindStringSubmatch(noticeOf(t, s.URL, next))
	if envelope == nil {
		t.Fatal("the new participant did not get the message waiting for a reply")
	}
	if sent, _ := hub.SendMessage(MessageRequest{ReplyTo: envelope[1], Args: json.RawMessage(`{"n":1}`), Participant: next}, time.Now()); !sent.OK {
		t.Fatalf("the reply from the new participant = %+v", sent)
	}
}

// 移さない外れ方（利用者が外した・前のワークルームを消して新しく始めた・キューの上限で押し出した）では捨て、送り手の AI に、どの 1 通かと訳を知らせる
func TestDroppingAWaitingMessageTellsItsSender(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name string
		do   func(t *testing.T, srv string, hub *Hub, room, old string)
		why  string
	}{
		{"the user removed the participant", func(t *testing.T, _ string, hub *Hub, _, old string) {
			userDoes(t, hub, "@matomezu/base:participant-remove", old)
		}, "left the workroom"},
		{"the user started anew in place of the workroom", func(t *testing.T, srv string, _ *Hub, room, old string) {
			got, _ := call(t, "POST", srv+"/api/ai/join", `{"ai":"claude","model":"opus","env":"wsl-linux","link":"L2","sessionId":"S2"}`, nil)
			var joined Joined
			if json.Unmarshal([]byte(got), &joined) != nil || !joined.OK {
				t.Fatalf("join = %s", got)
			}
			id := joined.Participant
			if _, out := postPerform(t, srv, `{"action":"@matomezu/base:participant-accept","args":{"newWorkroom":{"name":"ひよこ","bird":"@matomezu/base:bird-kind-inko"},"discarding":{"workroom":"`+room+`","occupant":"`+old+`"}},"on":{"record":"`+id+`"},"lang":"ja","now":"2026-11-08T01:00:00.000Z"}`); !strings.Contains(out, `"ok":true`) {
				t.Fatalf("accept = %s", out)
			}
		}, "left the workroom"},
		{"other notices pushed it out of the queue", func(t *testing.T, _ string, hub *Hub, _, old string) {
			hub.mu.Lock()
			defer hub.mu.Unlock()
			for range wakeQueueMax {
				hub.enqueueWake(wakeItem{participant: old, kind: wakeHost, line: "matomezu: host"})
			}
		}, "too many notices"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			s, hub := joinWorld(t, joinStore(t))
			room := makeRoom(t, s.URL, "ひよこ")
			old := joinedWith(t, s.URL, "L1", "S1", room, "")
			sender := joinedIn(t, s.URL, "LS", "300", "SS", "すずめ")
			noticeOf(t, s.URL, sender)
			if sent, _ := sendMessage(t, s.URL, sender, "ひよこ", "待っている 1 通"); !sent.OK {
				t.Fatalf("sent = %+v", sent)
			}
			c.do(t, s.URL, hub, room, old)
			got := noticeOf(t, s.URL, sender)
			if !strings.Contains(got, `your message to AI "ひよこ" was dropped`) || !strings.Contains(got, c.why) || !strings.Contains(got, "待っている 1 通") {
				t.Fatalf("the sender was told %q", got)
			}
		})
	}
}

// ほかのホストの AI が送った 1 通を捨てたら、送り手のホストへ運び、そのホストが送り手のワークルームの AI に、こちらのホストエイリアスつきで知らせる
func TestDroppingAMessageFromAnotherHostTellsThatHost(t *testing.T) {
	t.Parallel()
	as, bs, a, b := pairedWorlds(t)
	lb := aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	noticeOf(t, as.URL, s1)
	s2 := joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	rec := b.pairedHostRecords()[0]
	if out, err := b.Perform(performOne("@matomezu/network:paired-host-requests-set", json.RawMessage(`{"requests":"as-user"}`), &engine.On{Record: rec.ID})); err != nil || !out.OK {
		t.Fatalf("requests-set = %+v, %v", out, err)
	}
	waitFor(t, "B takes A's messages as the user's", func() bool { _, asUser, _ := b.entrance.Load().peers.labelOf(rec.HostID); return asUser })
	if sent := sendTo(t, as.URL, s1, lb, "s2", "向こうへ"); !sent.OK || sent.Alive != roomAlive && sent.Alive != roomLapsed {
		t.Fatalf("sent = %+v", sent)
	}
	waitFor(t, "B queued it", func() bool {
		b.mu.Lock()
		defer b.mu.Unlock()
		return len(b.wakeQueue[s2]) > 0
	})
	userDoes(t, b, "@matomezu/base:participant-remove", s2)
	var got string
	waitFor(t, "A told s1", func() bool {
		got = noticeOf(t, as.URL, s1)
		return got != ""
	})
	if !strings.Contains(got, `your message to AI "s2" on host "`+lb+`" was dropped`) || !strings.Contains(got, "向こうへ") {
		t.Fatalf("s1 was told %q", got)
	}
	// 送った控えに無い id・同じ id の 2 度目は、知らせない（相手は id と訳しか運ばず、文は控えから作る）
	a.receiveDropped(b.selfHostID(), droppedNotice{ID: "forged", Why: dropLeft})
	a.mu.Lock()
	again := ""
	for k := range a.sentAway.r.byKey {
		again = k
	}
	a.mu.Unlock()
	if again != "" {
		t.Fatalf("the record was kept after telling: %q", again)
	}
	if got := noticeOf(t, as.URL, s1); got != "" {
		t.Fatalf("s1 was told %q", got)
	}
}

// 控えは運ぶ前に持ち、届いたか、答えが無く届いたかもしれなければ残し、届いていなければ忘れる（前に運んだときの控えは残す）。ペアリングを解いたホストの控えは忘れる
func TestTheRecordOfASentMessageFollowsTheAnswerAndThePairing(t *testing.T) {
	t.Parallel()
	_, _, a, b := pairedWorlds(t)
	e, bID := a.entrance.Load(), b.selfHostID()
	kept := func(id string) bool {
		a.mu.Lock()
		defer a.mu.Unlock()
		_, ok := a.sentAway.get(sentAwayKey(bID, id))
		return ok
	}
	// carry は、相手が answer で答えるときに 1 通 id を運び、運んでいる間に控えがあったかを返す
	carry := func(id string, answer http.HandlerFunc) (during bool) {
		s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			during = kept(id)
			answer(w, r)
		}))
		defer s.Close()
		a.carryRecorded(e, s.Client(), delivery{from: "p1", toHost: bID, envelope: Envelope{ID: id, To: WorkroomAddress{Host: bID, Workroom: "s2"}, Text: "頼み", Sender: "ai"}}, s.URL)
		return during
	}
	ok := func(w http.ResponseWriter, _ *http.Request) { writeJSON(w, MessageSent{OK: true}) }
	refuse := func(w http.ResponseWriter, _ *http.Request) { http.Error(w, "no", http.StatusBadRequest) }
	cut := func(http.ResponseWriter, *http.Request) { panic(http.ErrAbortHandler) }
	for _, c := range []struct {
		id     string
		answer http.HandlerFunc
		want   bool
	}{{"arrived", ok, true}, {"maybe", cut, true}, {"refused", refuse, false}, {"maybe", refuse, true}} {
		if !carry(c.id, c.answer) {
			t.Errorf("%s: no record while it was carried", c.id)
		}
		if got := kept(c.id); got != c.want {
			t.Errorf("%s: record kept = %v", c.id, got)
		}
	}
	a.mu.Lock()
	a.followPeerLines(map[string]bool{}, nil)
	a.mu.Unlock()
	if kept("arrived") {
		t.Error("the record of an unpaired host was kept")
	}
}

// ほかのホストへ運んだ 1 通の控えは seenEnvelopesMax 件まで持ち、古い物から忘れる。忘れた 1 通を捨てたと知らされても、送り手に知らせない
func TestADroppedMessageWhoseRecordIsForgottenIsNotTold(t *testing.T) {
	t.Parallel()
	as, bs, a, b := pairedWorlds(t)
	lb := aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	noticeOf(t, as.URL, s1)
	joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	if sent := sendTo(t, as.URL, s1, lb, "s2", "向こうへ"); !sent.OK {
		t.Fatalf("sent = %+v", sent)
	}
	a.mu.Lock()
	first := ""
	for k := range a.sentAway.r.byKey {
		first = k
	}
	last := ""
	for range seenEnvelopesMax {
		last = newEnvelopeID()
		a.keepSentAwayHeld(delivery{from: s1, toHost: b.selfHostID(), envelope: Envelope{ID: last, To: WorkroomAddress{Workroom: "s2"}, Text: "最後", Sender: "ai"}})
	}
	_, kept := a.sentAway.get(first)
	n := len(a.sentAway.r.byKey)
	a.mu.Unlock()
	if first == "" || kept || n != seenEnvelopesMax {
		t.Fatalf("first %q kept %v, %d records", first, kept, n)
	}
	a.receiveDropped(b.selfHostID(), droppedNotice{ID: strings.TrimPrefix(first, b.selfHostID()+":"), Why: dropLeft})
	if got := noticeOf(t, as.URL, s1); got != "" {
		t.Fatalf("s1 was told %q", got)
	}
	// 控えに残る 1 通なら知らせる
	a.receiveDropped(b.selfHostID(), droppedNotice{ID: last, Why: dropLeft})
	if got := noticeOf(t, as.URL, s1); !strings.Contains(got, "was dropped") || !strings.Contains(got, "最後") {
		t.Fatalf("s1 was told %q about the kept one", got)
	}
}

// send_message の答えは、受けたときに送り先の AI が生きていたかを添える（list_workrooms の alive と同じ）。ほかのホストへ送った物は、そのホストが答える
func TestTheAnswerSaysWhetherTheRecipientIsAlive(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	to := joinedIn(t, s.URL, "LT", "200", "ST", "ひよこ")
	sender := joinedIn(t, s.URL, "LS", "300", "SS", "すずめ")
	hub.mu.Lock()
	n := hub.participantNotes[to]
	n.Called = ""
	hub.participantNotes[to] = n
	hub.mu.Unlock()
	if sent, _ := sendMessage(t, s.URL, sender, "ひよこ", "眠っている?"); !sent.OK || sent.Alive != roomLapsed {
		t.Fatalf("lapsed: %+v", sent)
	}
	line := hub.OpenWakesWith("200", "", "ST", WakeLimits{})
	defer hub.CloseWakes(line)
	if sent, _ := sendMessage(t, s.URL, sender, "ひよこ", "起きている?"); !sent.OK || sent.Alive != roomAlive {
		t.Fatalf("alive: %+v", sent)
	}
}

// lendMessage は、通り道 l に、本文 text を含む知らせが貸されるまで流し（ほかの知らせは渡せたと返す）、その知らせを返す
func lendMessage(t *testing.T, hub *Hub, l *wakeLine, text string) aiwire.WakeOut {
	t.Helper()
	for {
		it, ok := hub.nextWake(l, time.Now())
		if !ok {
			t.Fatalf("%q was not lent", text)
		}
		if strings.Contains(it.Text, text) {
			return it
		}
		hub.AckWake(l.id, it.ID, aiwire.WakeDelivered, time.Now())
	}
}

// 外れたときに通り道に貸していた 1 通は、結果を待つ。渡せずに戻ったら捨てて送り手に知らせる。キューの上限で押し出した 1 通が貸している最中なら、渡せたかもしれないので知らせない
func TestALentMessageIsSettledWhenItComesBack(t *testing.T) {
	t.Parallel()
	t.Run("it comes back after the recipient left", func(t *testing.T) {
		t.Parallel()
		s, hub := joinWorld(t, joinStore(t))
		old := joinedIn(t, s.URL, "LO", "200", "S1", "ひよこ")
		sender := joinedIn(t, s.URL, "LS", "300", "SS", "すずめ")
		noticeOf(t, s.URL, sender)
		line := hub.OpenWakesWith("200", "", "S1", WakeLimits{})
		defer hub.CloseWakes(line)
		sendMessage(t, s.URL, sender, "ひよこ", "貸した 1 通")
		it := lendMessage(t, hub, line, "貸した 1 通")
		userDoes(t, hub, "@matomezu/base:participant-remove", old)
		if got := noticeOf(t, s.URL, sender); strings.Contains(got, "dropped") {
			t.Fatalf("told while lent: %q", got)
		}
		hub.AckWake(line.id, it.ID, aiwire.WakeFailed, time.Now())
		if got := noticeOf(t, s.URL, sender); !strings.Contains(got, "was dropped") || !strings.Contains(got, "貸した 1 通") {
			t.Fatalf("the sender was told %q", got)
		}
	})
	t.Run("it is pushed out of the queue while lent", func(t *testing.T) {
		t.Parallel()
		s, hub := joinWorld(t, joinStore(t))
		to := joinedIn(t, s.URL, "LO", "200", "S1", "ひよこ")
		sender := joinedIn(t, s.URL, "LS", "300", "SS", "すずめ")
		noticeOf(t, s.URL, sender)
		line := hub.OpenWakesWith("200", "", "S1", WakeLimits{})
		defer hub.CloseWakes(line)
		sendMessage(t, s.URL, sender, "ひよこ", "貸した 1 通")
		lendMessage(t, hub, line, "貸した 1 通")
		hub.mu.Lock()
		for range wakeQueueMax {
			hub.enqueueWake(wakeItem{participant: to, kind: wakeHost, line: "matomezu: host"})
		}
		hub.mu.Unlock()
		if got := noticeOf(t, s.URL, sender); strings.Contains(got, "dropped") {
			t.Fatalf("told while lent: %q", got)
		}
	})
}
