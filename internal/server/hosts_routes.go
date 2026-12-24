package server

// ホストどうしの入口の口（hosts.go が TLS で受けて渡す）。どの口も peer の包みで包む: ペアリングしたホストの頼みだけを通す peer.Pinned と、
// 鍵を知らない相手の頼みも通す peer.Unpinned（ペアリングの頼みの口 1 つだけが使う。テストが見張る）。どちらの包みも、まず常駐間通信プロトコルの版 proto を確かめる

import (
	"net/http"

	"github.com/umaxyon/matomezu/internal/peer"
)

func (h *Hub) hostsHandler(proto int) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("POST "+peer.PairingPath, peer.Unpinned(proto, h.pairing))
	mux.Handle("GET "+peer.HelloPath, peer.Pinned(proto, h.pairedHostOrWait, h.peerHello))
	mux.Handle("POST "+peer.HelloPath, peer.Pinned(proto, h.pairedHostOrWait, h.peerHelloChanged))
	mux.Handle("GET "+peer.AvatarPath, peer.Pinned(proto, h.pairedHostOrWait, h.peerAvatar))
	mux.Handle("GET "+peer.AssetPath, peer.Pinned(proto, h.pairedHostOrWait, h.peerAsset))
	mux.Handle("GET "+peer.CarryFilePath, peer.Pinned(proto, h.pairedHostOrWait, h.peerCarryFile))
	mux.Handle("POST "+peer.ReversePath, peer.Pinned(proto, h.pairedHostOrWait, h.peerReverse))
	mux.Handle("POST "+peer.UnpairPath, peer.Pinned(proto, h.pairedHostOrWait, h.peerUnpair))
	mux.Handle("POST "+peer.MessagePath, peer.Pinned(proto, h.pairedHostOrWait, h.peerMessage))
	mux.Handle("POST "+peer.DroppedPath, peer.Pinned(proto, h.pairedHostOrWait, h.peerDropped))
	mux.Handle("POST "+peer.WorkroomsPath, peer.Pinned(proto, h.pairedHostOrWait, h.peerRoomsPost))
	mux.Handle("GET "+peer.WorkroomsPath, peer.Pinned(proto, h.pairedHostOrWait, h.peerRoomsGet))
	mux.Handle("POST "+peer.PluginsPath, peer.Pinned(proto, h.pairedHostOrWait, h.peerPluginsPost))
	mux.Handle("GET "+peer.PluginsPath, peer.Pinned(proto, h.pairedHostOrWait, h.peerPluginsGet))
	mux.Handle("POST "+peer.WorktreePath, peer.Pinned(proto, h.pairedHostOrWait, h.peerWorktreePost))
	return mux
}
