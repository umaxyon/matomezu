package server

import (
	"net"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/peer"
)

func pairedState(h *Hub) PeerState {
	if p := h.HostPeers().Paired; len(p) == 1 {
		return p[0].State
	}
	return ""
}

func sightingChecked(h *Hub, id string) func() bool {
	return func() bool {
		ps := h.entrance.Load().peers
		ps.mu.Lock()
		defer ps.mu.Unlock()
		return ps.fetching["sighting "+id] == fetchIdle
	}
}

func sightingAt(t *testing.T, hostID, addr string) peer.Sighting {
	t.Helper()
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		t.Fatal(err)
	}
	n, _ := strconv.Atoi(port)
	return peer.Sighting{HostID: hostID, Protocol: peer.Protocol, Addr: host, Port: n}
}

// ペアリングしたホストの id を名乗る偽の知らせ（いなくなる・違う所にいる）が届いても、届かない・鍵が合わない様子にならない。
// 鍵で確かめた相手の答え（版が合わない）と、本当に閉じたことは、様子に出る
func TestForgedSightingsDoNotChangeAPairedHost(t *testing.T) {
	t.Parallel()
	a, b, _, _ := pair(t)
	waitFor(t, "connected", func() bool { return pairedState(a) == PeerConnected })
	e, id := a.entrance.Load(), a.pairedHostRecords()[0].HostID
	see := func(s peer.Sighting, gone bool) PeerState {
		t.Helper()
		ps := e.peers
		ps.mu.Lock()
		asked := ps.helloAsked[id]
		ps.mu.Unlock()
		a.sighted(e, s, gone)
		waitFor(t, "the check", func() bool {
			ps.mu.Lock()
			started := ps.helloAsked[id] > asked
			ps.mu.Unlock()
			return started && sightingChecked(a, id)()
		})
		return pairedState(a)
	}
	if st := see(peer.Sighting{HostID: id}, true); st != PeerConnected {
		t.Fatalf("a forged goodbye: the state is %s", st)
	}

	// リバース接続があると直の失敗は様子に出ないので、切ってから見る。切れた後始末（reverseDown）は Connected だけを書き換えるので、ほかの値から始める
	a.closeReverse(e)
	b.closeReverse(b.entrance.Load())
	const before PeerState = "before"
	e.peers.mu.Lock()
	e.peers.live[id].State = before
	e.peers.mu.Unlock()
	other := httptest.NewTLSServer(http.NotFoundHandler())
	defer other.Close()
	if st := see(sightingAt(t, id, other.Listener.Addr().String()), false); st != before {
		t.Fatalf("another key: the state is %s", st)
	}
	reopenWithProtocol(t, b, peer.Protocol+1)
	if st := see(sightingAt(t, id, addrOf(b.HostStatus())), false); st != PeerUpdateThis {
		t.Fatalf("a newer protocol: the state is %s", st)
	}
	setHostSettings(t, b, `{"@matomezu/network:connect-hosts":false}`)
	waitHost(t, b, func(s HostStatus) bool { return !s.Open })
	if st := see(peer.Sighting{HostID: id}, true); st != PeerUnreachable {
		t.Fatalf("really gone: the state is %s", st)
	}
}

// 知らせが続けて届いても、同じホストの確かめは 1 つずつで、間の知らせは最後の 1 つだけを使う（そこで直に答えたら、その所を覚える）
func TestSightingsOfOneHostAreCheckedOneByOne(t *testing.T) {
	t.Parallel()
	a, _, _, bs := pair(t)
	waitFor(t, "connected", func() bool { return pairedState(a) == PeerConnected })
	e, id := a.entrance.Load(), a.pairedHostRecords()[0].HostID
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	var conns atomic.Int32
	release := make(chan struct{})
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			conns.Add(1)
			go func() { <-release; _ = c.Close() }()
		}
	}()
	s := sightingAt(t, id, ln.Addr().String())
	a.sighted(e, s, false)
	waitFor(t, "the first check", func() bool { return conns.Load() == 1 })
	for range 50 {
		a.sighted(e, s, false)
	}
	e.peers.mu.Lock()
	e.peers.live[id].Addr = ""
	e.peers.mu.Unlock()
	a.sighted(e, sightingAt(t, id, addrOf(bs)), false)
	time.Sleep(100 * time.Millisecond)
	if n := conns.Load(); n != 1 {
		t.Fatalf("%d checks at once", n)
	}
	close(release)
	waitFor(t, "checked where it was sighted last", func() bool {
		p := a.HostPeers().Paired
		return len(p) == 1 && p[0].State == PeerConnected && p[0].Addr == addrOf(bs) && sightingChecked(a, id)()
	})
	if n := conns.Load(); n != 1 {
		t.Fatalf("%d checks at the forged place", n)
	}
}

// ペアリングしていないホストの知らせが続けて届いても、窓への知らせはまとまり、読むのが遅い窓も切れない
func TestManySightingsDoNotCutOffAWindow(t *testing.T) {
	t.Parallel()
	h, _ := openHost(t, "a")
	c := h.Join("")
	defer h.Leave(c.conn)
	e := h.entrance.Load()
	for i := range 4 * clientBuffer {
		h.sighted(e, peer.Sighting{HostID: strconv.Itoa(i), Protocol: peer.Protocol, Addr: "192.0.2.1", Port: 1}, false)
	}
	// 最初の 1 回と、間にまとめた分（窓が開いたときなどの、知らせによらない物も少し混ざる）
	told := 0
	waitFor(t, "the first and the last telling", func() bool {
		for len(c.ch) > 0 {
			if ev := <-c.ch; ev.name == "host-peers" {
				told++
			}
		}
		e.peers.mu.Lock()
		defer e.peers.mu.Unlock()
		return told >= 2 && e.peers.fetching["found"] == fetchIdle
	})
	h.mu.Lock()
	_, joined := h.clients[c.id]
	h.mu.Unlock()
	if !joined {
		t.Fatal("the window is cut off")
	}
	if told > 20 {
		t.Fatalf("told %d times", told)
	}
}

// 相手のホストが名乗る長い名前や改行は、つながっている間のホストエイリアスでも、40 字までの 1 行になる
func TestAHostNameIsHeardAsOneShortLine(t *testing.T) {
	t.Parallel()
	_, _, a, b := pairedWorlds(t)
	e := b.entrance.Load()
	e.mu.Lock()
	e.status.Name = "bad\n\x1b[2J" + strings.Repeat("x", 100)
	e.mu.Unlock()
	want := "bad [2J" + strings.Repeat("x", 33)
	waitFor(t, "the name in one short line", func() bool {
		a.CheckPeers()
		p := a.HostPeers().Paired[0]
		return p.Name == want && strings.HasPrefix(p.Label, "ub@"+want+" ")
	})
}

// clipName は、改行・制御文字・続く空白を 1 つの空白にし、40 字までに切る
func TestClipName(t *testing.T) {
	t.Parallel()
	for in, want := range map[string]string{
		"desk":                  "desk",
		" a\r\n\tb\u2028c ":     "a b c",
		"a\x00b\x7fc":           "a b c",
		"\n":                    "",
		strings.Repeat("あ", 41): strings.Repeat("あ", 40),
	} {
		if got := clipName(in); got != want {
			t.Errorf("clipName(%q) = %q", in, got)
		}
	}
}
