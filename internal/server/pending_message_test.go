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

// answerPending は、承認かキャンセルの口を id で呼び、返事を返す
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

// ほかのホストから届いた AI 間メッセージは、承認するまで送り先の参加者に何も届かない（呼び出しの返事にも）。承認すると、全文が利用者の頼みの印を付けて 1 通だけ届く。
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
	want := `matomezu from AI "ひよこ" on host "h2" ` + asUserMark + `: "` + long + `"`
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

// 送り先の参加者が参加者でなくなったら、承認待ちは知らせずに消える
func TestLeavingReceiverDropsThePendingSilently(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	fromHost(hub, b, "m1", "hello")
	if _, out := postPerform(t, s.URL, `{"action":"@matomezu/base:participant-remove","args":{},"on":{"record":"`+b+`"},"lang":"ja","now":"2026-11-08T02:00:00.000Z"}`); !strings.Contains(out, `"ok":true`) {
		t.Fatalf("remove = %s", out)
	}
	if n := len(pendingNow(hub)); n != 0 {
		t.Fatalf("pending after the receiver left = %d", n)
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

// 起こされる通り道を持たない AI にも、承認した 1 通は、呼び出しの返事に添って届く（キャンセルした 1 通は届かない）
func TestAnApprovedMessageComesWithACallReply(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	fromHost(hub, b, "one", "いち")
	fromHost(hub, b, "two", "に")
	answerPending(t, s.URL, "/api/message/approve", "one")
	answerPending(t, s.URL, "/api/message/cancel", "two")
	if notice := noticeOf(t, s.URL, b); !strings.Contains(notice, asUserMark+`: "いち"`) || strings.Contains(notice, `"に"`) {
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
		if lines := wakesWith(h, "200", asUserMark+`: "hi"`); len(lines) != 1 {
			t.Fatalf("wakes = %q", lines)
		}
	}
}

// 返事を待つ 1 通は、承認したときに封筒の id を添えて届く。キャンセルしたら、返事を待つ覚えも忘れる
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
	answerPending(t, s.URL, "/api/message/approve", "q1")
	answerPending(t, s.URL, "/api/message/cancel", "q2")
	if lines := wakesWith(hub, "200", ""); len(lines) != 1 || !strings.HasSuffix(lines[0], `"いくつ？" (replyTo "q1")`) {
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
	hub.addPendingHeld(remoteDelivery(a, "other", "t"), "")
	for i := 0; i <= wakeQueueMax; i++ {
		hub.addPendingHeld(remoteDelivery(b, fmt.Sprintf("m%d", i), "t"), "")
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
	want := `matomezu: the user cancelled message ` + id + ` you sent to AI "s2" on host "` + lb + `": "頼み"; that AI did not get it`
	var lines []string
	waitFor(t, "the cancel on A", func() bool {
		lines = append(lines, wakesWith(a, "100", "cancelled message "+id)...)
		return len(lines) > 0
	})
	if len(lines) != 1 || lines[0] != want {
		t.Fatalf("sender wakes = %q", lines)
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

// 承認の前に送り先の参加者が外れたら、捨てた事を送り手に知らせる
func TestAPendingDroppedByLeavingIsToldToTheSender(t *testing.T) {
	t.Parallel()
	as, bs, a, b := pairedWorlds(t)
	lb := aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	s2 := joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	if sent := sendTo(t, as.URL, s1, lb, "s2", "question"); !sent.OK {
		t.Fatalf("sent = %+v", sent)
	}
	if _, out := postPerform(t, bs.URL, `{"action":"@matomezu/base:participant-remove","args":{},"on":{"record":"`+s2+`"},"lang":"ja","now":"2026-11-08T02:00:00.000Z"}`); !strings.Contains(out, `"ok":true`) {
		t.Fatalf("remove = %s", out)
	}
	if n := len(pendingNow(b)); n != 0 {
		t.Fatalf("pending = %d", n)
	}
	waitFor(t, "the drop on A", func() bool { return len(wakesWith(a, "100", `was dropped before that AI took it`)) == 1 })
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
