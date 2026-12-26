package server

import (
	"fmt"
	"testing"

	"github.com/umaxyon/matomezu/internal/peer"
)

// manyRooms は、名前の違う n 行の差分
func manyRooms(n int) []roomChange {
	out := make([]roomChange, n)
	for i := range out {
		out[i] = roomChange{Name: fmt.Sprintf("x%d", i), Activity: "idle"}
	}
	return out
}

// 全部で返った一覧の行の作業の様子は、窓が読める値だけになる（空や知らない値は unknown）
func TestAFullListKeepsOnlyKnownActivities(t *testing.T) {
	t.Parallel()
	ps := &peerState{copies: map[string]*peerCopy{}}
	ps.applyAnswerLocked("b", roomsAnswer{Epoch: "e", Version: 1, Full: true, Rows: []RoomRow{{Name: "empty"}, {Name: "idle", Activity: "idle"}, {Name: "odd", Activity: "dozing"}}}, 0)
	got := ps.roomsOfLocked("b")
	if len(got) != 3 || got[0].Activity != "unknown" || got[1].Activity != "idle" || got[2].Activity != "unknown" {
		t.Fatalf("rows = %+v", got)
	}
}

// 写しの行は上限まで: 差分を当てたあとで数え、超えたら一覧の写しだけを捨てる。全部で返った一覧が超えていても、古い写しを残さない
func TestACopyPastTheRowLimitIsDropped(t *testing.T) {
	t.Parallel()
	plugins := &pluginCopy{}
	full := func() *peerState {
		rows := map[string]roomEntry{}
		ps := &peerState{copies: map[string]*peerCopy{"b": {rooms: &roomCopy{epoch: "e", version: 1, rows: rows}, plugins: plugins}}}
		ps.applyChangesLocked(rows, manyRooms(roomRowsMax))
		return ps
	}
	ps := full()
	if !ps.applyToCopyLocked("b", []roomChange{{Name: "y", Activity: "idle"}, {Name: "x0", Removed: true}}, 2) || len(ps.roomsOfLocked("b")) != roomRowsMax || ps.roomCopyLocked("b").version != 2 {
		t.Fatal("a copy at the limit is not kept")
	}
	if ps.applyToCopyLocked("b", []roomChange{{Name: "z", Activity: "idle"}}, 3) || ps.roomCopyLocked("b") != nil {
		t.Fatal("a copy past the limit is kept")
	}
	if ps.copies["b"].plugins != plugins {
		t.Fatal("the copy of the plugins is dropped too")
	}
	ps = full()
	ps.applyAnswerLocked("b", roomsAnswer{Epoch: "e", Version: 2, Changes: []roomChange{{Name: "z", Activity: "idle"}}}, 1)
	if ps.roomCopyLocked("b") != nil {
		t.Fatal("a copy past the limit is kept after a fetched diff")
	}
	ps = full()
	ps.applyAnswerLocked("b", roomsAnswer{Epoch: "f", Version: 1, Full: true, Rows: make([]RoomRow, roomRowsMax+1)}, 1)
	if ps.roomCopyLocked("b") != nil {
		t.Fatal("the old copy is kept after a full list past the limit")
	}
}

// 相手の差分で写しが上限を超えたら、相手の今の一覧を取り直す
func TestADiffPastTheRowLimitIsRefetched(t *testing.T) {
	t.Parallel()
	_, bs, a, b := pairedWorlds(t)
	joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	waitFor(t, "A sees s2", func() bool { _, ok := roomsSeen(a)["s2"]; return ok })
	ps := a.entrance.Load().peers
	ps.mu.Lock()
	var d roomDiff
	var was *roomCopy
	for _, c := range ps.copies {
		was = c.rooms
		d = roomDiff{Epoch: was.epoch, From: was.version, To: was.version + 1, Changes: manyRooms(roomRowsMax)} // s2 と合わせて上限を 1 つ超える
	}
	ps.mu.Unlock()
	eb := b.entrance.Load()
	eb.peers.mu.Lock()
	to := eb.peers.connectedLocked(nil)
	eb.peers.mu.Unlock()
	b.postToPeers(eb, to, peer.WorkroomsPath, mustJSON(d))
	waitFor(t, "A refetched", func() bool {
		ps.mu.Lock()
		fresh := false
		for _, c := range ps.copies {
			fresh = c.rooms != nil && c.rooms != was
		}
		ps.mu.Unlock()
		seen := roomsSeen(a)
		_, ok := seen["s2"]
		return fresh && ok && len(seen) == 1
	})
}
