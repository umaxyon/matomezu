package server

// ペアリングしたホストとアバターをやり取りする口。こちらのアバター（利用者の設定の role avatar の項目が指すアセット）の id は hello の答えに載せ、
// 中身は GET /peer/v1/avatar で、ペアリングしたホストにだけ配る（今のアバターだけ。id でほかのアセットを頼ませない）。
// 相手の hello の avatar がペアリングしたホストのレコードの物と違えば、取りに行って置き場に入れ、id が合えばレコードに書く（noteConnected）。
// 名前かアバターを変えたら、つながっている相手に本文なしで知らせ（POST /peer/v1/hello）、受けた側が hello を頼み直す。
// 古い版の相手は avatar を答えず、知らせも avatar の口も知らないと答える: アバターが無いと読む（常駐間通信プロトコルの版は上げない）

import (
	"errors"
	"fmt"
	"net/http"
	"os"

	"github.com/umaxyon/matomezu/internal/peer"
	"github.com/umaxyon/matomezu/internal/storage"
)

// peerAvatar は、こちらの今のアバターの中身を配る口（無ければ 404）
func (h *Hub) peerAvatar(w http.ResponseWriter, _ *http.Request) {
	a, err := h.Asset(h.hostSettings().Avatar)
	if err != nil || a == nil {
		http.NotFound(w, nil)
		return
	}
	w.Header().Set("Content-Type", a.Mime)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write(a.Bytes)
}

// peerHelloChanged は、相手の名前かアバターが変わった知らせ: その相手の hello を頼み直す（待たない）
func (h *Hub) peerHelloChanged(w http.ResponseWriter, r *http.Request) {
	from, _ := peer.RequestHost(r)
	w.WriteHeader(http.StatusNoContent)
	e := h.entrance.Load()
	if e == nil {
		return
	}
	go h.checkPeerOnce(e, "hello", from)
}

// checkPeerOnce は、ペアリングしたホスト from を確かめる。きっかけ why が続いても、確かめは 1 つずつにまとまる（fetchOnce）。
// レコードは、前の確かめが書いた物を見るよう、そのたびに読み直す
func (h *Hub) checkPeerOnce(e *hostEntrance, why, from string) {
	e.peers.fetchOnce(why+" "+from, func() {
		for _, rec := range h.pairedHostRecords() {
			if rec.HostID == from {
				h.checkPeer(e, rec, "")
			}
		}
	})
}

// tellHelloChanged は、入口 e でつながっているペアリングしたホストみなに、こちらの名前かアバターが変わったと知らせる（待たない。h.mu を持っていてもよい）
func (h *Hub) tellHelloChanged(e *hostEntrance) {
	go func() {
		ps := e.peers
		ps.mu.Lock()
		targets := ps.connectedLocked(nil)
		ps.mu.Unlock()
		h.postToPeers(e, targets, peer.HelloPath, nil)
	}()
}

// keepPeerAvatar は、相手が hello で答えたアバター told（アセットの id か空）を、レコードに書く値と、置き場にまだ無いので取った画像（無ければ nil。
// レコードに書くときに置き場に入れる）にする。前の値 was と同じか空ならそのまま。違えば c で base の avatar の口から取り、id が合えば told、取れなければ was（次の確かめでまた取る）。
// 替える前の画像は次の起動まで置き場に残るので、ホスト host から起動のあとに置いた分が peerAvatarBytesMax を超えうるなら取らない
func (h *Hub) keepPeerAvatar(c *http.Client, host, base, was, told string) (string, *storage.Asset) {
	if told == was || told == "" {
		return told, nil
	}
	if !assetIDPattern.MatchString(told) {
		return was, nil
	}
	if a, err := h.Asset(told); err == nil && a != nil {
		return told, nil
	}
	if !h.peerAvatarFits(host) {
		return was, nil
	}
	a, _, err := fetchPeerAsset(c, base+peer.AvatarPath, told, maxAsset)
	if err != nil {
		fmt.Fprintln(os.Stderr, "hosts: could not take the avatar of a paired host:", err)
		return was, nil
	}
	return told, &a
}

// peerAvatarBytesMax は、ペアリングしたホスト 1 つから、起動のあとに置いてよいアバターの画像の合計の大きさ
const peerAvatarBytesMax = 50 << 20

// fitsPeerAvatar は、アバターの画像を合計 size バイト置いたホストから、一番大きい画像（maxAsset）をもう 1 つ置いても peerAvatarBytesMax に収まるか
func fitsPeerAvatar(size int) bool { return size+maxAsset <= peerAvatarBytesMax }

// peerAvatarFits は、ホスト host から、アバターの画像をもう 1 つ置いてよいか
func (h *Hub) peerAvatarFits(host string) bool {
	h.connectedMu.Lock()
	defer h.connectedMu.Unlock()
	return fitsPeerAvatar(h.peerAvatarBytes[host])
}

// countPeerAvatarLocked は、ホスト host から取ったアバターの画像 size バイトを置いたと数える。もう置けなくなったら、そのときだけログに書く（h.connectedMu を持って呼ぶ）
func (h *Hub) countPeerAvatarLocked(host string, size int) {
	if h.peerAvatarBytes == nil {
		h.peerAvatarBytes = map[string]int{}
	}
	was := h.peerAvatarBytes[host]
	h.peerAvatarBytes[host] = was + size
	if fitsPeerAvatar(was) && !fitsPeerAvatar(was+size) {
		fmt.Fprintf(os.Stderr, "hosts: the paired host %s changed its avatar too many times, so no more avatars are taken from it until matomezu restarts\n", host)
	}
}

// fetchPeerAsset は、c で url（ペアリングしたホストのアセットを配る口）から most バイトまでの画像を取り、その画像と届いた大きさを返す（置き場には入れない）。画像の id が want でなければ断る
func fetchPeerAsset(c *http.Client, url, want string, most int) (storage.Asset, int, error) {
	b, err := fetchPeerBytes(c, url, most)
	if err != nil {
		return storage.Asset{}, 0, err
	}
	a, err := readAsset(b)
	if err != nil {
		return storage.Asset{}, 0, err
	}
	if a.ID != want {
		return storage.Asset{}, 0, errors.New("the image is not the one it told")
	}
	return a, len(b), nil
}
