package server

import (
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/peer"
)

// closeWindows は、ホスト h を、窓の無い様子にする（最後の窓が外れてから、しばらく経った）
func closeWindows(h *Hub) {
	h.mu.Lock()
	h.windowsGoneAt = time.Now().Add(-2 * windowGrace)
	h.mu.Unlock()
}

// slowRetries は、ホスト h が未配達のメッセージ（ホスト接続待ち）を間を置いて送り直さないようにする（つながったと分かったときだけ送り直す）
func slowRetries(h *Hub) {
	h.hostQueues.mu.Lock()
	h.hostQueues.retryFirst, h.hostQueues.retryMax = time.Hour, time.Hour
	h.hostQueues.mu.Unlock()
}

// heldCount は、ホスト h が持つ、未配達のメッセージ（ホスト接続待ち）の数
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

// heldLogOf は、ホスト h が常駐のログに書く、未配達のメッセージの出来事を受ける所にする（h がまだ何も書いていないうちに呼ぶ）
func heldLogOf(h *Hub) *lockedLog {
	l := &lockedLog{}
	h.hostQueues.log = l
	return l
}

// lockedLog は、いくつもの goroutine から書かれるログ
type lockedLog struct {
	mu sync.Mutex
	b  strings.Builder
}

func (l *lockedLog) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}

// count は、ログのうち want を含む行の数
func (l *lockedLog) count(want string) int {
	l.mu.Lock()
	defer l.mu.Unlock()
	n := 0
	for line := range strings.Lines(l.b.String()) {
		if strings.Contains(line, want) {
			n++
		}
	}
	return n
}

// 受けるホストに窓が無ければ、送ったホストが持ち（delivers: host-returns）、あとから送った物も後ろに並べる。窓が開いたら（受けたホストがつながりを確かめ直し）、送った順に 1 通ずつ届く
func TestAMessageWaitsForTheWindowAndArrivesInOrder(t *testing.T) {
	t.Parallel()
	as, bs, a, b := pairedWorlds(t)
	la, lb := aliasIn(t, b), aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	closeWindows(b)
	slowRetries(a)
	alog, blog := heldLogOf(a), heldLogOf(b)
	screen := "http://127.0.0.1:5399/"
	b.screenURL.Store(&screen)
	// 送り手の AI への答えは、届かない理由と、受けるホストの画面の URL を言う（2 通目は、先の物の後ろに並んだと言う）
	wantDetails := []string{
		"the user of host " + lb + " has no matomezu screen open now (on that machine, the screen of the matomezu it runs is at " + screen + "; the user can open it there); this host keeps the message and sends it again when that host can take it",
		"earlier messages to host " + lb + " wait to be sent again (the user of host " + lb + " has no matomezu screen open now (on that machine, the screen of the matomezu it runs is at " + screen + "; the user can open it there)); this one waits behind them and is sent after them",
	}
	for i, text := range []string{"1 通目", "2 通目"} {
		if sent := sendTo(t, as.URL, s1, lb, "s2", text); !sent.OK || !sent.Queued || sent.Delivers != aiwire.DeliversHostReturns || sent.Detail != wantDetails[i] {
			t.Fatalf("sent %s = %+v", text, sent)
		}
	}
	if n := heldCount(a); n != 2 {
		t.Fatalf("held = %d", n)
	}
	if got := wakes(b, b.OpenWakesWith("200", "", "", WakeLimits{})); len(got) != 0 {
		t.Fatalf("it arrived without a window: %q", got)
	}
	// 画面には、届かなかった理由と、受けるホストの画面の URL を出す
	var why *HeldWhy
	for _, l := range a.HostPeers().Paired {
		if l.HostID == b.selfHostID() {
			why = l.HeldWhy
		}
	}
	if why == nil || *why != (HeldWhy{Reason: reasonNoWindow, Screen: screen}) {
		t.Fatalf("held why = %+v", why)
	}
	c := b.Join("")
	defer b.Leave(c.conn)
	waitFor(t, "both arrive", func() bool { return len(pendingNow(b)) == 2 && heldCount(a) == 0 })
	// 常駐のログ: 送ったホストは、届かなかった理由を 1 回と、届き終わったことを書き、受けたホストは、窓が無いので断ったことを 1 回書く
	waitFor(t, "the log of the carried messages", func() bool { return alog.count("took 2 held messages") == 1 })
	if n := alog.count("did not take them: no-window"); n != 1 {
		t.Fatalf("no-window lines = %d\n%s", n, alog.b.String())
	}
	if n := blog.count("refused a message from host " + la); n != 1 {
		t.Fatalf("refused lines = %d\n%s", n, blog.b.String())
	}
	got := approvedWakes(t, b, "200")
	want := []string{`matomezu from AI "s1" on host "` + la + `" ` + aiwire.AsUserMark + `: "1 通目"` + messageWorkflow, `matomezu from AI "s1" on host "` + la + `" ` + aiwire.AsUserMark + `: "2 通目"` + messageWorkflow}
	if len(got) != 2 || got[0] != want[0] || got[1] != want[1] {
		t.Fatalf("wakes = %q", got)
	}
}

// 答えが無かったが実は届いていた 1 通を、同じ封筒で送り直しても、受けたホストでは 1 通になる
func TestAResentMessageThatHadArrivedComesOnce(t *testing.T) {
	t.Parallel()
	as, bs, a, b := pairedWorlds(t)
	la, lb := aliasIn(t, b), aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	env := Envelope{ID: newEnvelopeID(), From: WorkroomAddress{Host: a.selfHostID(), Workroom: "s1"}, To: WorkroomAddress{Host: b.selfHostID(), Workroom: "s2"}, Text: "やあ", Sender: "ai"}
	// 承認待ちは awaitsUser で答え、delivers には、この項目を知らない版の送り手も読める値だけを入れる
	if got := b.receiveEnvelope(env); !got.OK || !got.AwaitsUser || got.Delivers != aiwire.DeliversUnknown {
		t.Fatalf("received = %+v", got)
	}
	a.addHeldMessage(delivery{envelope: env, from: s1, toHost: b.selfHostID(), host: lb}, time.Now(), MessageSent{Reason: reasonUnreachable})
	a.resendHeldMessages(b.selfHostID(), true)
	if n := heldCount(a); n != 0 {
		t.Fatalf("held = %d", n)
	}
	if got := approvedWakes(t, b, "200"); len(got) != 1 || got[0] != `matomezu from AI "s1" on host "`+la+`" `+aiwire.AsUserMark+`: "やあ"`+messageWorkflow {
		t.Fatalf("wakes = %q", got)
	}
}

// 送り直して断られた物と、期限を過ぎた物は捨て、送り手の AI に知らせる
func TestARefusedOrExpiredHeldMessageIsDroppedAndTold(t *testing.T) {
	t.Parallel()
	as, bs, a, b := pairedWorlds(t)
	lb := aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	alog := heldLogOf(a)
	hold := func(to, text string, at time.Time) {
		env := Envelope{ID: newEnvelopeID(), From: WorkroomAddress{Host: a.selfHostID(), Workroom: "s1"}, To: WorkroomAddress{Host: b.selfHostID(), Workroom: to}, Text: text, Sender: "ai"}
		a.addHeldMessage(delivery{envelope: env, from: s1, toHost: b.selfHostID(), host: lb}, at, MessageSent{Reason: reasonUnreachable})
	}
	hold("nobody", "誰も", time.Now())
	hold("s2", "古い", time.Now().Add(-heldMessageTTL))
	a.resendHeldMessages(b.selfHostID(), true)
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
	if alog.count("dropped a message to host "+lb) != 2 || alog.count("took ") != 0 {
		t.Fatalf("log = %s", alog.b.String())
	}
}

// 届かない理由は、変わったときだけ常駐のログに書く
func TestTheHeldReasonIsLoggedWhenItChanges(t *testing.T) {
	t.Parallel()
	hq := &heldQueue{label: "B"}
	got := []string{}
	for _, reason := range []string{reasonNoAnswer, reasonNoAnswer, "", reasonNoWindow, reasonNoWindow} {
		got = append(got, noteHeldReasonLocked("abcdef0123", hq, MessageSent{Reason: reason}))
	}
	want := []string{"host B (abcdef01) did not take them: no-answer; they are sent again later", "", "", "host B (abcdef01) did not take them: no-window; they are sent again later (before: no-answer)", ""}
	if !slices.Equal(got, want) {
		t.Fatalf("lines = %q", got)
	}
	if line := heldCarriedLine("abcdef0123", hq, time.Now()); line != "" {
		t.Fatalf("carried nothing: %q", line)
	}
}

// ペアリングを解いたら、そのホストへの未配達のメッセージ（ホスト接続待ち）を捨てて知らせる
func TestUnpairingDropsTheHeldMessages(t *testing.T) {
	t.Parallel()
	as, bs, a, b := pairedWorlds(t)
	lb := aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	closeWindows(b)
	if sent := sendTo(t, as.URL, s1, lb, "s2", "やあ"); sent.Delivers != aiwire.DeliversHostReturns {
		t.Fatalf("sent = %+v", sent)
	}
	rec := a.pairedHostRecords()[0]
	if out, err := a.Perform(performOne("@matomezu/network:paired-host-remove", json.RawMessage(`{}`), &engine.On{Record: rec.ID})); err != nil || !out.OK {
		t.Fatalf("remove = %+v, %v", out, err)
	}
	var got []string
	waitFor(t, "A drops it and tells s1", func() bool {
		got = append(got, wakes(a, a.OpenWakesWith("100", "", "", WakeLimits{}))...)
		return heldCount(a) == 0 && len(got) > 0
	})
	if len(got) != 1 || !strings.Contains(got[0], "was not delivered (unreachable: this host is not paired with that host any more)") {
		t.Fatalf("wakes = %q", got)
	}
}

// 届いていない失敗のうち、鍵の食い違いだけは送り直さない（ペアリングしていない・版の違い・相手が受けなかった、は carryEnvelope が先に分ける）
func TestOnlyFailuresThatMayPassLaterAreHeld(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		err  error
		want bool
	}{
		{&net.OpError{Op: "dial", Err: errors.New("connection refused")}, true},
		{errors.New("net/http: TLS handshake timeout"), true},
		{fmt.Errorf("Post: %w", peer.ErrKeyMismatch), false},
	} {
		if got := mayPassLater(c.err); got != c.want {
			t.Errorf("mayPassLater(%v) = %v, want %v", c.err, got, c.want)
		}
	}
}

// 未配達のメッセージ（ホスト接続待ち）は、ペアリングしたホストの様子に送った順で載り（キャンセルの知らせは載せない）、利用者が捨てると消え、送り手の AI に知らせる
func TestTheUserDropsAHeldMessage(t *testing.T) {
	t.Parallel()
	as, bs, a, b := pairedWorlds(t)
	lb := aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	closeWindows(b)
	slowRetries(a)
	if sent := sendTo(t, as.URL, s1, lb, "s2", "やあ"); sent.Delivers != aiwire.DeliversHostReturns {
		t.Fatalf("sent = %+v", sent)
	}
	a.addHeldMessage(delivery{envelope: Envelope{ID: newEnvelopeID(), To: WorkroomAddress{Host: b.selfHostID()}, Cancel: "x"}, toHost: b.selfHostID(), host: lb}, time.Now(), MessageSent{Reason: reasonUnreachable})
	rows := a.HostPeers().Paired[0].HeldMessages
	if len(rows) != 1 || rows[0].From != "s1" || rows[0].To != "s2" || rows[0].Gist != "やあ" {
		t.Fatalf("held = %+v", rows)
	}
	a.DropHeldMessage(b.selfHostID(), rows[0].ID)
	if rows := a.HostPeers().Paired[0].HeldMessages; len(rows) != 0 {
		t.Fatalf("held = %+v", rows)
	}
	if got := wakes(a, a.OpenWakesWith("100", "", "", WakeLimits{})); len(got) != 1 || !strings.Contains(got[0], "was not delivered (dropped: the user of this host dropped it)") {
		t.Fatalf("wakes = %q", got)
	}
}

// 送り直している最中の先頭を捨てる頼みは、戻ったときに片付ける: 届いていれば知らせず、届かなければ（また届かなくても）頼みの理由で 1 度だけ知らせる。
// キューが外されていれば、続けて送らない。送り手がもう参加者でなければ知らせない
func TestAHeldMessageDroppedWhileResendingIsSettledOnce(t *testing.T) {
	t.Parallel()
	as, _, a, b := pairedWorlds(t)
	lb := aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	for _, c := range []struct {
		name, from string
		sent       MessageSent
		later      bool
		detached   bool
		want       string
	}{
		{"arrived", s1, MessageSent{OK: true}, false, false, ""},
		{"refused", s1, MessageSent{Reason: "unknown-recipient"}, false, false, "was not delivered (dropped: the user of this host dropped it)"},
		{"not yet", s1, MessageSent{Reason: "no-answer"}, true, true, "was not delivered (dropped: the user of this host dropped it)"},
		{"sender left", "nobody", MessageSent{Reason: "no-answer"}, true, false, ""},
	} {
		env := Envelope{ID: newEnvelopeID(), From: WorkroomAddress{Host: a.selfHostID(), Workroom: "s1"}, To: WorkroomAddress{Host: b.selfHostID(), Workroom: "s2"}, Text: c.name, Sender: "ai"}
		m := heldMessage{d: delivery{envelope: env, from: c.from, toHost: b.selfHostID(), host: lb}, heldAt: time.Now()}
		hq := &heldQueue{items: []heldMessage{m}, sending: true, drop: &heldDrop{reason: "dropped", detail: "the user of this host dropped it"}}
		q := &a.hostQueues
		q.mu.Lock()
		if q.held == nil {
			q.held = map[string]*heldQueue{}
		}
		if !c.detached {
			q.held[b.selfHostID()] = hq
		}
		q.mu.Unlock()
		more := a.settleResent(b.selfHostID(), hq, m, c.sent, c.later, "")
		if more == c.detached || len(hq.items) != 0 || hq.drop != nil {
			t.Errorf("%s: more = %v, items = %d", c.name, more, len(hq.items))
		}
		got := wakes(a, a.OpenWakesWith("100", "", "", WakeLimits{}))
		if c.want == "" && len(got) != 0 || c.want != "" && (len(got) != 1 || !strings.Contains(got[0], c.want)) {
			t.Errorf("%s: wakes = %q", c.name, got)
		}
		q.mu.Lock()
		delete(q.held, b.selfHostID())
		q.mu.Unlock()
	}
}

// 1 つのホストへ持つのは上限まで。超えた 1 通は持たずに断る
func TestHeldMessagesHaveALimit(t *testing.T) {
	t.Parallel()
	_, _, a, _ := pairedWorlds(t)
	slowRetries(a)
	unknown := strings.Repeat("c", 64) // ペアリングしていないホスト（送り直しても届かない）
	d := delivery{envelope: Envelope{To: WorkroomAddress{Host: unknown, Workroom: "s2"}, Text: "x"}, toHost: unknown, host: "C"}
	for range heldMessagesMax {
		d.envelope.ID = newEnvelopeID()
		if sent, _ := a.addHeldMessage(d, time.Now(), MessageSent{Reason: reasonUnreachable}); !sent.OK {
			t.Fatalf("sent = %+v", sent)
		}
	}
	d.envelope.ID = newEnvelopeID()
	if sent, added := a.addHeldMessage(d, time.Now(), MessageSent{Reason: reasonUnreachable}); sent.OK || sent.Reason != "unreachable" || !added {
		t.Fatalf("sent = %+v", sent)
	}
	if n := heldCount(a); n != heldMessagesMax {
		t.Fatalf("held = %d", n)
	}
}

// ほかのホストとつながない設定にしたら、未配達のメッセージ（ホスト接続待ち）を捨てて送り手の AI に知らせる。キャンセルの知らせは画面に出さず、捨てても誰にも知らせない
func TestTurningTheConnectionOffDropsTheHeldMessages(t *testing.T) {
	t.Parallel()
	as, bs, a, b := pairedWorlds(t)
	lb := aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	closeWindows(b)
	slowRetries(a)
	if sent := sendTo(t, as.URL, s1, lb, "s2", "やあ"); sent.Delivers != aiwire.DeliversHostReturns {
		t.Fatalf("sent = %+v", sent)
	}
	a.addHeldMessage(delivery{envelope: Envelope{ID: newEnvelopeID(), To: WorkroomAddress{Host: b.selfHostID()}, Cancel: "x"}, toHost: b.selfHostID(), host: lb}, time.Now(), MessageSent{Reason: reasonUnreachable})
	if n, rows := heldCount(a), a.HostPeers().Paired[0].HeldMessages; n != 2 || len(rows) != 1 {
		t.Fatalf("held = %d, rows = %+v", n, rows)
	}
	setHostSettings(t, a, `{"@matomezu/network:connect-hosts":false}`)
	waitFor(t, "A drops them", func() bool { return heldCount(a) == 0 })
	var got []string
	waitFor(t, "s1 is told once", func() bool {
		got = append(got, wakes(a, a.OpenWakesWith("100", "", "", WakeLimits{}))...)
		return len(got) >= 1
	})
	if len(got) != 1 || !strings.Contains(got[0], "was not delivered (unreachable: this host does not connect to other hosts now (the user's setting is off))") {
		t.Fatalf("wakes = %q", got)
	}
}

// 持ったときの答えの文は、知っている理由だけを言う（起動し直したあとや、前の物が届いたあとで、まだ理由を知らなければ言わない）
func TestTheHeldDetailSaysOnlyWhatIsKnown(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		reason, screen string
		behind         bool
		want           string
	}{
		{reasonNoWindow, "", false, "the user of host B has no matomezu screen open now; this host keeps the message and sends it again when that host can take it"},
		{reasonNoAnswer, "", false, "host B did not answer; this host keeps the message and sends it again when that host can take it"},
		{reasonNoRoute, "", false, "host B cannot be reached now; this host keeps the message and sends it again when that host can take it"},
		{"", "", true, "earlier messages to host B wait to be sent again; this one waits behind them and is sent after them"},
	} {
		if got := heldDetail("B", c.reason, c.screen, c.behind); got != c.want {
			t.Errorf("%s behind=%v: %q", c.reason, c.behind, got)
		}
	}
}

// 送り直して 1 通届いたら、前の理由を忘れる（次の 1 通の答えと画面に古い理由を出さず、また届かなければもう一度ログに書く）
func TestAnArrivedMessageForgetsTheOldReason(t *testing.T) {
	t.Parallel()
	// ペアリングしていないホスト宛てにする（つながったと分かって送り直すのと、ぶつからないように）
	_, _, a, _ := pairedWorlds(t)
	alog := heldLogOf(a)
	to := strings.Repeat("ab", 32)
	d := func() delivery {
		return delivery{envelope: Envelope{ID: newEnvelopeID(), To: WorkroomAddress{Host: to, Workroom: "s2"}, Text: "x"}, toHost: to, host: "B"}
	}
	slowRetries(a)
	a.addHeldMessage(d(), time.Now(), MessageSent{Reason: reasonNoWindow, Screen: "http://127.0.0.1:5399/"})
	a.addHeldMessage(d(), time.Now(), MessageSent{})
	q := &a.hostQueues
	q.mu.Lock()
	hq := q.held[to]
	m := hq.items[0]
	hq.sending = true
	q.mu.Unlock()
	if !a.settleResent(to, hq, m, MessageSent{OK: true}, false, "") {
		t.Fatal("it did not go on to the next one")
	}
	q.mu.Lock()
	reason, screen := hq.reason, hq.screen
	q.mu.Unlock()
	if reason != "" || screen != "" {
		t.Fatalf("reason = %q, screen = %q", reason, screen)
	}
	if sent, _ := a.addHeldMessage(d(), time.Now(), MessageSent{}); sent.Detail != "earlier messages to host B wait to be sent again; this one waits behind them and is sent after them" {
		t.Fatalf("detail = %q", sent.Detail)
	}
	q.mu.Lock()
	line := noteHeldReasonLocked(to, hq, MessageSent{Reason: reasonNoWindow})
	q.mu.Unlock()
	if line == "" || alog.count("did not take them: no-window") != 1 {
		t.Fatalf("line = %q, log = %s", line, alog.b.String())
	}
}
