package server

import (
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/peer"
)

// 頼みの済んだ接続を両方の側が閉じても、ほかのホストはつながったままで、ワークルームの写しも届き続ける
func TestPeersStayConnectedAfterIdleConnectionsAreClosed(t *testing.T) {
	serial(t, "頼みの済んだ接続を閉じるまでの間（パッケージの変数）を替える")
	wasClient, wasEntrance := peer.ClientIdleClose, peer.EntranceIdleClose
	peer.ClientIdleClose, peer.EntranceIdleClose = 100*time.Millisecond, 200*time.Millisecond
	cleanup(t, func() { peer.ClientIdleClose, peer.EntranceIdleClose = wasClient, wasEntrance })
	as, _, a, b := natWorlds(t)
	time.Sleep(time.Second) // 両方の間を過ぎる
	pa, pb := a.HostPeers().Paired, b.HostPeers().Paired
	if len(pa) != 1 || pa[0].State != PeerConnected || len(pb) != 1 || pb[0].State != PeerConnected || !pb[0].ReverseOnly {
		t.Fatalf("A: %+v\nB: %+v", pa, pb)
	}
	joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	waitFor(t, "B has A's workroom made after the idle time", func() bool {
		pb := b.HostPeers().Paired
		return len(pb) == 1 && pb[0].State == PeerConnected && len(pb[0].Workrooms) == 1 && pb[0].Workrooms[0].Name == "s1"
	})
}
