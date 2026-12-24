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
	for _, rec := range h.pairedHostRecords() {
		if rec.HostID == from {
			go h.checkPeer(e, rec, "")
		}
	}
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

// keepPeerAvatar は、相手が hello で答えたアバター told（アセットの id か空）を、レコードに書く値にする。
// 前の値 was と同じか空ならそのまま。違えば c で base の avatar の口から取り、置き場に入れて id が合えば told、取れなければ was（次の確かめでまた取る）
func (h *Hub) keepPeerAvatar(c *http.Client, base, was, told string) string {
	if told == was || told == "" {
		return told
	}
	if !assetIDPattern.MatchString(told) {
		return was
	}
	if a, err := h.Asset(told); err == nil && a != nil {
		return told
	}
	if err := h.fetchPeerAsset(c, base+peer.AvatarPath, told); err != nil {
		fmt.Fprintln(os.Stderr, "hosts: could not take the avatar of a paired host:", err)
		return was
	}
	return told
}

// fetchPeerAsset は、c で url（ペアリングしたホストのアセットを配る口）から画像を取り、置き場に入れる。置いた物の id が want でなければ断る（置いた物は、指す物が無いので次の起動で消える）
func (h *Hub) fetchPeerAsset(c *http.Client, url, want string) error {
	_, err := h.fetchPeerAssetWithin(c, url, want, maxAsset)
	return err
}

// fetchPeerAssetWithin は、fetchPeerAsset と同じに、most バイトまでの画像を取って置き場に入れ、その大きさを返す
func (h *Hub) fetchPeerAssetWithin(c *http.Client, url, want string, most int) (int, error) {
	b, err := fetchPeerBytes(c, url, most)
	if err != nil {
		return 0, err
	}
	info, err := h.ImportAsset(b)
	if err != nil {
		return 0, err
	}
	if info.Asset != want {
		return 0, errors.New("the image is not the one it told")
	}
	return len(b), nil
}
