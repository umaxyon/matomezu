package server

// ホストどうしの入口: 利用者の設定「ほかのホストとつなぐ」が入のあいだ、全部の番地の 1 つのポートで TLS だけで待つ（エンドポイント(画面)とエンドポイント(MCP)は 127.0.0.1 だけで待つ）。
// 鍵は保管庫フォルダのファイル（peer.LoadOrCreate）。ポートは初めて開いたときに空いている番号を取って保管庫に覚え、そのあとは覚えた番号でだけ開く
// （ほかに使われていれば開かずに port-in-use を見せる。利用者が足したファイアウォールの規則や、相手のホストが覚えた番号を黙って壊さないため）。
// 開け閉めは、設定を変えたアクションのあとと立ったときに、h.mu の外で行う（kickHostEntrance）。入口の様子（HostStatus）は窓に知らせる（host-status）。
// Windows では、利用者が Windows のファイアウォールで許可している間だけ開く（Firewall。許可するまで LAN で待たず、ダイアログを出さない）。
// 許可の様子は設定に持たず、規則を読んで決める（読むのに 2 秒ほどかかるので e.mu の外で）

import (
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"sync"
	"sync/atomic"
	"time"

	"github.com/umaxyon/matomezu/internal/firewall"
	"github.com/umaxyon/matomezu/internal/peer"
)

// HostConfig は、ホストどうしの入口を開くのに要る物（cmd/matomezu が保管庫フォルダから組んで渡す）
type HostConfig struct {
	Identity   *peer.Identity
	Port       int             // 覚えたポート（覚えていなければ 0）
	SavePort   func(int) error // 初めて取ったポートを覚える
	OSHostName string          // OS のホスト名（ホスト名の設定が無いときの名前）
	WSL        bool            // WSL で動いているか（画面が案内を出す）
	MachineKey []byte          // 機の鍵（同機ホストを見分ける証拠を作る。ほかのホストへは送らない。分からなければ空で、どのホストとも同機ホストと見ない）
	Discover   bool            // 入口を開いているあいだ mDNS で知らせ、見つける（テストは同じ網に出さないよう切る）
	Loopback   bool            // 127.0.0.1 だけで待つ（テストは同じ網に出さないよう付ける）
	// WSLProxy は、ほかのホストとつなぐあいだ WSLプロキシを立てる物（NAT の WSL のときだけ。ほかは nil）。
	// 立ったら、規則の読み書き・Windows の LAN で待つこと・mDNS は WSLプロキシごしにし、許可している間だけ開く
	WSLProxy peer.WSLProxyLaunch
	// Firewall は、Windows のファイアウォールの規則を読み書きする物（Windows で直に動くときだけ。ほかは nil）。あれば、許可している間だけ開く
	Firewall firewall.Rules
	// IPv4 は、IPv4 だけで待つ（Windows で直に待つとき。規則は IPv4 の相手で絞るため）
	IPv4 bool
	// MacFirewall は、Mac のファイアウォールが matomezu を止めているかを読む物（Mac のときだけ。ほかは nil）。許可を待たずに開き、止めていると読めたら窓に見せる
	MacFirewall func() firewall.MacState
}

// HostFailed は、入口を開こうとして開けなかった理由
type HostFailed string

const (
	HostPortInUse HostFailed = "port-in-use" // 覚えたポートがほかに使われている
	HostListen    HostFailed = "listen"      // そのほか（待てない・止まった）
)

// HostStatus は、ホストどうしの入口の様子（窓に見せる）
type HostStatus struct {
	HostID     string     `json:"hostId"`
	Name       string     `json:"name"`       // ホスト名（設定か、無ければ OS のホスト名）
	OSHostName string     `json:"osHostName"` // OS のホスト名（ホスト名の設定の項目が空のときに薄く見せる）
	Open       bool       `json:"open"`       // 入口が開いているか
	Port       int        `json:"port,omitempty"`
	Addrs      []string   `json:"addrs,omitempty"` // 待ち受けアドレスの番地（開いているときだけ）
	WSL        bool       `json:"wsl,omitempty"`
	Failed     HostFailed `json:"failed,omitempty"` // 開けなかった理由（開こうとして開けなかったときだけ）
	// WSLProxy は WSLプロキシの様子（立てる WSL で、つなぐが入のあいだ）、WSLProxyAddrs は WSLプロキシの待ち受けアドレスの番地（running のときだけ）
	WSLProxy      peer.WSLProxyState `json:"wslProxy,omitempty"`
	WSLProxyAddrs []string           `json:"wslProxyAddrs,omitempty"`
	Screen        LANScreenStatus    `json:"screen"` // LAN の画面の入口の様子（lan_screen.go）
	// Firewall は、ファイアウォールの規則の様子（規則を読み書きでき、つなぐが入のときだけ）
	Firewall firewall.State `json:"firewall,omitempty"`
	// MacFirewall は、Mac のファイアウォールが matomezu を止めている様子（止めているとはっきり読めて、LAN で待つ物が要る間だけ）
	MacFirewall firewall.MacState `json:"macFirewall,omitempty"`
	// Connect は、入口がどちらの「ほかのホストとつなぐ」に合わせ終えたか（画面は、設定と違う間、待つ印を出す。Windows では規則を読み終えるまで）
	Connect bool `json:"connect,omitempty"`
}

type hostEntrance struct {
	mu           sync.Mutex // 開け閉めの鍵（h.mu とは別。開け閉めのあいだ h.mu を持たない）
	config       HostConfig
	srv          *http.Server
	handler      http.Handler // srv が答える口（hostsHandler）。こちらが張ったリバース接続の上でも同じ物で答える
	ln           net.Listener // srv が受けている所
	conns        *connLimit   // srv がつないでいる接続（数の上限を守る）
	status       HostStatus
	kick         chan struct{}
	done         chan struct{}     // CloseHostEntrance が閉じる（開け閉めの goroutine を止める）
	closed       bool              // CloseHostEntrance のあとは開かない
	peers        *peerState        // ペアリングとペアリングしたホストの様子（peer_state.go）
	user         string            // mDNS で知らせている利用者名
	avatar       string            // ペアリングしたホストに見せているアバター（アセットの id。無ければ空）
	wslRestarts  int               // WSLプロキシが終わって続けて立て直した回数（つなぐを切ったとき・［立て直す］・しばらく動いたあとで数え直す）
	wslRunning   time.Time         // WSLプロキシと最後に版を確かめ合った時刻
	wslNoProxy   bool              // WSLプロキシが立たないと分かった（Windows に matomezu が無い・版が合わない）。つなぐを入れて分かるまでは偽。版を確かめ合ったら偽に戻し、確かめ直しと利用者の［立て直す］の間は持ち越す
	wslRecheck   bool              // 版が合わない・立たない WSLプロキシを確かめ直すため、立て直している（答えが来るまで、窓に見せる様子は前の物のまま）
	wslServed    *http.Server      // WSLプロキシに待ち始めるよう頼んだときの入口（入口を開き直したら頼み直す）
	wslScreen    *http.Server      // 同じく、LAN の画面の入口
	fwMu         sync.Mutex        // 規則を変える操作を 1 つずつにする（UAC を重ねて出さない）
	fwFailed     bool              // 直前に許可しようとして（付け替えも）、規則がそろわなかった（常駐だけが持つ。次に許可・取り消しを試すまで）
	fwState      firewall.State    // 最後に読んで決めた、ホストどうしの入口のポートの規則の様子（"" はまだ読んでいない）。開け閉めはこれを使い、読み直すのは要るときだけ
	fwScreen     firewall.State    // 同じく、LAN の画面の入口のポートの規則の様子（LAN の画面の入口を用意していなければ ""）
	fwReread     bool              // 次の開け閉めで規則を読み直す（画面がネットワークを開いたとき）
	fwGen        uint64            // 規則を変えるたびに進める。変える前に始めた読みが、変えたあとの様子を上書きしないため
	macRead      bool              // Mac のファイアウォールを読んだ（LAN で待つ物が要らなくなるか、画面がネットワークを開いたら偽に戻して読み直す）
	macState     firewall.MacState // 最後に読んだ Mac のファイアウォールの様子
	lan          atomic.Bool       // ほかのホストへ頼みに行ってよいか（つなぐが入で、規則を見るときは許可している間。開け閉めが決める）
	screenConfig *LANScreenConfig  // LAN の画面の入口の用意（SetLANScreen の前は nil）
	screen       *lanScreen        // 開いている LAN の画面の入口（閉じていれば nil）
	proto        atomic.Int64      // 常駐間通信プロトコルの版（peer.Protocol。版の違う常駐を組むテストだけが、閉じているあいだに替える。閉じたあとも、裏で頼む goroutine が読む）
}

// SetHostEntrance は、ホストどうしの入口の用意を渡し、設定に合わせて開け閉めし始める（立ったときに 1 度、SetBuild のあとに呼ぶ。相手に答えるビルトインプラグインの版は常駐の版）
func (h *Hub) SetHostEntrance(c HostConfig) {
	e := &hostEntrance{config: c, kick: make(chan struct{}, 1), done: make(chan struct{}), peers: newPeerState()}
	e.proto.Store(int64(peer.Protocol))
	e.status = HostStatus{HostID: c.Identity.HostID, Name: c.OSHostName, OSHostName: c.OSHostName, WSL: c.WSL}
	h.entrance.Store(e)
	// 起動し直す前の受け入れ待ちの頼みは、待っているつなぎがもう無いので消す
	for _, r := range h.pairingRequestRecords() {
		h.dropPairingRequest(r.ID)
	}
	h.followPeers(e)
	go h.followRooms(e)
	h.kickRooms()
	go func() {
		for {
			select {
			case <-e.kick:
				h.applyHostEntrance(e)
			case <-e.peers.kick:
				h.followPeers(e)
			case <-e.done:
				return
			}
		}
	}()
	h.kickHostEntrance()
}

// kickHostEntrance は、設定に合わせて入口を開け閉めするよう知らせる（待たない。h.mu を持っていてもよい）
func (h *Hub) kickHostEntrance() {
	e := h.entrance.Load()
	if e == nil {
		return
	}
	select {
	case e.kick <- struct{}{}:
	default:
	}
}

// HostStatus は、今のホストどうしの入口の様子（SetHostEntrance の前は、ホスト id の無い物）
func (h *Hub) HostStatus() HostStatus {
	e := h.entrance.Load()
	if e == nil {
		return HostStatus{}
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.status
}

// selfHostID は、このホストのホスト id（SetHostEntrance の前は空）。鍵は立ったあと変わらないので、どの鍵も持たずに読める（h.mu を持っていてもよい）
func (h *Hub) selfHostID() string {
	if e := h.entrance.Load(); e != nil {
		return e.config.Identity.HostID
	}
	return ""
}

// CloseHostEntrance は、入口を閉じ、そのあとは開かない（常駐が止まるとき）
func (h *Hub) CloseHostEntrance() {
	e := h.entrance.Swap(nil)
	if e == nil {
		return
	}
	close(e.done)
	e.peers.mu.Lock()
	if e.peers.cancel != nil {
		e.peers.cancel()
	}
	e.peers.scheduleLapseLocked(h, time.Time{}) // 止まる常駐の一覧は作り直さない
	e.peers.mu.Unlock()
	e.mu.Lock()
	defer e.mu.Unlock()
	e.closed = true
	if e.srv != nil {
		e.srv.Close()
		e.srv, e.handler = nil, nil
	}
	if e.screen != nil {
		e.closeLANScreen()
	}
	h.stopBeacon(e)
	h.closeReverse(e)
}

// applyHostEntrance は、利用者の設定に合わせて入口を開け閉めし、様子が変われば窓に知らせる
func (h *Hub) applyHostEntrance(e *hostEntrance) {
	settings, _ := h.Data()
	s, err := h.engine.HostSettingsOf(settings)
	if err != nil {
		fmt.Fprintln(os.Stderr, "hosts: could not read the settings:", err)
		return
	}
	e.mu.Lock()
	if e.closed {
		e.mu.Unlock()
		return
	}
	was := e.status
	// LAN で待つ物（規則・WSLプロキシ）は、ホストどうしの入口と LAN の画面の入口のどちらかが要る間だけ
	lan := s.Connect || s.LANScreen
	h.followWSLProxy(e, lan)
	e.mu.Unlock()
	if lan {
		e.refreshFirewall()
	}
	e.refreshMacFirewall(lan)
	e.mu.Lock()
	if e.closed {
		e.mu.Unlock()
		return
	}
	if !lan {
		e.fwState, e.fwScreen = "", "" // 入れ直したら読み直す
	}
	fw := firewall.State("")
	if lan && e.rules() != nil {
		fw = e.fwState
	}
	e.status.Firewall = fw
	e.status.MacFirewall = ""
	if lan {
		e.status.MacFirewall = e.macState
	}
	gated := e.gated()
	allowed := !gated || e.fwState == firewall.Allowed
	// 規則を読み終えるまで（WSLプロキシが版を確かめ合うまでも）、画面は待つ印を出す
	waiting := gated && fw == "" && (e.config.Firewall != nil || e.status.WSLProxy == peer.WSLProxyStarting || e.status.WSLProxy.Ready())
	e.status.Connect = s.Connect && !waiting
	e.lan.Store(s.Connect && allowed)
	name := s.Name
	if name == "" {
		name = e.config.OSHostName
	}
	e.status.Name = name
	renamed := was.Name != name || e.user != s.UserName
	// 開いている入口で名前かアバターが変わったら、つながっているペアリングしたホストに知らせる（相手が hello を頼み直す。peer_avatar.go）
	if e.srv != nil && (renamed || e.avatar != s.Avatar) {
		h.tellHelloChanged(e)
	}
	e.user, e.avatar = s.UserName, s.Avatar
	switch {
	case s.Connect && allowed && e.srv == nil:
		e.open(h)
	case (!s.Connect || !allowed) && e.srv != nil:
		e.closeSrv(h)
		go h.EndPairing()
		e.status.Open, e.status.Port, e.status.Addrs, e.status.Failed = false, 0, nil, ""
	case s.Connect && allowed && e.config.Port != 0 && e.status.Port != e.config.Port: // 規則を付け替えたポートで開き直す
		e.closeSrv(h)
		e.open(h)
	case s.Connect && allowed && renamed:
		h.updateBeacon(e)
	case !s.Connect || !allowed:
		e.status.Port, e.status.Failed = 0, ""
	}
	h.listenWSLProxy(e)
	h.applyLANScreen(e, s.LANScreen, !gated || e.fwScreen == firewall.Allowed)
	now := e.status
	e.mu.Unlock()
	h.tellHostStatus(was, now)
	if was.Open != now.Open {
		h.followReverse(e)
	}
	if !s.Connect {
		go h.dropHeldMessagesIf(func(string) bool { return true }, settingOff)
	}
	if was.WSLProxy == peer.WSLProxyRunning && now.WSLProxy != peer.WSLProxyRunning {
		h.tellPeers() // WSLプロキシの見つけたホストは消えている
	}
}

// gated は、規則で許可している間だけ LAN でやり取りするか（e.mu を持って呼ぶ）。
// NAT の WSL では、WSLプロキシが立たないと分かった間は掛けない（規則を読めず、許可を押せないため）。立つかまだ分からない間と、立て直しの間は掛ける
func (e *hostEntrance) gated() bool {
	return e.config.Firewall != nil || (e.config.WSLProxy != nil && !e.wslNoProxy)
}

// rules は、今読み書きできる規則（e.mu を持って呼ぶ。無ければ nil）。NAT の WSL では、WSLプロキシが版を確かめ合って動いている間だけ
func (e *hostEntrance) rules() firewall.Rules {
	if e.config.Firewall != nil {
		return e.config.Firewall
	}
	if link := e.wslLink(); link != nil && link.State().Ready() {
		return wslRules{link}
	}
	return nil
}

// closeSrv は、入口を閉じ、mDNS も止める（e.mu を持って呼ぶ）。WSLプロキシは止めない（待つのをやめるよう頼むのは listenWSLProxy）
func (e *hostEntrance) closeSrv(h *Hub) {
	e.srv.Close()
	e.srv, e.handler = nil, nil
	if e.config.WSLProxy == nil {
		h.stopBeacon(e)
	}
}

// network は、入口が待つ網
func (e *hostEntrance) network() string {
	if e.config.IPv4 {
		return "tcp4"
	}
	return "tcp"
}

func (h *Hub) tellHostStatus(was, now HostStatus) {
	if sameHostStatus(was, now) {
		return
	}
	h.mu.Lock()
	h.broadcast("host-status", now)
	h.mu.Unlock()
}

// open は、覚えたポートで入口を開く。覚えていなければ空いている番号を取って覚える（e.mu を持って呼ぶ）
func (e *hostEntrance) open(h *Hub) {
	ln, port, failed := e.listenKept(e.config.Port, e.keepPort, "the entrance")
	if ln == nil {
		e.status.Open, e.status.Addrs, e.status.Failed = false, nil, failed
		if port != 0 {
			e.status.Port = port
		}
		return
	}
	handler := h.hostsHandler(int(e.proto.Load()))
	srv := peer.Server(e.config.Identity, handler)
	conns := newConnLimit("the entrance", peerConnsAll, peerConnsEach)
	srv.ConnState = conns.follow
	e.srv, e.handler, e.ln, e.conns = srv, handler, ln, conns
	go func() {
		err := srv.ServeTLS(conns.wrap(ln), "", "")
		if err == nil || errors.Is(err, http.ErrServerClosed) {
			return
		}
		fmt.Fprintln(os.Stderr, "hosts: the entrance stopped:", err)
		h.stoppedHostEntrance(e, srv)
	}()
	e.status.Open, e.status.Port, e.status.Addrs, e.status.Failed = true, port, peer.ReachableAddrs(), ""
	h.startBeacon(e)
}

// stoppedHostEntrance は、入口の srv が自分で止まったとき（閉じたのでなく）、開いていない様子にして窓に知らせる。つなぐを入れ直せば開き直す
func (h *Hub) stoppedHostEntrance(e *hostEntrance, srv *http.Server) {
	e.mu.Lock()
	if e.srv != srv {
		e.mu.Unlock()
		return
	}
	was := e.status
	e.closeSrv(h)
	e.status.Open, e.status.Addrs, e.status.Failed = false, nil, HostListen
	h.listenWSLProxy(e) // 開き直さずに、WSLプロキシに待つのをやめるよう頼む（開け閉めのループを kick すると開き直す）
	now := e.status
	e.mu.Unlock()
	h.tellHostStatus(was, now)
	h.followReverse(e)
	if was.WSLProxy == peer.WSLProxyRunning && now.WSLProxy != peer.WSLProxyRunning {
		h.tellPeers()
	}
}

func sameHostStatus(a, b HostStatus) bool {
	x, _ := json.Marshal(a)
	y, _ := json.Marshal(b)
	return string(x) == string(y)
}
