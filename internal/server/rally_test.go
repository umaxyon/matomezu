package server

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
)

// 同じホストの中の AI ラリーは、向きごとに上限まで届き、超えた物は届けずに断り、送り先には止めた事を 1 度だけ知らせる。
// 知らせで始まったターンでは戻らず、送り手か送り先の AI に利用者トリガートークがあったら数が戻る
func TestRallyStopsAtTheLimitUntilAUserTalks(t *testing.T) {
	t.Parallel()
	for _, talker := range []string{"SA", "SB"} {
		t.Run(talker, func(t *testing.T) {
			s, _ := joinWorld(t, joinStore(t))
			a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
			b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
			noticeOf(t, s.URL, b)
			for i := range rallyLocalLimit {
				if sent, _ := sendMessage(t, s.URL, a, "すずめ", "hi"); !sent.OK {
					t.Fatalf("message %d = %+v", i+1, sent)
				}
				noticeOf(t, s.URL, b)
			}
			// 逆の向きは別に数える
			if sent, _ := sendMessage(t, s.URL, b, "ひよこ", "back"); !sent.OK {
				t.Fatalf("the other way = %+v", sent)
			}
			for range 2 {
				sent, _ := sendMessage(t, s.URL, a, "すずめ", "over")
				if sent.OK || sent.Reason != "rally-limit" || !strings.Contains(sent.Detail, "すずめ") {
					t.Fatalf("over the limit = %+v", sent)
				}
			}
			n := noticeOf(t, s.URL, b)
			if strings.Contains(n, `"over"`) || strings.Count(n, "stopped the exchange") != 1 || !strings.Contains(n, "ひよこ") {
				t.Fatalf("notice to the recipient = %q", n)
			}
			call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"`+talker+`","woken":true,"prompt":"x"}`, nil)
			if sent, _ := sendMessage(t, s.URL, a, "すずめ", "over"); sent.OK {
				t.Fatal("a woken turn put the count back")
			}
			call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"`+talker+`","prompt":"続けて"}`, nil)
			if sent, _ := sendMessage(t, s.URL, a, "すずめ", "again"); !sent.OK {
				t.Fatalf("after the user talked = %+v", sent)
			}
			// 送り先には、また届くことを先に知らせてから届ける。次からは知らせない
			if n := noticeOf(t, s.URL, b); !strings.Contains(n, "arrive again") || strings.Index(n, "arrive again") > strings.Index(n, `"again"`) {
				t.Fatalf("resumed notice = %q", n)
			}
			sendMessage(t, s.URL, a, "すずめ", "more")
			if n := noticeOf(t, s.URL, b); strings.Contains(n, "arrive again") {
				t.Fatalf("told twice = %q", n)
			}
		})
	}
}

// 利用者が送り手の matomezu ペイロードが送り先の AI に届いたら、その AI が送り手か送り先の AI ラリーの数を 0 に戻す（利用者トリガートークと同じ）
func TestUserPayloadPutsTheRallyBack(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	noticeOf(t, s.URL, b)
	for i := range rallyLocalLimit {
		if sent, _ := sendMessage(t, s.URL, a, "すずめ", "hi"); !sent.OK {
			t.Fatalf("message %d = %+v", i+1, sent)
		}
	}
	if sent, _ := sendMessage(t, s.URL, a, "すずめ", "over"); sent.OK || sent.Reason != "rally-limit" {
		t.Fatalf("over the limit = %+v", sent)
	}
	user := &engine.Actor{Kind: "user"}
	to := engine.Payload{To: engine.Destination{Workroom: "すずめ"}, Text: "clear"}
	hub.mu.Lock()
	envelopes, _, _, refused := hub.payloadDeliveries([]engine.Payload{to}, user, "", sendChain{byWindow: true}, time.Now())
	if refused != nil || len(envelopes) != 1 || !hub.deliver(envelopes[0]) {
		hub.mu.Unlock()
		t.Fatalf("from the user = %+v %+v", envelopes, refused)
	}
	hub.mu.Unlock()
	if sent, _ := sendMessage(t, s.URL, a, "すずめ", "again"); !sent.OK {
		t.Fatalf("after the user's payload = %+v", sent)
	}
}

// ほかのホストから届く物は、こちらの数と封筒の送り手の側の数の両方が上限を超えたときだけ止め、封筒に数を載せないホストからならこちらの数だけで決める
func TestRallyFromAnotherHostCountsBothSides(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	peerFrom := func(rally int) bool {
		h.mu.Lock()
		defer h.mu.Unlock()
		return h.deliver(delivery{to: "P", peer: "H", host: "behoma", limit: 2, envelope: Envelope{ID: newEnvelopeID(), From: WorkroomAddress{Host: "H", Workroom: "w"}, Text: "t", Rally: rally, Sender: "ai"}})
	}
	for _, c := range []struct {
		rally int
		want  bool
	}{
		{1, true}, {2, true}, {3, false}, {4, false},
		{1, true}, // 送り手の利用者が話した（送り手の側の数が戻った）
		{0, false},
	} {
		if got := peerFrom(c.rally); got != c.want {
			t.Fatalf("rally %d = %v", c.rally, got)
		}
	}
	h.mu.Lock()
	h.rallyReset("P", map[string]bool{"P": true})
	h.mu.Unlock()
	if !peerFrom(0) {
		t.Fatal("the recipient's user talked, but it is still stopped")
	}
}

// ほかのホストへ送る数は、送り手の AI に利用者トリガートークがあったら戻る
func TestRallySentCountGoesBackWhenTheSenderTalks(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	h.mu.Lock()
	defer h.mu.Unlock()
	h.rallyCountSent("A", "H", "w")
	if n := h.rallyCountSent("A", "H", "w"); n != 2 {
		t.Fatalf("count = %d", n)
	}
	if n := h.rallyCountSent("B", "H", "w"); n != 1 {
		t.Fatalf("another sender = %d", n)
	}
	h.rallyReset("A", map[string]bool{"A": true, "B": true})
	if n := h.rallyCountSent("A", "H", "w"); n != 1 {
		t.Fatalf("after A talked = %d", n)
	}
	if n := h.rallyCountSent("B", "H", "w"); n != 2 {
		t.Fatalf("B after A talked = %d", n)
	}
}

// ペアリングしたホストの上限は、記録の値（範囲の外と無い物は既定）
func TestRallyLimitOfAPairedHost(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ in, want int }{{0, rallyLimitDefault}, {1, 1}, {50, 50}, {51, rallyLimitDefault}, {-3, rallyLimitDefault}} {
		if got := rallyLimitOf(pairedHostRecord{RallyLimit: c.in}); got != c.want {
			t.Errorf("%d = %d", c.in, got)
		}
	}
}

// ペアリングしたホストの間: 受けるホストの利用者が決めた上限（rallyLimit）で止め、送り手には rally-limit で断り、送り先には 1 度だけ知らせる。
// 送り手の利用者が送り手の AI に話しかけたら、送り手のホストが封筒に載せる数が戻るので、また届き、送り先にはその事を先に知らせる
func TestRallyBetweenPairedHosts(t *testing.T) {
	t.Parallel()
	as, bs, a, b := pairedWorlds(t)
	lb := aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	rec := b.pairedHostRecords()[0]
	if out, err := b.Perform(performOne("@matomezu/network:paired-host-rally-limit-set", json.RawMessage(`{"rallyLimit":2}`), &engine.On{Record: rec.ID})); err != nil || !out.OK {
		t.Fatalf("rally-limit-set = %+v, %v", out, err)
	}
	waitFor(t, "B knows the limit", func() bool { _, _, limit := b.entrance.Load().peers.labelOf(rec.HostID); return limit == 2 })
	for i := range 2 {
		if sent := sendTo(t, as.URL, s1, lb, "s2", "hi"); !sent.OK {
			t.Fatalf("message %d = %+v", i+1, sent)
		}
	}
	if sent := sendTo(t, as.URL, s1, lb, "s2", "over"); sent.OK || sent.Reason != "rally-limit" {
		t.Fatalf("over the limit = %+v", sent)
	}
	got := wakes(b, b.OpenWakesWith("200", "", "", WakeLimits{}))
	if len(got) != 3 || !strings.Contains(got[2], "stopped the exchange") || !strings.Contains(got[2], "host "+aliasIn(t, b)) {
		t.Fatalf("wakes = %q", got)
	}
	call(t, "POST", as.URL+"/api/ai/talked", `{"sessionId":"SA","prompt":"続けて"}`, nil)
	if sent := sendTo(t, as.URL, s1, lb, "s2", "again"); !sent.OK {
		t.Fatalf("after the sender's user talked = %+v", sent)
	}
	got = wakes(b, b.OpenWakesWith("200", "", "", WakeLimits{}))
	if len(got) != 2 || !strings.Contains(got[0], "arrive again") || !strings.Contains(got[1], `"again"`) {
		t.Fatalf("wakes after resuming = %q", got)
	}
}

// アクションが返す AI 間メッセージも AI ラリーに数え、上限を超える物は、noRecipient が refuse ならバルクごと rally-limit で断り、skip なら送らないだけ。
// 同じバルクで同じ送り先へ送る物も先の物から数える
func TestPayloadsStopAtTheRallyLimit(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	ids := map[string]string{}
	for id, r := range recordsOf(t, s.URL, "@matomezu/base:workroom") {
		ids[r["name"].(string)] = id
	}
	actor := &engine.Actor{Kind: "ai", Workroom: ids["ひよこ"]}
	hub.mu.Lock()
	defer hub.mu.Unlock()
	to := engine.Payload{To: engine.Destination{Workroom: "すずめ"}, Text: "x"}
	envelopes, _, _, refused := hub.payloadDeliveries([]engine.Payload{to, to}, actor, "", sendChain{byWindow: false}, time.Now())
	if refused != nil || len(envelopes) != 2 {
		t.Fatalf("under the limit = %+v %+v", envelopes, refused)
	}
	for range rallyLocalLimit - 1 {
		d := envelopes[0]
		d.envelope.ID = newEnvelopeID()
		hub.deliver(d)
	}
	if _, _, _, refused := hub.payloadDeliveries([]engine.Payload{to, to}, actor, "", sendChain{byWindow: false}, time.Now()); refused == nil || refused.Reason != "rally-limit" {
		t.Fatalf("refuse = %+v", refused)
	}
	skip := to
	skip.NoRecipient = "skip"
	if envelopes, _, _, refused := hub.payloadDeliveries([]engine.Payload{to, skip}, actor, "", sendChain{byWindow: false}, time.Now()); refused != nil || len(envelopes) != 1 {
		t.Fatalf("skip = %+v %+v", envelopes, refused)
	}
	report := to
	report.NoRecipient = "report"
	if envelopes, _, unsent, refused := hub.payloadDeliveries([]engine.Payload{to, report}, actor, "", sendChain{byWindow: false}, time.Now()); refused != nil || len(envelopes) != 1 || len(unsent) != 1 || !strings.HasPrefix(unsent[0], "the payload to the workroom すずめ was not sent (rally-limit: ") {
		t.Fatalf("report = %+v %q %+v", envelopes, unsent, refused)
	}
}
