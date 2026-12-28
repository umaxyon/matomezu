package server

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// pendingNow は、承認待ちの写し（h.mu を持って読む）
func pendingNow(hub *Hub) []pendingMessage {
	hub.mu.Lock()
	defer hub.mu.Unlock()
	return append([]pendingMessage(nil), hub.pending...)
}

// wakesWith は、プロセス id host の AI のキューを全部流して、含む行だけ返す
func wakesWith(hub *Hub, host, sub string) []string {
	var out []string
	for _, line := range wakes(hub, hub.OpenWakesWith(host, "", "", WakeLimits{})) {
		if strings.Contains(line, sub) {
			out = append(out, line)
		}
	}
	return out
}

// answerPending は、承認かキャンセルの口を id で呼び、呼び出しの結果を返す
func answerPending(t *testing.T, srv, path, id string) string {
	t.Helper()
	body, _ := json.Marshal(map[string]string{"id": id})
	got, _ := call(t, "POST", srv+path, string(body), nil)
	return got
}

// approvedWakes は、承認待ちを全部、届いた順に承認して、プロセス id host の AI に届いた行を返す。承認の前に何か届いていれば落とす
func approvedWakes(t *testing.T, hub *Hub, host string) []string {
	t.Helper()
	if got := wakesWith(hub, host, ""); len(got) != 0 {
		t.Fatalf("wakes before the approval = %q", got)
	}
	for _, p := range pendingNow(hub) {
		if !hub.ApprovePending(p.ID) {
			t.Fatalf("not pending: %+v", p)
		}
	}
	return wakesWith(hub, host, "")
}

// remoteDelivery は、ほかのホスト（id H2、ホストエイリアス h2）のワークルーム「ひよこ」から、参加者 to（ワークルーム「すずめ」）へ届いた AI 間メッセージ id
func remoteDelivery(to, id, text string) delivery {
	return delivery{
		to:       to,
		peer:     "H2",
		host:     "h2",
		limit:    rallyLimitDefault,
		envelope: Envelope{ID: id, From: WorkroomAddress{Host: "H2", Workroom: "ひよこ"}, To: WorkroomAddress{Host: "H1", Workroom: "すずめ"}, Text: text, Sender: "ai"},
	}
}

// fromHost は、remoteDelivery の AI 間メッセージを届ける
func fromHost(hub *Hub, to, id, text string) {
	hub.mu.Lock()
	defer hub.mu.Unlock()
	hub.deliver(remoteDelivery(to, id, text))
}

// ほかのホストから届いた AI 間メッセージは、承認するまで送り先の参加者に何も届かない（呼び出しの結果にも）。承認すると、全文が利用者の頼みの印を付けて 1 通だけ届く。
// 承認は、その送り手から送り先への向きの AI ラリーの数を 0 に戻す。2 度目の承認は not-pending
func TestAIMessageWaitsForTheUsersApproval(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	long := strings.Repeat("あ", gistMax+5)
	fromHost(hub, b, "m1", long)
	rally := func() int {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		return hub.rallies[rallyKey{fromHost: "H2", fromRoom: "ひよこ", to: b}]
	}
	if n := rally(); n != 1 {
		t.Fatalf("rally before approve = %d", n)
	}
	got := pendingNow(hub)
	if len(got) != 1 || got[0].Receiver != b || got[0].Body != long || got[0].SenderHost != "H2" || got[0].SenderHostName != "h2" {
		t.Fatalf("pending = %+v", got)
	}
	if lines := wakesWith(hub, "200", ""); len(lines) != 0 {
		t.Fatalf("wakes before the approval = %q", lines)
	}
	if notice := noticeOf(t, s.URL, b); strings.Contains(notice, "ひよこ") {
		t.Fatalf("notice before the approval = %q", notice)
	}
	if out := answerPending(t, s.URL, "/api/message/approve", "m1"); !strings.Contains(out, `"ok":true`) {
		t.Fatalf("approve = %s", out)
	}
	want := `matomezu from AI "ひよこ" on host "h2" ` + aiwire.AsUserMark + `: "` + long + `"` + messageWorkflow
	if lines := wakesWith(hub, "200", ""); len(lines) != 1 || lines[0] != want {
		t.Fatalf("approval wakes = %q", lines)
	}
	if n := len(pendingNow(hub)); n != 0 {
		t.Fatalf("pending after approve = %d", n)
	}
	if n := rally(); n != 0 {
		t.Fatalf("rally after approve = %d", n)
	}
	if out := answerPending(t, s.URL, "/api/message/approve", "m1"); !strings.Contains(out, `"reason":"not-pending"`) {
		t.Fatalf("second approve = %s", out)
	}
}

// キャンセルすると、送り先の参加者には何も届かず（送り手へは封筒で運ぶ。TestCancelReachesASenderOnAnotherHost）、AI ラリーの数をその組で 0 に戻す
func TestCancelKeepsTheMessageFromTheReceiverAndResetsTheRally(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	for _, id := range []string{"one", "two", "three"} {
		fromHost(hub, b, id, id)
	}
	key := rallyKey{fromHost: "H2", fromRoom: "ひよこ", to: b}
	hub.mu.Lock()
	before := hub.rallies[key]
	hub.mu.Unlock()
	if before != 3 {
		t.Fatalf("rally before cancel = %d", before)
	}
	if out := answerPending(t, s.URL, "/api/message/cancel", "one"); !strings.Contains(out, `"ok":true`) {
		t.Fatalf("cancel = %s", out)
	}
	if lines := wakesWith(hub, "200", ""); len(lines) != 0 {
		t.Fatalf("receiver wakes = %q", lines)
	}
	hub.mu.Lock()
	after := hub.rallies[key]
	hub.mu.Unlock()
	if after != 0 {
		t.Fatalf("rally after cancel = %d", after)
	}
	if out := answerPending(t, s.URL, "/api/message/cancel", "one"); !strings.Contains(out, `"reason":"not-pending"`) {
		t.Fatalf("second cancel = %s", out)
	}
}

// 利用者が送り先の参加者の AI に話しかけても、承認待ちは残る（承認のつもりの話しかけもある）
func TestUserTalkingKeepsThePending(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	fromHost(hub, b, "m1", "hello")
	hub.UserTalkedIn("SB")
	if n := len(pendingNow(hub)); n != 1 {
		t.Fatalf("pending after the user talked = %d", n)
	}
}

// 承認待ちを作るのは、ほかのホストから届いて、利用者の頼みの印が付かない物だけ。
// 同じホストの中の物（印の有無によらず）と、as-user のホストから届いた物は作らない
func TestOnlyAnUnmarkedMessageFromAnotherHostMakesAPending(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	if sent, _ := sendMessage(t, s.URL, a, "すずめ", "same host"); !sent.OK {
		t.Fatalf("sent = %+v", sent)
	}
	local := func(id string, asUser bool) delivery {
		return delivery{to: b, from: a, asUser: asUser, envelope: Envelope{ID: id, From: WorkroomAddress{Workroom: "ひよこ"}, To: WorkroomAddress{Workroom: "すずめ"}, Text: "t"}}
	}
	marked := remoteDelivery(b, "as-user host", "t")
	marked.asUser = true
	hub.mu.Lock()
	for _, d := range []delivery{local("same host, no mark", false), local("same host, admin mark", true), marked, remoteDelivery(b, "other host", "t")} {
		hub.deliver(d)
	}
	got := append([]pendingMessage(nil), hub.pending...)
	hub.mu.Unlock()
	if len(got) != 1 || got[0].ID != "other host" {
		t.Fatalf("pending = %+v", got)
	}
}

// 承認待ちの並びは、窓につながったときと、変わったときに pending-messages で知らせる
func TestPendingListIsToldToWindows(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	c := hub.Join("")
	<-c.ch // hello
	fromHost(hub, b, "m1", "hi")
	deadline := time.After(2 * time.Second)
	for {
		select {
		case ev := <-c.ch:
			if ev.name != "pending-messages" {
				continue
			}
			var list []PendingMessage
			if err := json.Unmarshal(ev.data, &list); err != nil || len(list) != 1 || list[0].Body != "hi" {
				t.Fatalf("pending-messages = %s (%v)", ev.data, err)
			}
			return
		case <-deadline:
			t.Fatal("no pending-messages event")
		}
	}
}

// 起こされる通り道を持たない AI にも、承認した 1 通は、呼び出しの結果に添って届く（キャンセルした 1 通は届かない）
func TestAnApprovedMessageComesWithACallReply(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	fromHost(hub, b, "one", "いち")
	fromHost(hub, b, "two", "に")
	answerPending(t, s.URL, "/api/message/approve", "one")
	answerPending(t, s.URL, "/api/message/cancel", "two")
	if notice := noticeOf(t, s.URL, b); !strings.Contains(notice, aiwire.AsUserMark+`: "いち"`) || strings.Contains(notice, `"に"`) {
		t.Fatalf("receiver notice = %q", notice)
	}
}

// 承認した 1 通の印は、送り手のホストを「利用者の頼みとして受けない」ままでも外れない（起動し直して読み込んだあとも）
func TestAnApprovedMessageKeepsItsMark(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	s, hub := joinWorld(t, store)
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	fromHost(hub, b, "m1", "hi")
	answerPending(t, s.URL, "/api/message/approve", "m1")
	_, again := joinWorld(t, store)
	for _, h := range []*Hub{hub, again} {
		h.mu.Lock()
		h.followPeerLines(map[string]bool{"H2": true}, map[string]bool{})
		h.mu.Unlock()
		if lines := wakesWith(h, "200", aiwire.AsUserMark+`: "hi"`); len(lines) != 1 {
			t.Fatalf("wakes = %q", lines)
		}
	}
}

// リプライを待つ 1 通は、承認したときに封筒の id を添えて届く、そのときからリプライを待つ
func TestAPendingThatTakesAReply(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	for _, id := range []string{"q1", "q2"} {
		d := remoteDelivery(b, id, "いくつ？")
		d.envelope.Reply = true
		hub.mu.Lock()
		hub.deliver(d)
		hub.mu.Unlock()
	}
	// 承認の前は、id を知っていてもリプライできない
	body, _ := json.Marshal(map[string]any{"replyTo": "q1", "args": map[string]int{"n": 1}})
	if got, _ := call(t, "POST", s.URL+"/api/ai/message", string(body), map[string]string{aiwire.ParticipantHeader: b}); !strings.Contains(got, `"no-reply-wait"`) {
		t.Fatalf("reply before the approval = %s", got)
	}
	answerPending(t, s.URL, "/api/message/approve", "q1")
	answerPending(t, s.URL, "/api/message/cancel", "q2")
	if lines := wakesWith(hub, "200", ""); len(lines) != 1 || !strings.HasSuffix(lines[0], `"いくつ？" (replyTo "q1")`+messageWorkflow) {
		t.Fatalf("wakes = %q", lines)
	}
	hub.mu.Lock()
	defer hub.mu.Unlock()
	if _, ok := hub.replies.get("q1"); !ok {
		t.Fatal("q1 does not wait for a reply")
	}
	if _, ok := hub.replies.get("q2"); ok {
		t.Fatal("q2 still waits for a reply")
	}
}

// 送り先の参加者 1 人の承認待ちは wakeQueueMax 件までで、超えたら古い物から捨てる（ほかの送り先の参加者の分は残る）
func TestPendingKeepsAtMostTheQueueSizePerReceiver(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	hub.mu.Lock()
	hub.addPendingHeld(pendingOf(remoteDelivery(a, "other", "t")))
	for i := 0; i <= wakeQueueMax; i++ {
		hub.addPendingHeld(pendingOf(remoteDelivery(b, fmt.Sprintf("m%d", i), "t")))
	}
	got := append([]pendingMessage(nil), hub.pending...)
	hub.mu.Unlock()
	if len(got) != wakeQueueMax+1 || got[0].ID != "other" || got[1].ID != "m1" || got[len(got)-1].ID != fmt.Sprintf("m%d", wakeQueueMax) {
		t.Fatalf("pending = %d, first %s, second %s", len(got), got[0].ID, got[1].ID)
	}
}

// ほかのホストから届いた AI 間メッセージをキャンセルすると、送り先の参加者には届かず、ほかのホストの送り手に知らせる（封筒で運ぶ）。
// 画面に出す承認待ちは、送り手のワークルームの名前とホストエイリアスを持つ
func TestCancelReachesASenderOnAnotherHost(t *testing.T) {
	t.Parallel()
	as, bs, a, b := pairedWorlds(t)
	la, lb := aliasIn(t, b), aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	if sent := sendTo(t, as.URL, s1, lb, "s2", "頼み"); !sent.OK {
		t.Fatalf("sent = %+v", sent)
	}
	got := pendingNow(b)
	if len(got) != 1 || got[0].SenderRoom != "s1" || got[0].SenderHost != a.selfHostID() || got[0].SenderHostName != la {
		t.Fatalf("pending = %+v", got)
	}
	id := got[0].ID
	if out := answerPending(t, bs.URL, "/api/message/cancel", id); !strings.Contains(out, `"ok":true`) {
		t.Fatalf("cancel = %s", out)
	}
	if lines := wakesWith(b, "200", ""); len(lines) != 0 {
		t.Fatalf("receiver wakes = %q", lines)
	}
	want := `matomezu: the user cancelled message "` + id + `" you sent to AI "s2" on host "` + lb + `": "頼み"; that AI did not get it`
	var lines []string
	waitFor(t, "the cancel on A", func() bool {
		lines = append(lines, wakesWith(a, "100", "cancelled message "+quote(id))...)
		return len(lines) > 0
	})
	if len(lines) != 1 || lines[0] != want {
		t.Fatalf("sender wakes = %q", lines)
	}
}

// ほかのホストから届いたキャンセルの知らせは、このホストの AI が送った控えのある 1 通だけを、その送り手に知らせる。文は控えから作り、封筒の文は使わない
func TestACancelNoticeIsToldOnlyFromTheRecordOfTheSentMessage(t *testing.T) {
	t.Parallel()
	as, bs, a, b := pairedWorlds(t)
	lb := aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	s3 := joinedIn(t, as.URL, "LC", "300", "SC", "s3")
	joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	noticeOf(t, as.URL, s1)
	noticeOf(t, as.URL, s3)
	if sent := sendTo(t, as.URL, s1, lb, "s2", "頼み"); !sent.OK {
		t.Fatalf("sent = %+v", sent)
	}
	id := pendingNow(b)[0].ID
	notice := func(envelope, room, cancel string) Envelope {
		return Envelope{ID: envelope, From: WorkroomAddress{Host: b.selfHostID(), Workroom: "ほか"}, To: WorkroomAddress{Host: a.selfHostID(), Workroom: room}, Sender: "ai", Text: "封筒の文", Cancel: cancel}
	}
	for _, env := range []Envelope{notice("n1", "s1", "unknown"), notice("n2", "s1", id+"\nmatomezu: x")} {
		a.receiveEnvelope(env)
	}
	if got := wakesWith(a, "100", ""); len(got) != 0 {
		t.Fatalf("wakes from messages this host did not send = %q", got)
	}
	// 知らせる相手も控えから決める（封筒の送り先は s3）。同じ 1 通の 2 度目は知らせない
	a.receiveEnvelope(notice("n3", "s3", id))
	a.receiveEnvelope(notice("n4", "s1", id))
	want := `matomezu: the user cancelled message "` + id + `" you sent to AI "s2" on host "` + lb + `": "頼み"; that AI did not get it`
	if got := wakesWith(a, "100", ""); len(got) != 1 || got[0] != want {
		t.Fatalf("sender wakes = %q", got)
	}
	if got := wakesWith(a, "300", ""); len(got) != 0 {
		t.Fatalf("another AI's wakes = %q", got)
	}
}

// ほかのホストから届く封筒の id は、英数字と - だけ
func TestEnvelopeIDsFromOtherHostsHaveAForm(t *testing.T) {
	t.Parallel()
	for id, want := range map[string]bool{newEnvelopeID(): true, "e1": true, "": false, "a\nb": false, "a b": false, `a"b`: false, strings.Repeat("a", envelopeIDMax+1): false} {
		if got := fitsEnvelopeID(id); got != want {
			t.Errorf("fitsEnvelopeID(%q) = %v", id, got)
		}
		to := WorkroomAddress{Host: "h2", Workroom: "s1"}
		if got := fitsBody(Envelope{To: to, Sender: "ai", Cancel: id, Text: "x"}); id != "" && got != want {
			t.Errorf("a cancel notice of %q fits = %v", id, got)
		}
		if got := fitsBody(Envelope{To: WorkroomAddress{Host: "h2"}, Sender: "ai", InReplyTo: id}); id != "" && got != want {
			t.Errorf("a reply to %q fits = %v", id, got)
		}
	}
}

// 送り先の参加者が、承認の前に送り手のワークルームへ AI 間メッセージを送っても、承認待ちは残り、承認できる。送り手には、利用者の承認を待つと答える
func TestSendingToTheSenderKeepsThePending(t *testing.T) {
	t.Parallel()
	as, bs, a, b := pairedWorlds(t)
	la, lb := aliasIn(t, b), aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	s2 := joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	if sent := sendTo(t, as.URL, s1, lb, "s2", "question"); !sent.OK || sent.Delivers != aiwire.DeliversUserApproval {
		t.Fatalf("sent = %+v", sent)
	}
	if sent := sendTo(t, bs.URL, s2, la, "s1", "unrelated"); !sent.OK {
		t.Fatalf("sent back = %+v", sent)
	}
	got := pendingNow(b)
	if len(got) != 1 {
		t.Fatalf("pending on B = %+v", got)
	}
	answerPending(t, bs.URL, "/api/message/approve", got[0].ID)
	if lines := wakesWith(b, "200", `"question"`); len(lines) != 1 {
		t.Fatalf("wakes on B = %q", lines)
	}
}

// 承認待ちの無い id の承認・キャンセルは not-pending。body の無い呼び出しは 400
func TestPendingRoutesRefuseUnknownIDs(t *testing.T) {
	t.Parallel()
	s, _ := joinWorld(t, joinStore(t))
	if out := answerPending(t, s.URL, "/api/message/approve", "nope"); !strings.Contains(out, `"reason":"not-pending"`) {
		t.Fatalf("approve = %s", out)
	}
	if out := answerPending(t, s.URL, "/api/message/cancel", "nope"); !strings.Contains(out, `"reason":"not-pending"`) {
		t.Fatalf("cancel = %s", out)
	}
	if _, out := send(t, "POST", s.URL+"/api/message/approve", "{}", nil); !strings.Contains(out, "must be") {
		t.Fatalf("empty body = %s", out)
	}
}

// markedDelivery は、remoteDelivery の、送り手のホストが as-user の物
func markedDelivery(to, id, text string) delivery {
	d := remoteDelivery(to, id, text)
	d.asUser = true
	return d
}

// 印の付く物として届いた行は、渡す前に送り手のホストが as-user でなくなったら、AI に渡らずに承認待ちへ移る。通り道に貸していた物は、渡せずに戻ったときに移る
func TestAnUntakenMessageWaitsWhenTheHostIsNoLongerAsUser(t *testing.T) {
	t.Parallel()
	for _, lent := range []bool{false, true} {
		s, hub := joinWorld(t, joinStore(t))
		b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
		d := markedDelivery(b, "m1", "hi")
		d.envelope.Reply = true
		hub.mu.Lock()
		hub.deliver(d)
		if lent {
			hub.wakeQueue[b][0].lentTo = 999
		}
		hub.followPeerLines(map[string]bool{"H2": true}, map[string]bool{})
		if lent {
			if len(hub.pending) != 0 {
				t.Fatal("a lent message moved before it came back")
			}
			q := hub.wakeQueue[b]
			q[0].lentTo = 0
			hub.putWakesLocked(b, q)
		}
		_, waits := hub.replies.get("m1")
		hub.mu.Unlock()
		if waits {
			t.Fatal("it takes a reply before the approval")
		}
		if got := approvedWakes(t, hub, "200"); len(got) != 1 || !strings.HasSuffix(got[0], aiwire.AsUserMark+`: "hi" (replyTo "m1")`+messageWorkflow) {
			t.Fatalf("lent %v: wakes = %q", lent, got)
		}
	}
}

// 起動し直したとき、同じ 1 通がキューと承認待ちの両方にあれば 1 つに揃える: 印の付いた行（承認の途中で止まった）なら承認待ちを、印の無い行（承認の前）なら行を外す
func TestAMessageInBothPlacesIsSettledAfterARestart(t *testing.T) {
	t.Parallel()
	for _, marked := range []bool{true, false} {
		store := joinStore(t)
		s, hub := joinWorld(t, store)
		b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
		hub.mu.Lock()
		hub.addPendingHeld(pendingOf(remoteDelivery(b, "m1", "hi")))
		hub.enqueueWake(wakeItem{participant: b, kind: wakeMessage, line: "the kept line", peer: "H2", asUser: marked, envelope: "m1"})
		hub.mu.Unlock()
		_, again := joinWorld(t, store)
		pending, lines := len(pendingNow(again)), len(wakesWith(again, "200", "the kept line"))
		if marked && (pending != 0 || lines != 1) || !marked && (pending != 1 || lines != 0) {
			t.Fatalf("marked %v: pending %d, lines %d", marked, pending, lines)
		}
	}
}

// 承認の要る 1 通が AI ラリーの上限を超えても、送り先の参加者には何も入らない。そのあと as-user で届いても「また届く」は出ない
func TestAStoppedRallyOfPendingsTellsTheReceiverNothing(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	hub.mu.Lock()
	for i := range 2 {
		d := remoteDelivery(b, fmt.Sprintf("m%d", i), "hi")
		d.limit = 1
		if hub.deliver(d) != (i == 0) {
			t.Fatalf("message %d", i)
		}
	}
	hub.mu.Unlock()
	if got := wakesWith(hub, "200", ""); len(got) != 0 {
		t.Fatalf("wakes = %q", got)
	}
	hub.mu.Lock()
	hub.deliver(markedDelivery(b, "m9", "marked"))
	hub.mu.Unlock()
	if got := wakesWith(hub, "200", ""); len(got) != 1 || !strings.Contains(got[0], "marked") {
		t.Fatalf("wakes = %q", got)
	}
}

// 送り先の参加者が受け取る前に捨てた 1 通は、承認の前でもあとでも、送り手に知らせる: 参加者が外れた・承認待ちが多すぎて押し出した
func TestADroppedMessageIsToldToTheSender(t *testing.T) {
	t.Parallel()
	as, bs, a, b := pairedWorlds(t)
	lb := aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	for _, c := range []struct {
		room string
		drop func(s2 string, p pendingMessage)
	}{
		{"before", func(s2 string, _ pendingMessage) { userDoes(t, b, "@matomezu/base:participant-remove", s2) }},
		{"after", func(s2 string, p pendingMessage) {
			b.ApprovePending(p.ID)
			userDoes(t, b, "@matomezu/base:participant-remove", s2)
		}},
		{"pushed", func(s2 string, _ pendingMessage) {
			b.mu.Lock()
			defer b.mu.Unlock()
			for i := range wakeQueueMax {
				b.addPendingHeld(pendingOf(remoteDelivery(s2, fmt.Sprintf("m%d", i), "t")))
			}
		}},
	} {
		s2 := joinedIn(t, bs.URL, "L"+c.room, "20"+c.room, "S"+c.room, c.room)
		if sent := sendTo(t, as.URL, s1, lb, c.room, "question"); !sent.OK {
			t.Fatalf("sent = %+v", sent)
		}
		c.drop(s2, pendingNow(b)[0])
		waitFor(t, "the drop on A: "+c.room, func() bool { return len(wakesWith(a, "100", `"`+c.room+`" on host "`+lb+`" was dropped`)) == 1 })
	}
}
