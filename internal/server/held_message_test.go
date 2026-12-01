package server

import (
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/peer"
)

// heldCount は、ホスト h が持つ、未配達のメッセージの数
func heldCount(h *Hub) int {
	q := &h.hostQueues
	q.mu.Lock()
	defer q.mu.Unlock()
	n := 0
	for _, hq := range q.held {
		n += len(hq.items)
	}
	return n
}

// 受けるホストに窓が無ければ、送ったホストが持ち（delivers: host-returns）、あとから送った物も後ろに並べる。窓が開いたら、送った順に 1 通ずつ届く
func TestAMessageWaitsForTheWindowAndArrivesInOrder(t *testing.T) {
	t.Parallel()
	crossesHosts(t)
	as, bs, a, b := pairedWorlds(t)
	la, lb := aliasIn(t, b), aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	b.mu.Lock()
	b.windowsGoneAt = time.Now().Add(-2 * windowGrace)
	b.mu.Unlock()
	for _, text := range []string{"1 通目", "2 通目"} {
		if sent := sendTo(t, as.URL, s1, lb, "s2", text); !sent.OK || !sent.Queued || sent.Delivers != aiwire.DeliversHostReturns {
			t.Fatalf("sent %s = %+v", text, sent)
		}
	}
	if n := heldCount(a); n != 2 {
		t.Fatalf("held = %d", n)
	}
	if got := wakes(b, b.OpenWakesWith("200", "", "", WakeLimits{})); len(got) != 0 {
		t.Fatalf("it arrived without a window: %q", got)
	}
	c := b.Join()
	defer b.Leave(c)
	var got []string
	waitFor(t, "both arrive", func() bool {
		got = append(got, wakes(b, b.OpenWakesWith("200", "", "", WakeLimits{}))...)
		return len(got) >= 2 && heldCount(a) == 0
	})
	want := []string{`matomezu from AI "s1" on host "` + la + `": "1 通目"`, `matomezu from AI "s1" on host "` + la + `": "2 通目"`}
	if len(got) != 2 || got[0] != want[0] || got[1] != want[1] {
		t.Fatalf("wakes = %q", got)
	}
}

// 答えが無かったが実は届いていた 1 通を、同じ封筒で送り直しても、受けたホストでは 1 通になる
func TestAResentMessageThatHadArrivedComesOnce(t *testing.T) {
	t.Parallel()
	crossesHosts(t)
	as, bs, a, b := pairedWorlds(t)
	la, lb := aliasIn(t, b), aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	env := Envelope{ID: newEnvelopeID(), From: Address{Host: a.selfHostID(), Workroom: "s1"}, To: Address{Host: b.selfHostID(), Workroom: "s2"}, Text: "やあ", Sender: "ai"}
	if got := b.receiveEnvelope(env); !got.OK {
		t.Fatalf("received = %+v", got)
	}
	a.holdMessage(delivery{envelope: env, from: s1, toHost: b.selfHostID(), host: lb}, time.Now())
	a.resendHeld(b.selfHostID(), true)
	if n := heldCount(a); n != 0 {
		t.Fatalf("held = %d", n)
	}
	if got := wakes(b, b.OpenWakesWith("200", "", "", WakeLimits{})); len(got) != 1 || got[0] != `matomezu from AI "s1" on host "`+la+`": "やあ"` {
		t.Fatalf("wakes = %q", got)
	}
}

// 送り直して断られた物と、期限を過ぎた物は捨て、送り手の AI に知らせる
func TestARefusedOrExpiredHeldMessageIsDroppedAndTold(t *testing.T) {
	t.Parallel()
	crossesHosts(t)
	as, bs, a, b := pairedWorlds(t)
	lb := aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	hold := func(to, text string, at time.Time) {
		env := Envelope{ID: newEnvelopeID(), From: Address{Host: a.selfHostID(), Workroom: "s1"}, To: Address{Host: b.selfHostID(), Workroom: to}, Text: text, Sender: "ai"}
		a.holdMessage(delivery{envelope: env, from: s1, toHost: b.selfHostID(), host: lb}, at)
	}
	hold("nobody", "誰も", time.Now())
	hold("s2", "古い", time.Now().Add(-heldMessageTTL))
	a.resendHeld(b.selfHostID(), true)
	if n := heldCount(a); n != 0 {
		t.Fatalf("held = %d", n)
	}
	got := wakes(a, a.OpenWakesWith("100", "", "", WakeLimits{}))
	if len(got) != 2 || !strings.Contains(got[0], `the workroom nobody on host `+lb) || !strings.Contains(got[0], `誰も`) || !strings.Contains(got[0], `was not delivered (unknown-recipient`) ||
		!strings.Contains(got[1], `古い`) || !strings.Contains(got[1], `was not delivered (unreachable: host `+lb+` could not be reached for 24h0m0s)`) {
		t.Fatalf("wakes = %q", got)
	}
	if got := wakes(b, b.OpenWakesWith("200", "", "", WakeLimits{})); len(got) != 0 {
		t.Fatalf("it arrived: %q", got)
	}
}

// ペアリングを解いたら、そのホストへの未配達のメッセージを捨てて知らせる
func TestUnpairingDropsTheHeldMessages(t *testing.T) {
	t.Parallel()
	crossesHosts(t)
	as, bs, a, b := pairedWorlds(t)
	lb := aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	b.mu.Lock()
	b.windowsGoneAt = time.Now().Add(-2 * windowGrace)
	b.mu.Unlock()
	if sent := sendTo(t, as.URL, s1, lb, "s2", "やあ"); sent.Delivers != aiwire.DeliversHostReturns {
		t.Fatalf("sent = %+v", sent)
	}
	rec := a.pairedHostRecords()[0]
	if out, err := a.Perform(performOne("@matomezu/network:paired-host-remove", json.RawMessage(`{}`), &engine.On{Record: rec.ID})); err != nil || !out.OK {
		t.Fatalf("remove = %+v, %v", out, err)
	}
	waitFor(t, "A drops it", func() bool { return heldCount(a) == 0 })
	if got := wakes(a, a.OpenWakesWith("100", "", "", WakeLimits{})); len(got) != 1 || !strings.Contains(got[0], "was not delivered (unreachable: this host is not paired with that host any more)") {
		t.Fatalf("wakes = %q", got)
	}
}

// あとで通り得る失敗だけを送り直す: つなげない・TLS を結べない・答えが無い。鍵の食い違い・版の違い・ペアリングしていない・相手が受けなかった、は送り直さない
func TestOnlyFailuresThatMayPassLaterAreHeld(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		err  error
		want bool
	}{
		{&net.OpError{Op: "dial", Err: errors.New("connection refused")}, true},
		{errors.New("net/http: TLS handshake timeout"), true},
		{errors.New("context deadline exceeded (Client.Timeout exceeded while awaiting headers)"), true},
		{fmt.Errorf("Post: %w", peer.ErrKeyMismatch), false},
		{fmt.Errorf("Post: %w", peer.ProtocolMismatchError{Ours: 1, Theirs: 2}), false},
		{peer.ErrNotPaired, false},
		{fmt.Errorf("post: %w", answeredError{404}), false},
	} {
		if got := mayPassLater(c.err); got != c.want {
			t.Errorf("mayPassLater(%v) = %v, want %v", c.err, got, c.want)
		}
	}
}

// 未配達のメッセージは、ペアリングしたホストの様子に送った順で載り（キャンセルの知らせは載せない）、利用者が捨てると消え、送り手の AI に知らせる
func TestTheUserDropsAnUndeliveredMessage(t *testing.T) {
	t.Parallel()
	crossesHosts(t)
	as, bs, a, b := pairedWorlds(t)
	lb := aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	b.mu.Lock()
	b.windowsGoneAt = time.Now().Add(-2 * windowGrace)
	b.mu.Unlock()
	if sent := sendTo(t, as.URL, s1, lb, "s2", "やあ"); sent.Delivers != aiwire.DeliversHostReturns {
		t.Fatalf("sent = %+v", sent)
	}
	a.holdMessage(delivery{envelope: Envelope{ID: newEnvelopeID(), To: Address{Host: b.selfHostID()}, Cancel: "x"}, toHost: b.selfHostID(), host: lb}, time.Now())
	rows := a.HostPeers().Paired[0].Undelivered
	if len(rows) != 1 || rows[0].From != "s1" || rows[0].To != "s2" || rows[0].Gist != "やあ" {
		t.Fatalf("undelivered = %+v", rows)
	}
	waitFor(t, "not sending now", func() bool {
		q := &a.hostQueues
		q.mu.Lock()
		defer q.mu.Unlock()
		return !q.held[b.selfHostID()].sending
	})
	a.DropUndelivered(b.selfHostID(), rows[0].ID)
	if rows := a.HostPeers().Paired[0].Undelivered; len(rows) != 0 {
		t.Fatalf("undelivered = %+v", rows)
	}
	if got := wakes(a, a.OpenWakesWith("100", "", "", WakeLimits{})); len(got) != 1 || !strings.Contains(got[0], "was not delivered (dropped: the user of this host dropped it)") {
		t.Fatalf("wakes = %q", got)
	}
}
