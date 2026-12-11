package server

// ホストどうしの入口: 利用者の設定「ほかのホストとつなぐ」が入のあいだ、全部の番地の 1 つのポートで TLS だけで待つ（画面の入口と AI の入口は 127.0.0.1 だけで待つ）。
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
	"slices"
	"strconv"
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

// RepickHostPort は、覚えたポートがほかに使われているとき（このホストでも、WSLプロキシの待つ Windows でも）、空いている番号を取り直して開き、
// その番号を覚える（利用者が［別のポートにする］を確かめたとき）。WSLプロキシにも、取り直した番号で待ち直すよう頼む
func (h *Hub) RepickHostPort() error {
	e := h.entrance.Load()
	if e == nil {
		return errors.New("there is no entrance for other hosts")
	}
	e.mu.Lock()
	rules := e.rules()
	e.mu.Unlock()
	if rules != nil {
		return h.repickWithFirewall(e)
	}
	e.mu.Lock()
	if e.closed || e.status.Failed != HostPortInUse {
		e.mu.Unlock()
		return errors.New("the kept port is not taken")
	}
	was := e.status
	if e.srv != nil {
		e.closeSrv(h)
	}
	e.config.Port = 0
	e.open(h)
	now := e.status
	e.mu.Unlock()
	h.tellHostStatus(was, now)
	h.followReverse(e)
	h.kickHostEntrance()
	return nil
}

// repickWithFirewall は、Windows のファイアウォールの規則を空いている番号へ付け替え（UAC 1 回）、そろったらその番号を覚えて開く（開いていれば開き直す）。
// そろわなければポートは変えず、許可が効かない様子にする
func (h *Hub) repickWithFirewall(e *hostEntrance) error {
	e.fwMu.Lock()
	defer e.fwMu.Unlock()
	e.mu.Lock()
	rules := e.rules()
	if e.closed || rules == nil || (e.status.Failed != HostPortInUse && e.status.WSLProxy != peer.WSLProxyPortInUse) {
		e.mu.Unlock()
		return errors.New("the kept port is not taken")
	}
	from := e.config.Port
	e.mu.Unlock()
	to, err := freePortAlso(windowsPortFree(rules))
	if err != nil {
		return err
	}
	h.moveFirewallRule(e, rules, from, to, e.keepPort)
	return nil
}

// moveFirewallRule は、規則 rules を from から to へ付け替えて読み直し、to が許されたら keep(to) で覚える。そろわなければ覚えず、許可が効かない様子にする。
// 途中で WSLプロキシが終わったら、様子を変えない（lostWSLProxy）。e.fwMu を持ち、e.mu を持たずに呼ぶ（入口と LAN の画面の入口の取り直しで同じ）
func (h *Hub) moveFirewallRule(e *hostEntrance, rules firewall.Rules, from, to int, keep func(int)) {
	moved := rules.Move(from, to)
	r, read := rules.Read()
	if h.lostWSLProxy(e, moved, read) {
		return
	}
	ok := moved == nil && read == nil && firewall.Decide(r, to, false) == firewall.Allowed
	e.mu.Lock()
	if ok {
		keep(to)
	}
	e.changedFirewall(!ok, r, read)
	e.mu.Unlock()
	h.kickHostEntrance()
}

// SetFirewall は、Windows のファイアウォールで、入口のポートを許可するか取り消す（UAC 1 回。利用者が答えるまで返らない）。
// 許可して規則がそろわなければ、許可が効かない様子にする。取り消せなければ、読んだ規則のまま（許可のまま）
func (h *Hub) SetFirewall(allow bool) error {
	e := h.entrance.Load()
	if e == nil {
		return errors.New("there is no firewall to set")
	}
	e.fwMu.Lock()
	defer e.fwMu.Unlock()
	e.mu.Lock()
	rules := e.rules()
	e.mu.Unlock()
	if rules == nil {
		return errors.New("there is no firewall to set")
	}
	port, err := e.rulePort()
	if err != nil {
		return err
	}
	ports := []int{port}
	screenPort, err := e.screenRulePort(port)
	if err != nil {
		return err
	}
	if screenPort != 0 {
		ports = append(ports, screenPort)
	}
	// 1 回の許可で、ホストどうしの入口と LAN の画面の入口の両方のポートを許可する（どちらを使うかに関係なく）
	var done error
	if allow {
		done = rules.Allow(ports...)
	} else {
		done = rules.Deny(ports...)
	}
	r, read := rules.Read()
	if h.lostWSLProxy(e, done, read) {
		return nil
	}
	if done != nil {
		fmt.Fprintln(os.Stderr, "hosts: could not change the firewall rules:", done)
	}
	failed := allow && (done != nil || read != nil || slices.ContainsFunc(ports, func(p int) bool { return firewall.Decide(r, p, false) != firewall.Allowed }))
	e.mu.Lock()
	e.changedFirewall(failed, r, read)
	e.mu.Unlock()
	h.kickHostEntrance()
	return nil
}

// changedFirewall は、規則を変えて読み直した結果を様子にする（e.mu を持って呼ぶ）。開け閉めは呼ぶ側が kick で頼む
func (e *hostEntrance) changedFirewall(failed bool, r firewall.Reading, read error) {
	e.fwFailed = failed
	e.fwGen++
	e.fwReread = false
	if read != nil {
		fmt.Fprintln(os.Stderr, "hosts: could not read the firewall rules:", read)
		e.fwState = firewall.Ineffective
		if e.screenConfig != nil {
			e.fwScreen = firewall.Ineffective
		}
		return
	}
	e.fwState = firewall.Decide(r, e.config.Port, failed)
	e.fwScreen = e.decideScreen(r, failed)
}

// decideScreen は、読んだ規則 r から、LAN の画面の入口のポートの様子を決める（e.mu を持って呼ぶ。用意していない・ポートを覚えていなければ ""）
func (e *hostEntrance) decideScreen(r firewall.Reading, failed bool) firewall.State {
	if e.screenConfig == nil || e.screenConfig.Port == 0 {
		return ""
	}
	return firewall.Decide(r, e.screenConfig.Port, failed)
}

// lostWSLProxy は、頼みの途中で WSLプロキシが終わって運べなかったか（errs のどれか）。運べなかったら、規則の様子を変えずに、
// 立ち直ったら読み直すよう覚える（Windows では、昇格した PowerShell が走り切って規則ができていることがある。許可が効かない様子にしない）
func (h *Hub) lostWSLProxy(e *hostEntrance, errs ...error) bool {
	for _, err := range errs {
		if errors.Is(err, peer.ErrWSLProxyClosed) {
			e.mu.Lock()
			e.fwReread = true
			e.mu.Unlock()
			h.kickHostEntrance()
			return true
		}
	}
	return false
}

// rereadFirewall は、次の開け閉めで規則を読み直すよう知らせる（待たない）
func (h *Hub) rereadFirewall() {
	e := h.entrance.Load()
	if e == nil || (e.config.Firewall == nil && e.config.WSLProxy == nil && e.config.MacFirewall == nil) {
		return
	}
	e.mu.Lock()
	e.fwReread = true
	e.macRead = false
	e.mu.Unlock()
	h.kickHostEntrance()
}

// refreshMacFirewall は、Mac のファイアウォールを読めて、LAN で待つ物が要り、まだ読んでいなければ（読み直しを頼まれていれば）、読んで様子を覚える（e.mu を持たずに呼ぶ）
func (e *hostEntrance) refreshMacFirewall(lan bool) {
	read := e.config.MacFirewall
	e.mu.Lock()
	if read == nil || !lan {
		e.macRead, e.macState = false, ""
		e.mu.Unlock()
		return
	}
	need := !e.macRead
	e.macRead = true
	e.mu.Unlock()
	if !need {
		return
	}
	st := read()
	e.mu.Lock()
	e.macState = st
	e.mu.Unlock()
}

// refreshFirewall は、規則を読み書きでき、まだ読んでいないか読み直しを頼まれていれば、規則を読んで様子を覚える（e.mu を持たずに呼ぶ。読むのに 1〜2 秒かかる）。
// 読むあいだに規則を変えたら（fwGen が進んだら）、読んだ物は捨てる。WSLプロキシが終わって読めなければ、前の様子のまま（立ち直ったら読み直す）
func (e *hostEntrance) refreshFirewall() {
	e.mu.Lock()
	rules := e.rules()
	need, gen := rules != nil && (e.fwState == "" || e.fwReread), e.fwGen
	if need {
		e.fwReread = false
	}
	e.mu.Unlock()
	if !need {
		return
	}
	st, screen, ok := e.readFirewall(rules)
	if !ok {
		return
	}
	e.mu.Lock()
	if e.fwGen == gen {
		e.fwState, e.fwScreen = st, screen
	}
	e.mu.Unlock()
}

// readFirewall は、規則を読んで、ホストどうしの入口と LAN の画面の入口のポートについての様子を決める（e.mu を持たずに呼ぶ）。読めなければ効かない様子。
// WSLプロキシが終わって読めなかったら、偽を返す
func (e *hostEntrance) readFirewall(rules firewall.Rules) (host, screen firewall.State, ok bool) {
	port, err := e.rulePort()
	if err == nil {
		_, err = e.screenRulePort(port)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "hosts: could not pick a port:", err)
		return firewall.Ineffective, firewall.Ineffective, true
	}
	r, err := rules.Read()
	if errors.Is(err, peer.ErrWSLProxyClosed) {
		e.mu.Lock()
		e.fwReread = true
		e.mu.Unlock()
		return "", "", false
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if err != nil {
		fmt.Fprintln(os.Stderr, "hosts: could not read the firewall rules:", err)
		if e.screenConfig != nil {
			screen = firewall.Ineffective
		}
		return firewall.Ineffective, screen, true
	}
	return firewall.Decide(r, port, e.fwFailed), e.decideScreen(r, e.fwFailed), true
}

// rulePort は、規則を付ける入口のポート。まだ覚えていなければ、空いている番号を取って覚える（LAN で待つ前に規則を作るため。e.mu を持たずに呼ぶ）。
// NAT の WSL では Windows でも空いているか WSLプロキシに確かめるので、そのあいだは e.mu を放す。そのあいだにほかが覚えたら、その番号
func (e *hostEntrance) rulePort() (int, error) {
	e.mu.Lock()
	if e.config.Port != 0 {
		defer e.mu.Unlock()
		return e.config.Port, nil
	}
	free := windowsPortFree(e.rules())
	e.mu.Unlock()
	port, err := freePortAlso(free)
	if err != nil {
		return 0, err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.config.Port != 0 {
		return e.config.Port, nil
	}
	e.keepPort(port)
	return port, nil
}

// screenRulePort は、規則を付ける LAN の画面の入口のポート（用意していなければ 0）。まだ覚えていなければ、ホストどうしの入口のポート host でない空いている番号を取って覚える（rulePort と同じ。e.mu を持たずに呼ぶ）
func (e *hostEntrance) screenRulePort(host int) (int, error) {
	e.mu.Lock()
	c := e.screenConfig
	if c == nil || c.Port != 0 {
		defer e.mu.Unlock()
		if c == nil {
			return 0, nil
		}
		return c.Port, nil
	}
	rules := e.rules()
	e.mu.Unlock()
	port, err := freeScreenPort(rules, host)
	if err != nil {
		return 0, err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if c.Port != 0 {
		return c.Port, nil
	}
	e.keepScreenPort(port)
	return port, nil
}

// freeScreenPort は、LAN の画面の入口に使える空いている番号（freePortAlso の番号のうち、ホストどうしの入口のポート host と not のどれでもない物）
func freeScreenPort(rules firewall.Rules, host int, not ...int) (int, error) {
	free := windowsPortFree(rules)
	return freePortAlso(func(p int) (bool, error) {
		if p == host || slices.Contains(not, p) {
			return false, nil
		}
		if free == nil {
			return true, nil
		}
		return free(p)
	})
}

// keepScreenPort は、LAN の画面の入口のポートを port にして覚える（e.mu を持って呼ぶ。keepPortIn）
func (e *hostEntrance) keepScreenPort(port int) {
	c := e.screenConfig
	keepPortIn(&c.Port, c.SavePort, port, "the port of the screen entrance")
}

// keepPort は、入口のポートを port にして覚える（e.mu を持って呼ぶ。keepPortIn）
func (e *hostEntrance) keepPort(port int) {
	keepPortIn(&e.config.Port, e.config.SavePort, port, "the port")
}

// keepPortIn は、ポート port を kept に入れ、save（nil なら覚えない）で保存する。保存できなくても、この起動の間は kept の番号を使う（ログに what を書く）
func keepPortIn(kept *int, save func(int) error, port int, what string) {
	if save != nil {
		if err := save(port); err != nil {
			fmt.Fprintln(os.Stderr, "hosts: could not keep "+what+":", err)
		}
	}
	*kept = port
}

// listenKept は、入口の網で、覚えたポート kept（0 なら空いている番号）で待つ。取れた番号は 0 の kept に keep で覚える。
// 待てなければ、様子に出す番号（覚えた番号。0 なら出さない）と、開けなかった理由を返す（e.mu を持って呼ぶ。入口と LAN の画面の入口で同じ）
func (e *hostEntrance) listenKept(kept int, keep func(int), what string) (ln net.Listener, port int, failed HostFailed) {
	bind := ""
	if e.config.Loopback {
		bind = "127.0.0.1"
	}
	ln, err := net.Listen(e.network(), net.JoinHostPort(bind, strconv.Itoa(kept)))
	if err != nil {
		fmt.Fprintln(os.Stderr, "hosts: could not open "+what+":", err)
		if kept != 0 {
			return nil, kept, HostPortInUse
		}
		return nil, 0, HostListen
	}
	port = ln.Addr().(*net.TCPAddr).Port
	if kept == 0 {
		keep(port)
	}
	return ln, port, ""
}

// windowsPortFree は、NAT の WSL で、ポートが Windows で空いているか WSLプロキシに確かめる物（rules が WSLプロキシの規則のときだけ。ほかは nil）
func windowsPortFree(rules firewall.Rules) func(port int) (bool, error) {
	if r, ok := rules.(wslRules); ok {
		return r.link.PortFree
	}
	return nil
}

// freePortTries は、freePortAlso が Windows で塞がった番号を取り直す上限
const freePortTries = 20

// freePortAlso は、このホストで空いていて、free が空いていると答える番号（NAT の WSL では、WSL と Windows の両方で空いている番号。free が nil なら freePort）。
// freePortTries 回取っても塞がっていれば、最後に取った番号。free が答えられなければ（WSLプロキシが終わった）、そのとき取った番号
func freePortAlso(free func(port int) (bool, error)) (int, error) {
	return pickPort(freePort, free, freePortTries)
}

// pickPort は、pick で取った番号を free に確かめ、空いていなければ tries 回まで取り直す（freePortAlso の中身。テストは pick と free を差し替える）
func pickPort(pick func() (int, error), free func(port int) (bool, error), tries int) (int, error) {
	port, err := pick()
	if err != nil || free == nil {
		return port, err
	}
	for i := 1; ; i++ {
		ok, err := free(port)
		if err != nil || ok || i >= tries {
			return port, nil
		}
		if port, err = pick(); err != nil {
			return 0, err
		}
	}
}

// freePort は、空いているポートの番号（127.0.0.1 で取るので、LAN で待たず、ダイアログを出さない）
func freePort() (int, error) {
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	defer ln.Close()
	return ln.Addr().(*net.TCPAddr).Port, nil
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
	e.srv, e.handler, e.ln = srv, handler, ln
	go func() {
		err := srv.ServeTLS(ln, "", "")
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
