package server

// WSLプロキシ: WSL の常駐が、Windows 側に立てた WSLプロキシを通して LAN に入口を出す（立てる・様子を受ける・落ちたら立て直す・ファイアウォールの規則）

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"time"

	"github.com/umaxyon/matomezu/internal/firewall"
	"github.com/umaxyon/matomezu/internal/peer"
)

// followWSLProxy は、NAT の WSL で、LAN で待つ物が要る（つなぐか、ほかのマシンのブラウザから使うが入の）あいだ WSLプロキシを立てておく（e.mu を持って呼ぶ。開け閉めのループだけが呼ぶ）。
// 版が合わない・立たないときは間を置いて確かめ直す。止まって立て直しを使い切ったら、利用者の［立て直す］か、入れ直しを待つ
func (h *Hub) followWSLProxy(e *hostEntrance, lan bool) {
	if e.config.WSLProxy == nil {
		return
	}
	if !lan {
		h.stopBeacon(e)
		e.wslNoProxy, e.wslRestarts, e.wslRunning, e.wslServed, e.wslScreen, e.wslRecheck = false, 0, time.Time{}, nil, nil, false
		return
	}
	if e.wslLink() == nil && (e.status.WSLProxy == "" || e.status.WSLProxy == peer.WSLProxyStarting || e.wslRecheck) {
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
		srv, conns := e.srv, e.conns
		e.wslServed = srv
		go func() { _ = srv.ServeTLS(conns.wrap(ln), "", "") }() // 受け口を閉じたら戻る（入口の止まりとは扱わない）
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

// startWSLProxy は、WSLプロキシを立てる。様子は立ったあとで知らせる（e.mu を持って呼ぶ。待たない）。
// 確かめ直しの間は、答えが来るまで窓に見せる様子を前の物のままにする。cmd.exe を立てられないのは Windows の matomezu を更新しても直らないので、確かめ直さない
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
		e.status.WSLProxy, e.wslNoProxy, e.wslRecheck = peer.WSLProxyUnavailable, true, false
		return
	}
	if !e.wslRecheck {
		e.status.WSLProxy, e.status.WSLProxyAddrs = link.State(), nil
	}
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

// wslRecheckWait は、版が合わない・立たない WSLプロキシを確かめ直すまでの間（Windows の matomezu を入れたり更新したりすれば、利用者の［立て直す］を待たずに立つ）
var wslRecheckWait = 15 * time.Second

// wslProxyState は、WSLプロキシの答えで様子が変わったとき: 今の WSLプロキシの今の様子なら書き、窓に知らせ、開け閉めし直す。
// 版を確かめ合ったら規則を読み直し、立たないと分かったら許可を見ずに開く。終わったら、WSLプロキシの見つけたホストも消えているので、
// ほかのホストの一覧も知らせる（確かめ直して前と同じ様子なら、見つけたホストは変わっていないので知らせない）。
// 版を確かめ合ったあとで終わったら、間を置いて立て直す（そのあいだは starting。規則の様子は持ち越す）。
// Windows の側が古い・立たないときは、間を置いて確かめ直す（この WSL の側が古いときは、更新すると常駐が起動し直すので確かめ直さない）
func (h *Hub) wslProxyState(e *hostEntrance, link *peer.WSLProxyLink, st peer.WSLProxyState, addrs []string) {
	e.mu.Lock()
	if e.wslLink() != link || link.State() != st {
		e.mu.Unlock()
		return
	}
	was := e.status
	same := e.wslRecheck && was.WSLProxy == st
	e.wslRecheck = false
	switch st {
	case peer.WSLProxyNotListening:
		e.wslNoProxy, e.wslRunning, e.fwReread = false, time.Now(), true
	case peer.WSLProxyUnavailable, peer.WSLProxyUpdateWindows:
		e.wslNoProxy = true
		time.AfterFunc(wslRecheckWait, func() { h.recheckWSLProxy(e, link) })
	case peer.WSLProxyUpdateThis:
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
	if st != peer.WSLProxyStarting && st != peer.WSLProxyRunning && !same {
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

// recheckWSLProxy は、版が合わなかった・立たなかった WSLプロキシ old を外し、開け閉めのループに立て直させて版を確かめ直す（old がまだ今の物のときだけ）
func (h *Hub) recheckWSLProxy(e *hostEntrance, old *peer.WSLProxyLink) {
	e.mu.Lock()
	if e.closed || e.wslLink() != old {
		e.mu.Unlock()
		return
	}
	e.wslRecheck = true
	e.peers.mu.Lock()
	e.peers.beacon = nil
	e.peers.mu.Unlock()
	e.mu.Unlock()
	h.kickHostEntrance()
}

// wslRestartable は、利用者の［立て直す］で立て直せる WSLプロキシの様子か（立たなかった・止まった。Windows の側を直したあとで、確かめ直しを待たずに試せるように）。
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
