package server

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/peer"
)

// openHost は、入口を開いたホストを組む（mDNS は使わない）
func openHost(t *testing.T, name string) (*Hub, HostStatus) {
	t.Helper()
	h := emptyHub(t)
	saved := 0
	testHost(t, h, 0, &saved)
	setHostSettings(t, h, `{"@matomezu/network:connect-hosts":true,"@matomezu/network:host-name":"`+name+`","@matomezu/base:user-name":"`+name+`-user"}`)
	return h, waitHost(t, h, func(s HostStatus) bool { return s.Open })
}

func addrOf(s HostStatus) string { return net.JoinHostPort("127.0.0.1", strconv.Itoa(s.Port)) }

func waitFor(t *testing.T, what string, ok func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for !ok() {
		if time.Now().After(deadline) {
			t.Fatal("not reached: " + what)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func pairingPhase(h *Hub) string {
	if p := h.HostPeers().Pairing; p != nil {
		return p.Phase
	}
	return ""
}

type requestRecord struct {
	ID, HostID, Name, UserName, Addr, Code string
}

func requestsOf(h *Hub) []requestRecord {
	h.mu.Lock()
	defer h.mu.Unlock()
	var out []requestRecord
	for _, b := range h.recordsOfRole("pairing-requests") {
		var r requestRecord
		_ = json.Unmarshal(b, &r)
		out = append(out, r)
	}
	return out
}

func userDoes(t *testing.T, h *Hub, action, on string) {
	t.Helper()
	if out, err := h.Perform(performOne(action, json.RawMessage(`{}`), &engine.On{Record: on})); err != nil || !out.OK {
		t.Fatalf("%s = %+v, %v", action, out, err)
	}
}

// A が B に頼むと、B に頼みが載り、両方に同じ接続確認コードが出る。B の利用者が受け入れると、両方にペアリングしたホストが載り、互いの hello に通る。B は A の待ち受けアドレスを、頼みと A の hello で知る
func TestPairingAcceptedPutsBothSides(t *testing.T) {
	t.Parallel()
	a, as := openHost(t, "masa-wsl")
	b, bs := openHost(t, "win-lan")
	if err := a.StartPairing(addrOf(bs), true); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "the request on B", func() bool { return len(requestsOf(b)) == 1 })
	r := requestsOf(b)[0]
	waitFor(t, "A waits", func() bool { return pairingPhase(a) == "waiting" })
	p := a.HostPeers().Pairing
	if r.HostID != as.HostID || r.Name != "masa-wsl" || r.UserName != "masa-wsl-user" || p.Code != r.Code || len(r.Code) != 6 || p.HostID != bs.HostID || p.Name != "win-lan" || p.UserName != "win-lan-user" {
		t.Fatalf("request %+v, pairing %+v", r, p)
	}
	if !strings.HasPrefix(r.Addr, "127.0.0.1:") || r.Addr != addrOf(as) {
		t.Fatalf("request addr %q, A listens at %q", r.Addr, addrOf(as))
	}
	// 頼んだ側と頼まれた側の窓に出す名前は常駐が組む（頼みのレコードには書かない）
	head := func(id string) string { return strings.ToUpper(id[:4]) }
	if want := "win-lan-user@win-lan " + head(bs.HostID); p.Label != want {
		t.Errorf("pairing label %q, want %q", p.Label, want)
	}
	waitFor(t, "B tells the request's label", func() bool {
		q := b.HostPeers().Requests
		return len(q) == 1 && q[0].Request == r.ID && q[0].Label == "masa-wsl-user@masa-wsl "+head(as.HostID)
	})
	userDoes(t, b, "@matomezu/network:pairing-accept", r.ID)
	waitFor(t, "A is told", func() bool { return pairingPhase(a) == "accepted" })
	aPaired, bPaired := a.pairedHostRecords(), b.pairedHostRecords()
	if len(aPaired) != 1 || aPaired[0].HostID != bs.HostID || aPaired[0].Addr != addrOf(bs) || aPaired[0].Name != "win-lan" {
		t.Fatalf("A paired %+v", aPaired)
	}
	if len(bPaired) != 1 || bPaired[0].HostID != as.HostID || bPaired[0].Addr != "" {
		t.Fatalf("B paired %+v", bPaired)
	}
	if len(requestsOf(b)) != 0 {
		t.Fatal("the request stays on B")
	}
	// B は利用者から A の待ち受けアドレスを聞かないが、頼みの来た番地と A のポートで知る
	bSeesA := func() bool {
		l := b.HostPeers().Paired
		return len(l) == 1 && l[0].State == PeerConnected && l[0].Addr == addrOf(as) && l[0].Name == "masa-wsl"
	}
	waitFor(t, "B sees A connected", bSeesA)
	// B が忘れても（起動し直しなど）、A の確かめで知り直す。起動し直した B は A の待ち受けアドレスを知らないので、A へリバース接続を張れない
	// （張ったままだと、A の hello がその上を通り、頼みの来た番地が無いので B は知り直せない）
	bp := b.entrance.Load().peers
	bp.mu.Lock()
	clear(bp.live)
	for id, d := range bp.reverseOut {
		d.cancel()
		delete(bp.reverseOut, id)
	}
	bp.mu.Unlock()
	ap := a.entrance.Load().peers
	waitFor(t, "A lets go of the reverse connection B made", func() bool {
		ap.mu.Lock()
		defer ap.mu.Unlock()
		return !ap.takenLocked(bs.HostID)
	})
	a.CheckPeers()
	waitFor(t, "A sees B connected", func() bool {
		l := a.HostPeers().Paired
		return len(l) == 1 && l[0].State == PeerConnected && l[0].Name == "win-lan"
	})
	waitFor(t, "B learns where A listens from its hello", func() bool {
		l := b.HostPeers().Paired
		return len(l) == 1 && l[0].State == PeerConnected && l[0].Addr == addrOf(as)
	})
}

// B の利用者が断ると A に断りが届き、どちらにも載らない
func TestPairingDeclined(t *testing.T) {
	t.Parallel()
	a, _ := openHost(t, "a")
	b, bs := openHost(t, "b")
	_ = a.StartPairing(addrOf(bs), false)
	waitFor(t, "the request on B", func() bool { return len(requestsOf(b)) == 1 })
	userDoes(t, b, "@matomezu/network:pairing-decline", requestsOf(b)[0].ID)
	waitFor(t, "A is told", func() bool { return pairingPhase(a) == "declined" })
	if len(a.pairedHostRecords()) != 0 || len(b.pairedHostRecords()) != 0 {
		t.Fatal("paired after a decline")
	}
}

// A がやめると、B の頼みが消える
func TestPairingEndedByTheAskerRemovesTheRequest(t *testing.T) {
	t.Parallel()
	a, _ := openHost(t, "a")
	b, bs := openHost(t, "b")
	_ = a.StartPairing(addrOf(bs), false)
	waitFor(t, "the request on B", func() bool { return len(requestsOf(b)) == 1 })
	a.EndPairing()
	waitFor(t, "the request goes", func() bool { return len(requestsOf(b)) == 0 })
	if a.HostPeers().Pairing != nil {
		t.Fatal("the pairing stays on A")
	}
}

// 頼みを載せているあいだは、答えを決めない（決めると断ったことになり、頼みが B に残る）
func TestPairingRequestBeingPutIsNotDecided(t *testing.T) {
	t.Parallel()
	b, _ := openHost(t, "b")
	e := b.entrance.Load()
	putting := &incomingPairing{request: requestPutting, decided: make(chan peer.PairingOutcome, 1)}
	e.peers.mu.Lock()
	e.peers.incoming["putting"] = putting
	e.peers.mu.Unlock()
	b.followPeers(e)
	select {
	case o := <-putting.decided:
		t.Fatal("decided while being put:", o)
	default:
	}
}

// 自分自身には頼めない。届かない所は unreachable
func TestPairingWithItselfOrNobodyIsRefused(t *testing.T) {
	serial(t, "閉じたポートを誰も取らないことを当てにする（届かないこと）")
	a, as := openHost(t, "a")
	_ = a.StartPairing(addrOf(as), false)
	waitFor(t, "refused", func() bool { return pairingPhase(a) == "refused" })
	if a.HostPeers().Pairing.Reason != "self" {
		t.Fatalf("pairing %+v", a.HostPeers().Pairing)
	}
	ln, _ := net.Listen("tcp", "127.0.0.1:0")
	closed := ln.Addr().String()
	ln.Close()
	_ = a.StartPairing(closed, false)
	waitFor(t, "unreachable", func() bool { return pairingPhase(a) == "unreachable" })
}

func pair(t *testing.T) (a, b *Hub, as, bs HostStatus) {
	t.Helper()
	return pairBy(t, true)
}

// pairBy は、A が B に頼んで B が受け入れた 2 つを返す。manual が false なら、見つかったホストから選んだときと同じく、A のレコードに待ち受けアドレスが入らない
func pairBy(t *testing.T, manual bool) (a, b *Hub, as, bs HostStatus) {
	t.Helper()
	a, as = openHost(t, "a")
	b, bs = openHost(t, "b")
	_ = a.StartPairing(addrOf(bs), manual)
	waitFor(t, "the request on B", func() bool { return len(requestsOf(b)) == 1 })
	userDoes(t, b, "@matomezu/network:pairing-accept", requestsOf(b)[0].ID)
	waitFor(t, "accepted", func() bool { return pairingPhase(a) == "accepted" })
	return a, b, as, bs
}

// どちらの利用者がペアリングを解いても、相手に知らせ、相手の側も消える。どちらのレコードにも待ち受けアドレスが入っていなくても（見つかったホストから選んだ）、つながったときに知った所へ知らせる
func TestUnpairingTellsTheOtherHost(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name   string
		manual bool
		byB    bool
	}{{"asker, typed", true, false}, {"asker, found", false, false}, {"accepter", false, true}} {
		t.Run(c.name, func(t *testing.T) {
			a, b, _, _ := pairBy(t, c.manual)
			waitFor(t, "both connected", func() bool {
				pa, pb := a.HostPeers().Paired, b.HostPeers().Paired
				return len(pa) == 1 && pa[0].State == PeerConnected && len(pb) == 1 && pb[0].State == PeerConnected
			})
			by, other := a, b
			if c.byB {
				by, other = b, a
			}
			userDoes(t, by, "@matomezu/network:paired-host-remove", by.pairedHostRecords()[0].ID)
			waitFor(t, "the other unpairs too", func() bool { return len(other.pairedHostRecords()) == 0 })
		})
	}
}

// ペアリングを解くと、そのホストとの間のリプライを待つ 1 通の覚えを忘れる
func TestUnpairingForgetsTheReplyWaitsWithThatHost(t *testing.T) {
	t.Parallel()
	a, b, _, _ := pair(t)
	waitFor(t, "both connected", func() bool {
		pa, pb := a.HostPeers().Paired, b.HostPeers().Paired
		return len(pa) == 1 && pa[0].State == PeerConnected && len(pb) == 1 && pb[0].State == PeerConnected
	})
	b.mu.Lock()
	b.keepReplyHeld("q1", replyWait{peer: a.selfHostID()})
	b.mu.Unlock()
	kept := func() bool {
		b.mu.Lock()
		defer b.mu.Unlock()
		_, ok := b.replies.get("q1")
		return ok
	}
	// ペアリングしている間は、ペアリングしたホストの様子に合わせ直しても残る
	b.followPeers(b.entrance.Load())
	if !kept() {
		t.Fatal("the reply wait with a paired host was forgotten")
	}
	userDoes(t, b, "@matomezu/network:paired-host-remove", b.pairedHostRecords()[0].ID)
	waitFor(t, "B forgets the reply wait", func() bool { return !kept() })
}

// 片方にだけ載っているとき: 相手が「ペアリングしていない」と答えたら、自分の側も消す
func TestAHostThatAnswersNotPairedIsRemoved(t *testing.T) {
	t.Parallel()
	a, b, _, _ := pair(t)
	// B の側だけを、知らせずに消す（常駐として消す）
	b.dropPairedHost(b.entrance.Load().peers, a.HostStatus().HostID, "for the test")
	waitFor(t, "B forgot", func() bool { return len(b.pairedHostRecords()) == 0 })
	a.CheckPeers()
	waitFor(t, "A removes it", func() bool { return len(a.pairedHostRecords()) == 0 })
}

// こちらが頼んだペアリングの答えを待つ間は、その相手がペアリングしたホストかを決めずに待つ。頼みが終わるか、頼みの context が切れたら決める
func TestThePairedHostWaitsForTheAnswerItAwaits(t *testing.T) {
	t.Parallel()
	other := strings.Repeat("c", 64)
	for _, c := range []struct {
		name string
		end  func(h *Hub, e *hostEntrance, mine *HostPairing)
		ctx  time.Duration
		want bool
	}{
		{"accepted", func(h *Hub, e *hostEntrance, mine *HostPairing) {
			if out, err := h.performHostRole(addPairedHost, map[string]any{"hostId": other, "name": "o", "userName": "", "addr": ""}, ""); err != nil || !out.OK {
				t.Errorf("put = %+v %v", out, err)
			}
			h.setPairing(e, mine, func(p *HostPairing) { p.Phase = "accepted" })
		}, 0, true},
		{"refused", func(h *Hub, e *hostEntrance, mine *HostPairing) {
			h.setPairing(e, mine, func(p *HostPairing) { p.Phase = "refused" })
		}, 0, false},
		{"ended", func(h *Hub, _ *hostEntrance, _ *HostPairing) { h.EndPairing() }, 0, false},
		{"the ask is gone", nil, 50 * time.Millisecond, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			h, _ := openHost(t, "a")
			e := h.entrance.Load()
			mine := &HostPairing{Phase: "waiting", HostID: other}
			e.peers.mu.Lock()
			e.peers.outgoing = mine
			e.peers.movedLocked()
			e.peers.mu.Unlock()
			ctx := t.Context()
			if c.ctx > 0 {
				var cancel context.CancelFunc
				ctx, cancel = context.WithTimeout(ctx, c.ctx)
				defer cancel()
			}
			got := make(chan bool, 1)
			go func() { got <- h.pairedHostOrWait(ctx, other) }()
			if c.end != nil {
				c.end(h, e, mine)
			}
			select {
			case g := <-got:
				if g != c.want {
					t.Fatalf("paired = %v, want %v", g, c.want)
				}
				if c.ctx > 0 && ctx.Err() == nil {
					t.Fatal("answered before the ask was gone")
				}
			case <-time.After(10 * time.Second):
				t.Fatal("no answer")
			}
		})
	}
}

// 受け入れた相手からの確かめが、こちらが記録を書くより先に届いても、相手はペアリングを消さない
func TestTheAccepterKeepsThePairingWhileTheAskerWrites(t *testing.T) {
	t.Parallel()
	a, b, _, bs := pair(t)
	ea := a.entrance.Load()
	mine := &HostPairing{Phase: "waiting", HostID: bs.HostID}
	ea.peers.mu.Lock()
	ea.peers.outgoing = mine
	ea.peers.movedLocked()
	ea.peers.mu.Unlock()
	rec := a.pairedHostRecords()[0]
	a.dropPairedHost(ea.peers, bs.HostID, "for the test")
	waitFor(t, "A forgot", func() bool { return len(a.pairedHostRecords()) == 0 })
	checked := make(chan struct{})
	go func() {
		defer close(checked)
		b.checkPeer(b.entrance.Load(), b.pairedHostRecords()[0], "")
	}()
	if out, err := a.performHostRole(addPairedHost, map[string]any{"hostId": bs.HostID, "name": rec.Name, "userName": "", "addr": rec.Addr}, ""); err != nil || !out.OK {
		t.Fatalf("put = %+v %v", out, err)
	}
	a.setPairing(ea, mine, func(p *HostPairing) { p.Phase = "accepted" })
	<-checked
	if len(b.pairedHostRecords()) != 1 {
		t.Fatal("B dropped the pairing")
	}
}

// ペアリングしていない相手は Pinned の口に通らず、「ペアリングしていない」と答える。ペアリングの頼みの口は commit が無ければ reveal を断る
func TestTheEntranceRefusesStrangers(t *testing.T) {
	t.Parallel()
	_, bs := openHost(t, "b")
	other, err := peer.LoadOrCreate(filepath.Join(t.TempDir(), "other.key"))
	if err != nil {
		t.Fatal(err)
	}
	c := peer.Client(other, bs.HostID, peer.Protocol, 5*time.Second)
	if _, err := c.Get("https://" + addrOf(bs) + peer.HelloPath); !errors.Is(err, peer.ErrNotPaired) {
		t.Fatalf("hello: want not paired, got %v", err)
	}
	res, err := c.Post("https://"+addrOf(bs)+peer.PairingPath, "application/json", strings.NewReader(`{"step":"reveal","nonce":"x"}`))
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusConflict {
		t.Fatalf("reveal without commit = %d", res.StatusCode)
	}
}

// 起動し直す前の受け入れ待ちの頼みは、入口を用意するときに消す
func TestLeftoverRequestsAreRemovedAtStart(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	put := `{"hostId":"` + strings.Repeat("c", 64) + `","name":"x","userName":"","addr":"1.2.3.4:5","code":"123456"}`
	if out, err := h.Perform(performOne("@matomezu/network:pairing-request-add", json.RawMessage(put), nil)); err != nil || !out.OK {
		t.Fatalf("put = %+v %v", out, err)
	}
	saved := 0
	testHost(t, h, 0, &saved)
	if len(requestsOf(h)) != 0 {
		t.Fatal("the leftover request stays")
	}
}

// ペアリングすると、両方のホストのレコードに最後につながった時刻が入る
func TestPairingWritesLastConnected(t *testing.T) {
	t.Parallel()
	a, b, _, _ := pair(t)
	for _, h := range []*Hub{a, b} {
		if r := h.pairedHostRecords(); len(r) != 1 || r[0].LastConnectedAt == "" {
			t.Fatalf("paired %+v", r)
		}
	}
}

// つながったと確かめると、最後につながった時刻が connectedStampEvery より古ければ、役のアクションで今に書き直す。新しければ書かない
func TestConnectedRewritesAStaleLastConnected(t *testing.T) {
	t.Parallel()
	a, _, _, bs := pair(t)
	rec := a.pairedHostRecords()[0]
	const old = "2026-11-01T00:00:00.000Z"
	if out, err := a.Perform(Perform{Actions: []engine.BulkAction{{Action: "@matomezu/network:paired-host-connected-mark", Args: json.RawMessage(`{}`), On: &engine.On{Record: rec.ID}, Now: old}}}); err != nil || !out.OK {
		t.Fatal(err, out)
	}
	a.noteConnected(bs.HostID, nil)
	fresh := a.pairedHostRecords()[0].LastConnectedAt
	if fresh <= old {
		t.Fatalf("not rewritten: %s", fresh)
	}
	a.noteConnected(bs.HostID, nil)
	if got := a.pairedHostRecords()[0].LastConnectedAt; got != fresh {
		t.Fatalf("rewritten again: %s, was %s", got, fresh)
	}
	now := time.Date(2026, 11, 29, 9, 0, 0, 0, time.UTC)
	for last, due := range map[string]bool{
		"2026-11-29T08:30:00.000Z": false,
		"2026-11-29T08:00:00.000Z": true,
		"":                         true,
	} {
		if got := connectedStampDue(last, now); got != due {
			t.Errorf("%q: got %v, want %v", last, got, due)
		}
	}
}
