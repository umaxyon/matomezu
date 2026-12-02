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
	"time"

	"github.com/umaxyon/matomezu/internal/firewall"
	"github.com/umaxyon/matomezu/internal/peer"
)

// peerHello は、hello の口の答え: ホスト名・利用者名・アバター（アセットの id。無ければ空。古い版の相手は答えない）・待ち受けアドレスのポート
// （常駐間通信プロトコルの版は、包みが見出しで確かめる）
type peerHello struct {
	Name     string `json:"name"`
	UserName string `json:"userName"`
	Avatar   string `json:"avatar,omitempty"`
	Port     int    `json:"port"`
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
	writeJSON(w, peerHello{Name: s.Name, UserName: hs.UserName, Avatar: hs.Avatar, Port: s.Port})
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
// Windows のファイアウォールの規則も読み直す（利用者が Windows の設定画面で変えたかもしれないので、画面がネットワークを開いたとき）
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
	direct := addr != ""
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

// sighted は、mDNS でほかのホストの知らせが届いたとき: ペアリングしたホストなら、知らせた所で確かめ直す（IP が変わっても、鍵で確かめて書き直す）
func (h *Hub) sighted(e *hostEntrance, s peer.Sighting, gone bool) {
	ps := e.peers
	ps.mu.Lock()
	r, paired := ps.known[s.HostID]
	if paired && gone {
		if l := ps.live[s.HostID]; l != nil {
			l.State = PeerUnreachable
		}
		delete(ps.copies, s.HostID)
	}
	ps.mu.Unlock()
	if paired && !gone {
		go h.checkPeer(e, r, net.JoinHostPort(s.Addr, strconv.Itoa(s.Port)))
		return
	}
	h.tellPeers()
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

// followWSLProxy は、NAT の WSL で、LAN で待つ物が要る（つなぐか、ほかのマシンのブラウザから使うが入の）あいだ WSLプロキシを立てておく（e.mu を持って呼ぶ。開け閉めのループだけが呼ぶ）。
// 立たない・止まって立て直しを使い切ったら、利用者の［立て直す］か、入れ直しを待つ
func (h *Hub) followWSLProxy(e *hostEntrance, lan bool) {
	if e.config.WSLProxy == nil {
		return
	}
	if !lan {
		h.stopBeacon(e)
		e.wslNoProxy, e.wslRestarts, e.wslRunning, e.wslServed, e.wslScreen = false, 0, time.Time{}, nil, nil
		return
	}
	if e.wslLink() == nil && (e.status.WSLProxy == "" || e.status.WSLProxy == peer.WSLProxyStarting) {
		h.startWSLProxy(e)
	}
}

// listenWSLProxy は、入口が開いている間だけ、WSLプロキシに Windows の LAN で待つよう頼む（e.mu を持って呼ぶ。開け閉めのループだけが呼ぶ）。
// 来た接続は、頼むたびに作る専用の受け口で入口の srv が答える
func (h *Hub) listenWSLProxy(e *hostEntrance) {
	link := e.wslLink()
	if link == nil || !link.State().Ready() {
		return
	}
	switch {
	case e.srv != nil && (!link.ListenAsked() || e.wslServed != e.srv):
		ln, err := link.Listen(e.status.Port, h.advert(e))
		if err != nil {
			fmt.Fprintln(os.Stderr, "hosts: could not ask the WSL proxy to listen:", err)
			return
		}
		srv := e.srv
		e.wslServed = srv
		go func() { _ = srv.ServeTLS(ln, "", "") }() // 受け口を閉じたら戻る（入口の止まりとは扱わない）
	case e.srv == nil && link.ListenAsked():
		link.Unlisten()
		e.wslServed = nil
	}
	e.status.WSLProxy, e.status.WSLProxyAddrs = link.State(), link.Addrs()
}

// wslLink は、今の WSLプロキシ（e.mu を持って呼ぶ。立てていなければ nil）
func (e *hostEntrance) wslLink() *peer.WSLProxyLink {
	e.peers.mu.Lock()
	defer e.peers.mu.Unlock()
	link, _ := e.peers.beacon.(*peer.WSLProxyLink)
	return link
}

// startWSLProxy は、WSLプロキシを立てる。様子は立ったあとで知らせる（e.mu を持って呼ぶ。待たない）
func (h *Hub) startWSLProxy(e *hostEntrance) {
	var link *peer.WSLProxyLink
	ready := make(chan struct{})
	link, err := peer.StartWSLProxy(peer.WSLProxyOptions{
		Launch: e.config.WSLProxy, Discover: e.config.Discover, Loopback: e.config.Loopback,
		OnChange: func(s peer.Sighting, gone bool) { h.sighted(e, s, gone) },
		OnState: func(st peer.WSLProxyState, addrs []string) {
			<-ready
			h.wslProxyState(e, link, st, addrs)
		},
		OnScreen: func() {
			<-ready
			h.wslScreenState(e, link)
		},
	})
	close(ready)
	if err != nil {
		fmt.Fprintln(os.Stderr, "hosts: the WSL proxy could not start:", err)
		e.status.WSLProxy, e.wslNoProxy = peer.WSLProxyUnavailable, true
		return
	}
	e.status.WSLProxy, e.status.WSLProxyAddrs = link.State(), nil
	e.peers.mu.Lock()
	e.peers.beacon = link
	e.peers.mu.Unlock()
}

// wslRules は、WSLプロキシに頼んで Windows のファイアウォールの規則を読み書きする物（NAT の WSL）。WSLプロキシが終わったら peer.ErrWSLProxyClosed
type wslRules struct{ link *peer.WSLProxyLink }

func (r wslRules) Read() (firewall.Reading, error) {
	raw, err := r.link.Firewall("read", nil, 0)
	if err != nil {
		return firewall.Reading{}, err
	}
	var rd firewall.Reading
	if err := json.Unmarshal(raw, &rd); err != nil {
		return firewall.Reading{}, fmt.Errorf("the firewall rules from the WSL proxy: %w", err)
	}
	return rd, nil
}

func (r wslRules) Allow(ports ...int) error {
	_, err := r.link.Firewall("allow", ports, 0)
	return err
}

func (r wslRules) Deny(ports ...int) error {
	_, err := r.link.Firewall("deny", ports, 0)
	return err
}

func (r wslRules) Move(from, to int) error {
	_, err := r.link.Firewall("move", []int{from}, to)
	return err
}

// wslRestartWaits は、待ち始めたあとで終わった WSLプロキシを立て直すまでの間（回ごと。使い切ったら立て直さず、利用者の［立て直す］を待つ）。
// 終わる訳が一度きりの事（Windows の側で終わらされた・Windows の matomezu を更新した）なら、間を置けば立つ
var wslRestartWaits = []time.Duration{2 * time.Second, 10 * time.Second, 30 * time.Second}

// wslSteady は、WSLプロキシがこれだけ続けて動いてから終わったら、立て直しの数を数え直す間（すぐ終わる物は使い切って止まり、まれに終わる物はいつまでも立て直す）
var wslSteady = time.Minute

// wslProxyState は、WSLプロキシの答えで様子が変わったとき: 今の WSLプロキシの今の様子なら書き、窓に知らせ、開け閉めし直す。
// 版を確かめ合ったら規則を読み直し、立たないと分かったら許可を見ずに開く。終わったら、WSLプロキシの見つけたホストも消えているので、
// ほかのホストの一覧も知らせる。版を確かめ合ったあとで終わったら、間を置いて立て直す（そのあいだは starting。規則の様子は持ち越す）
func (h *Hub) wslProxyState(e *hostEntrance, link *peer.WSLProxyLink, st peer.WSLProxyState, addrs []string) {
	e.mu.Lock()
	if e.wslLink() != link || link.State() != st {
		e.mu.Unlock()
		return
	}
	was := e.status
	switch st {
	case peer.WSLProxyNotListening:
		e.wslNoProxy, e.wslRunning, e.fwReread = false, time.Now(), true
	case peer.WSLProxyUnavailable, peer.WSLProxyUpdateWindows, peer.WSLProxyUpdateThis:
		e.wslNoProxy = true
	case peer.WSLProxyStopped:
		if !e.wslRunning.IsZero() && time.Since(e.wslRunning) >= wslSteady {
			e.wslRestarts = 0
		}
		if e.wslRestarts < len(wslRestartWaits) {
			wait := wslRestartWaits[e.wslRestarts]
			e.wslRestarts++
			st = peer.WSLProxyStarting
			time.AfterFunc(wait, func() { h.restartWSLProxy(e, link) })
		}
	}
	e.status.WSLProxy, e.status.WSLProxyAddrs = st, addrs
	now := e.status
	e.mu.Unlock()
	h.tellHostStatus(was, now)
	if st != peer.WSLProxyStarting && st != peer.WSLProxyRunning {
		h.tellPeers()
	}
	h.kickHostEntrance()
}

// restartWSLProxy は、終わった WSLプロキシ old を外し、開け閉めのループに立て直させる（old がまだ今の物のときだけ。つなぐを切ったら外れている）
func (h *Hub) restartWSLProxy(e *hostEntrance, old *peer.WSLProxyLink) {
	e.mu.Lock()
	if e.closed || e.wslLink() != old {
		e.mu.Unlock()
		return
	}
	e.peers.mu.Lock()
	e.peers.beacon = nil
	e.peers.mu.Unlock()
	e.mu.Unlock()
	h.kickHostEntrance()
}

// wslRestartable は、利用者の［立て直す］で立て直せる WSLプロキシの様子か（立たなかった・止まった。Windows の側を直したあとで試せるように）。
// Windows でポートが使われているときは［別のポートにする］で、立てている最中と動いているときは立て直さない
func wslRestartable(st peer.WSLProxyState) bool {
	switch st {
	case peer.WSLProxyStopped, peer.WSLProxyUnavailable, peer.WSLProxyUpdateWindows, peer.WSLProxyUpdateThis, peer.WSLProxyListen:
		return true
	}
	return false
}

// RestartWSLProxy は、立たなかったか、立て直しを使い切って止まった WSLプロキシを立て直す（利用者が［立て直す］を押したとき）。
// 立つか分かるまで、開いている入口は開いたまま（立たないと分かった様子を持ち越す）
func (h *Hub) RestartWSLProxy() error {
	e := h.entrance.Load()
	if e == nil {
		return errors.New("there is no entrance for other hosts")
	}
	e.mu.Lock()
	if e.closed || e.config.WSLProxy == nil || !wslRestartable(e.status.WSLProxy) {
		e.mu.Unlock()
		return errors.New("the WSL proxy is starting or running")
	}
	was := e.status
	e.wslRestarts = 0
	h.stopBeacon(e)
	e.status.WSLProxy = peer.WSLProxyStarting
	now := e.status
	e.mu.Unlock()
	h.tellHostStatus(was, now)
	h.kickHostEntrance()
	return nil
}

// stopBeacon は、「いなくなる」を知らせて止める（入口を閉じたとき。NAT の WSL では WSLプロキシを終わらせる。e.mu を持って呼ぶ）
func (h *Hub) stopBeacon(e *hostEntrance) {
	e.peers.mu.Lock()
	b := e.peers.beacon
	e.peers.beacon = nil
	e.peers.mu.Unlock()
	e.status.WSLProxy, e.status.WSLProxyAddrs = "", nil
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
