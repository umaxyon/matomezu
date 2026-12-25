package server

import (
	"net"
	"net/http"
	"net/http/httptest"
	"strconv"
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

func sightChecksDone(h *Hub) func() bool {
	return func() bool {
		ps := h.entrance.Load().peers
		ps.mu.Lock()
		defer ps.mu.Unlock()
		return len(ps.sightChecks) == 0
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

// ペアリングしたホストの id を名乗る偽の知らせ（いなくなる・違う所にいる）が届いても、つながっている様子は変わらない。本当に閉じれば変わる
func TestForgedSightingsDoNotChangeAConnectedHost(t *testing.T) {
	a, b, _, _ := pair(t)
	waitFor(t, "connected", func() bool { return pairedState(a) == PeerConnected })
	e, id := a.entrance.Load(), a.pairedHostRecords()[0].HostID
	other := httptest.NewTLSServer(http.NotFoundHandler())
	defer other.Close()
	// リバース接続が無くても変わらないことを見る
	a.closeReverse(e)
	b.closeReverse(b.entrance.Load())
	ps := e.peers
	set := func() {
		ps.mu.Lock()
		ps.live[id].State = PeerConnected
		ps.mu.Unlock()
	}
	set()
	for _, s := range []struct {
		name string
		s    peer.Sighting
		gone bool
	}{
		{"gone", peer.Sighting{HostID: id}, true},
		{"another key", sightingAt(t, id, other.Listener.Addr().String()), false},
	} {
		a.sighted(e, s.s, s.gone)
		waitFor(t, "checked", sightChecksDone(a))
		if st := pairedState(a); st != PeerConnected {
			t.Fatalf("%s: the state is %s", s.name, st)
		}
	}
	setHostSettings(t, b, `{"@matomezu/network:connect-hosts":false}`)
	waitHost(t, b, func(s HostStatus) bool { return !s.Open })
	set()
	a.sighted(e, peer.Sighting{HostID: id}, true)
	waitFor(t, "B is gone", func() bool { return pairedState(a) == PeerUnreachable })
}

// 知らせが続けて届いても、同じホストの確かめは 1 つずつで、間の知らせは最後の 1 つにまとまる
func TestSightingsOfOneHostAreCheckedOneByOne(t *testing.T) {
	a, _, _, _ := pair(t)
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
	time.Sleep(100 * time.Millisecond)
	if n := conns.Load(); n != 1 {
		t.Fatalf("%d checks at once", n)
	}
	close(release)
	waitFor(t, "checked", sightChecksDone(a))
	if n := conns.Load(); n != 2 {
		t.Fatalf("%d checks", n)
	}
}
