package server

// ホストどうしの入口の口（hosts.go が TLS で受けて渡す）。どの口も peer の包みで包む: ペアリングしたホストの頼みだけを通す peer.Pinned と、
// 鍵を知らない相手の頼みも通す peer.Unpinned（ペアリングの頼みの口 1 つだけが使う。テストが見張る）。どちらの包みも、まず常駐間通信プロトコルの版 proto を確かめる

import (
	"net/http"

	"github.com/umaxyon/matomezu/internal/peer"
)

func (h *Hub) hostsHandler(proto int) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("POST /peer/v1/pairing", peer.Unpinned(proto, h.pairing)) // peer.PairingPath
	mux.Handle("GET /peer/v1/hello", peer.Pinned(proto, h.pairedHostOrWait, h.peerHello))
	mux.Handle("POST /peer/v1/hello", peer.Pinned(proto, h.pairedHostOrWait, h.peerHelloChanged))
	mux.Handle("GET /peer/v1/avatar", peer.Pinned(proto, h.pairedHostOrWait, h.peerAvatar))
	mux.Handle("GET /peer/v1/assets/{id}", peer.Pinned(proto, h.pairedHostOrWait, h.peerAsset))
	mux.Handle("POST /peer/v1/reverse", peer.Pinned(proto, h.pairedHostOrWait, h.peerReverse)) // peer.ReversePath
	mux.Handle("POST /peer/v1/unpair", peer.Pinned(proto, h.pairedHostOrWait, h.peerUnpair))
	mux.Handle("POST /peer/v1/message", peer.Pinned(proto, h.pairedHostOrWait, h.peerMessage))
	mux.Handle("POST /peer/v1/workrooms", peer.Pinned(proto, h.pairedHostOrWait, h.peerRoomsPost))
	mux.Handle("GET /peer/v1/workrooms", peer.Pinned(proto, h.pairedHostOrWait, h.peerRoomsGet))
	mux.Handle("POST /peer/v1/plugins", peer.Pinned(proto, h.pairedHostOrWait, h.peerPluginsPost))
	mux.Handle("GET /peer/v1/plugins", peer.Pinned(proto, h.pairedHostOrWait, h.peerPluginsGet))
	return mux
}
