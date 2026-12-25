package server

// ペアリングしたホストとつながっているかの確かめ（Pinned の hello の口）と、相手がペアリングを解いた知らせ（Pinned の unpair の口）、mDNS の見つけ。
// 確かめるきっかけは、リバース接続が張れたとき（peer_reverse.go）・mDNS でそのホストが見えたとき・窓が確かめを頼んだとき（コントロールセンターの「ほかのホスト」を出したとき）・
// 窓が無いので封筒を断ったあとに窓が開いたとき（window.go の Join）。
// 間を置くのは切れたリバース接続を張り直すことだけで、hello を間を置いて頼むことはしない

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"

	"github.com/umaxyon/matomezu/internal/peer"
)

// peerHello は、hello の口の答え: ホスト名・利用者名・アバター（アセットの id。無ければ空。古い版の相手は答えない）・待ち受けアドレスのポート・
// 画面のポートと動いている OS（同じ機の常駐を見分けるため。古い版の相手は答えない）・機の印（同機ホストを見分けるため。分からなければ・古い版の相手は答えない）
// （常駐間通信プロトコルの版は、包みが見出しで確かめる）
type peerHello struct {
	Name       string `json:"name"`
	UserName   string `json:"userName"`
	Avatar     string `json:"avatar,omitempty"`
	Port       int    `json:"port"`
	ScreenPort int    `json:"screenPort,omitempty"`
	OS         HostOS `json:"os,omitempty"`
	Machine    string `json:"machine,omitempty"`
}

// 頼んだ側は、自分の待っているポートを port に載せる。こちらは、頼みの来た番地とそのポートを、相手へつなぐ所として覚える
// （受け入れた側は相手の待ち受けアドレスを利用者から聞かないので、相手の確かめで知る。相手の IP が変わっても追える）
func (h *Hub) peerHello(w http.ResponseWriter, r *http.Request) {
	s := h.HostStatus()
	if e := h.entrance.Load(); e != nil {
		if from, ok := peer.RequestHost(r); ok {
			addr := ""
			if port, err := strconv.Atoi(r.URL.Query().Get("port")); err == nil && port > 0 && port <= 65535 {
				if ip, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
					addr = net.JoinHostPort(ip, strconv.Itoa(port))
				}
			}
			h.sawPeer(e.peers, from, addr, "", "")
		}
	}
	hs := h.hostSettings()
	machine := ""
	if e := h.entrance.Load(); e != nil {
		machine = e.config.Machine
	}
	writeJSON(w, peerHello{Name: s.Name, UserName: hs.UserName, Avatar: hs.Avatar, Port: s.Port, ScreenPort: h.screenPort(), OS: hostOSOf(s.WSL), Machine: machine})
}

// peerUnpair は、相手がペアリングを解いた知らせ: こちらの側も消す（相手には知らせ返さない）
func (h *Hub) peerUnpair(w http.ResponseWriter, r *http.Request) {
	from, _ := peer.RequestHost(r)
	if e := h.entrance.Load(); e != nil {
		h.dropPairedHost(e.peers, from, "because it unpaired")
	}
	w.WriteHeader(http.StatusNoContent)
}

// CheckPeers は、ペアリングしたホストみなとつながっているかを確かめ始める（待たない）。
// Windows のファイアウォールの規則と Mac のファイアウォールも読み直す（利用者が OS の設定画面で変えたかもしれないので、画面がネットワークを開いたとき）
func (h *Hub) CheckPeers() {
	h.rereadFirewall()
	h.checkPeersAgain()
}

// checkPeersAgain は、ペアリングしたホストみなとつながっているかを確かめ始める（ファイアウォールの規則は読み直さない。待たない）
func (h *Hub) checkPeersAgain() {
	e := h.entrance.Load()
	if e == nil || !h.HostStatus().Open {
		return
	}
	for _, r := range h.pairedHostRecords() {
		go h.checkPeer(e, r, "")
	}
}

// Discover は、mDNS で今すぐ問う（「ホストをつなぐ」のダイアログを開いたとき）
func (h *Hub) Discover() {
	e := h.entrance.Load()
	if e == nil {
		return
	}
	e.peers.mu.Lock()
	b := e.peers.beacon
	e.peers.mu.Unlock()
	if b != nil {
		b.Query()
	}
}

// checkPeer は、ペアリングしたホスト r の hello の口に、固定した鍵で頼み、様子を直して窓に知らせる。addr が空なら peerTarget で決めた先へ、
// 空でなければ（mDNS で見えた所）その所へ直に頼む。直に答えたときだけ、待ち受けアドレスを書き直す。相手が「ペアリングしていない」と答えたら、こちらも消す。
// 常駐間通信プロトコルの版が合わなければ、どちらを更新すれば合うかを様子に書く。
// mDNS で見えた所へ届かない・鍵が合わないのは、偽の知らせかもしれないので、様子に書かない。
// 同じ相手への確かめが重なったら、後に頼んだ物より先に答えが届いた物も、後に頼んだ物の答えを映したあとに届いた物も映さない
// （名前やアバターを変えた知らせで頼み直した答えを、その前に頼んだ答えで書き戻さない）
func (h *Hub) checkPeer(e *hostEntrance, r pairedHostRecord, addr string) {
	ps := e.peers
	ps.mu.Lock()
	ps.helloAsked[r.HostID]++
	seq := ps.helloAsked[r.HostID]
	ps.mu.Unlock()
	var c *http.Client
	base := "https://" + addr
	sighted := addr != ""
	direct := sighted
	if direct {
		c = peerClient(e, r.HostID)
	} else {
		var ok bool
		if c, base, ok = h.peerTarget(e, r.HostID); !ok {
			return
		}
		direct = base != reverseBase
		addr = strings.TrimPrefix(base, "https://")
	}
	resp, err := c.Get(base + peer.HelloPath + "?port=" + strconv.Itoa(h.HostStatus().Port))
	var hello peerHello
	if err == nil {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		resp.Body.Close()
		if resp.StatusCode != http.StatusOK || json.Unmarshal(body, &hello) != nil {
			err = fmt.Errorf("hello answered %d", resp.StatusCode)
		}
	}
	if errors.Is(err, peer.ErrNotPaired) {
		h.dropPairedHost(e.peers, r.HostID, "because it answered that it is not paired")
		return
	}
	if err != nil && sighted && !errors.As(err, new(peer.ProtocolMismatchError)) {
		return // 版の違いは、固定した鍵の相手が答えた物
	}
	ps.mu.Lock()
	if _, still := ps.known[r.HostID]; !still || seq < ps.helloShown[r.HostID] {
		ps.mu.Unlock()
		return
	}
	ps.helloShown[r.HostID] = seq
	l := ps.live[r.HostID]
	if l == nil {
		l = newPeerLive(r.HostID)
		ps.live[r.HostID] = l
	}
	switch {
	case err == nil:
		l.State, l.Name, l.UserName = PeerConnected, hello.Name, hello.UserName
		l.ScreenPort, l.OS = hello.ScreenPort, knownHostOS(hello.OS)
		l.sameMachine = hello.Machine != "" && hello.Machine == e.config.Machine
		if host, _, splitErr := net.SplitHostPort(addr); direct && splitErr == nil && hello.Port > 0 {
			l.Addr = net.JoinHostPort(host, strconv.Itoa(hello.Port))
		}
	case ps.linkedLocked(r.HostID) && direct:
		// 直に届かなくても、相手が張った接続でつながっている
	default:
		l.State = stateOfError(err)
		delete(ps.copies, r.HostID)
	}
	ps.mu.Unlock()
	h.tellPeers()
	if err == nil {
		heard := &peerHeard{hello.Name, hello.UserName, h.keepPeerAvatar(c, base, r.Avatar, hello.Avatar)}
		ps.noteMu.Lock()
		ps.mu.Lock()
		latest := seq == ps.helloShown[r.HostID]
		ps.mu.Unlock()
		if latest {
			h.noteConnected(r.HostID, heard)
		}
		ps.noteMu.Unlock()
		go h.refetchPlugins(e, r.HostID)
		h.refetchRooms(e, r.HostID)
	}
}

// stateOfError は、ペアリングしたホストへの頼みの失敗 err をつながりの様子にする
func stateOfError(err error) PeerState {
	var pm peer.ProtocolMismatchError
	switch {
	case errors.Is(err, peer.ErrKeyMismatch):
		return PeerKeyMismatch
	case errors.As(err, &pm):
		return protocolState(pm)
	}
	return PeerUnreachable
}

// sighted は、mDNS でほかのホストの知らせが届いたとき: ペアリングしたホストなら、知らせた所で確かめ直す（IP が変わっても、鍵で確かめて書き直す）。
// 「いなくなる」は誰でも偽れるので、知っている所で確かめ直し、その答えで様子を変える
func (h *Hub) sighted(e *hostEntrance, s peer.Sighting, gone bool) {
	ps := e.peers
	ps.mu.Lock()
	_, paired := ps.known[s.HostID]
	ps.mu.Unlock()
	if !paired {
		h.tellPeers()
		return
	}
	addr := ""
	if !gone {
		addr = net.JoinHostPort(s.Addr, strconv.Itoa(s.Port))
	}
	h.checkSighted(e, s.HostID, addr)
}

// checkSighted は、知らせの届いたペアリングしたホストを確かめ始める（addr は checkPeer と同じ。待たない）。
// 同じホストの確かめは 1 つずつにし、その間に届いた知らせは最後の 1 つだけを続けて確かめる（知らせが続いても、確かめが積み上がらない）
func (h *Hub) checkSighted(e *hostEntrance, hostID, addr string) {
	ps := e.peers
	ps.mu.Lock()
	defer ps.mu.Unlock()
	if _, busy := ps.sightChecks[hostID]; busy {
		ps.sightChecks[hostID] = &addr
		return
	}
	ps.sightChecks[hostID] = nil
	go func() {
		for next := &addr; next != nil; {
			ps.mu.Lock()
			r, known := ps.known[hostID]
			ps.mu.Unlock()
			if known {
				h.checkPeer(e, r, *next)
			}
			ps.mu.Lock()
			next = ps.sightChecks[hostID]
			if next == nil {
				delete(ps.sightChecks, hostID)
			} else {
				ps.sightChecks[hostID] = nil
			}
			ps.mu.Unlock()
		}
	}()
}

// hostBeacon は、mDNS で自分を知らせ、ほかのホストを見つける物（peer.Beacon か、WSLプロキシごしの peer.WSLProxyLink）
type hostBeacon interface {
	Update(peer.Advert)
	Query()
	Found() []peer.Sighting
	Close()
}

// startBeacon は、入口を開いたときに mDNS で知らせ始める（Discover のときだけ。e.mu を持って呼ぶ）。NAT の WSL では WSLプロキシが名乗る（listenWSLProxy）
func (h *Hub) startBeacon(e *hostEntrance) {
	if e.config.WSLProxy != nil || !e.config.Discover {
		return
	}
	b, err := peer.StartBeacon(h.advert(e), func(s peer.Sighting, gone bool) { h.sighted(e, s, gone) })
	if err != nil {
		fmt.Fprintln(os.Stderr, "hosts: mDNS could not start:", err)
		return
	}
	e.peers.mu.Lock()
	e.peers.beacon = b
	e.peers.mu.Unlock()
}

// advert は、mDNS で名乗る中身（e.mu を持って呼ぶ）
func (h *Hub) advert(e *hostEntrance) peer.Advert {
	return peer.Advert{HostID: e.config.Identity.HostID, Protocol: int(e.proto.Load()), Port: e.status.Port, Name: e.status.Name, UserName: h.userName()}
}

// stopBeacon は、「いなくなる」を知らせて止める（入口を閉じたとき。NAT の WSL では WSLプロキシを終わらせる。e.mu を持って呼ぶ）
func (h *Hub) stopBeacon(e *hostEntrance) {
	e.peers.mu.Lock()
	b := e.peers.beacon
	e.peers.beacon = nil
	e.peers.mu.Unlock()
	e.status.WSLProxy, e.status.WSLProxyAddrs, e.wslRecheck = "", nil, false
	if b != nil {
		go b.Close()
	}
}

// updateBeacon は、名前が変わったら知らせ直す（e.mu を持って呼ぶ）
func (h *Hub) updateBeacon(e *hostEntrance) {
	e.peers.mu.Lock()
	b := e.peers.beacon
	e.peers.mu.Unlock()
	if b != nil {
		b.Update(h.advert(e))
	}
}
