package server

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"errors"
	"fmt"
	"math/big"
	"net"
	"net/http"
	"os"
	"slices"
	"strings"
	"sync/atomic"
	"time"

	"github.com/umaxyon/matomezu/internal/firewall"
	"github.com/umaxyon/matomezu/internal/peer"
)

// LAN の画面の入口: 利用者の設定で、LAN のほかのマシンのブラウザから画面を使うときだけ開く、127.0.0.1 の待ち受けとは別の待ち受け。
// 画面の口（screen で包んだ物）と、画面 cookie の無いブラウザが画面コードを打つ口と、画面のファイルだけを通し、エンドポイント(MCP)などほかの口は無い物として答える。
// ブラウザと HTTPS で結ぶ（画面は https か localhost でしか動かない物を使うため）。証明書は自前で作り（ホストの鍵の ed25519 はブラウザが受けないので、別の ECDSA P-256 の鍵）、
// LAN の番地とホスト名が変わらない間は同じ物を使う（ブラウザが警告を越えた覚えを保つため）

// LANScreenConfig は、LAN の画面の入口の用意。Handler は画面の口（Handler の物）、Port は覚えたポート（覚えていなければ 0）、SavePort は初めて取ったポートを覚える。
// Cert は保存した鍵と証明書（PEM。無ければ空）、SaveCert は作り直した物を保存する
type LANScreenConfig struct {
	Handler  http.Handler
	Port     int
	SavePort func(int) error
	Cert     []byte
	SaveCert func([]byte) error
}

// LANScreenStatus は、LAN の画面の入口の様子。Addrs は、ほかのマシンのブラウザが開く番地（開いているときだけ。NAT の WSL では WSLプロキシが待つ Windows の番地）。
// Firewall は、そのポートの規則の様子（規則を見る常駐で、ほかのマシンのブラウザから使うが入のときだけ）、WSLProxy は、WSLプロキシがそのポートで待つ様子（NAT の WSL で開いているときだけ）
type LANScreenStatus struct {
	Open     bool               `json:"open"`
	Port     int                `json:"port,omitempty"`
	Addrs    []string           `json:"addrs,omitempty"`
	Failed   HostFailed         `json:"failed,omitempty"`
	Firewall firewall.State     `json:"firewall,omitempty"`
	WSLProxy peer.WSLProxyState `json:"wslProxy,omitempty"`
}

// lanScreenCertAge は証明書の有効期間、lanScreenCertRenew は、期限までこれより短くなったら作り直す長さ
const (
	lanScreenCertAge   = 397 * 24 * time.Hour
	lanScreenCertRenew = 30 * 24 * time.Hour
)

// lanScreen は、開いている LAN の画面の入口（e.mu を持って読み書きする。names は待ち受けの中から読む）
type lanScreen struct {
	srv   *http.Server
	ln    net.Listener
	cert  atomic.Pointer[tls.Certificate]
	names atomic.Pointer[lanNames]
	conns *connLimit
}

// lanNames は、LAN の画面の入口が受ける宛先の名前（番地は文字のまま、ホスト名は小文字）
type lanNames struct {
	ips   []string
	hosts []string
}

// lan は、ループバックでない番地
func (n *lanNames) lan() []string {
	var out []string
	for _, s := range n.ips {
		if !net.ParseIP(s).IsLoopback() {
			out = append(out, s)
		}
	}
	return out
}

// own は、宛先 host（ポートなし）が、この入口の受ける名前か（ループバックも受ける）
func (n *lanNames) own(host string) bool {
	if ip := net.ParseIP(host); ip != nil {
		return ip.IsLoopback() || slices.Contains(n.ips, ip.String())
	}
	return slices.Contains(n.hosts, strings.ToLower(strings.TrimSuffix(host, ".")))
}

// lanScreenKey は、LAN の画面の入口で受けた頼みの印（値は *lanScreen）
type lanScreenKey struct{}

// lanScreenOf は、頼みを受けた LAN の画面の入口（127.0.0.1 の待ち受けで受けた頼みなら nil）
func lanScreenOf(ctx context.Context) *lanScreen {
	l, _ := ctx.Value(lanScreenKey{}).(*lanScreen)
	return l
}

// ownHost は、LAN の画面の入口で受けた頼みの宛先（Host）が、この入口の受ける名前か（よそのサイトに名前を付け替えられた頼みを通さない）
func (l *lanScreen) ownHost(hostport string) bool {
	host, _, err := net.SplitHostPort(hostport)
	if err != nil {
		return false
	}
	n := l.names.Load()
	return n != nil && n.own(host)
}

// SetLANScreen は、LAN の画面の入口を用意する（開くかは利用者の設定で常駐が決める。SetHostEntrance のあとで呼ぶ）
func (h *Hub) SetLANScreen(c LANScreenConfig) {
	e := h.entrance.Load()
	if e == nil {
		return
	}
	e.mu.Lock()
	e.screenConfig = &c
	e.mu.Unlock()
	h.kickHostEntrance()
}

// applyLANScreen は、利用者の設定 on と、規則の許可 allowed（規則を見ない常駐ではいつも真）に合わせて LAN の画面の入口を開け閉めする。
// 開いていれば、番地とホスト名に合わせて証明書を作り直す。NAT の WSL では、開いている間だけ WSLプロキシにそのポートで待つよう頼む（e.mu を持って呼ぶ）
func (h *Hub) applyLANScreen(e *hostEntrance, on, allowed bool) {
	want := on && allowed && e.screenConfig != nil
	switch {
	case want && e.screen == nil:
		e.openLANScreen(h)
	case !want && e.screen != nil:
		e.closeLANScreen()
		e.status.Screen = LANScreenStatus{}
	case !want:
		e.status.Screen = LANScreenStatus{}
	default:
		e.renameLANScreen()
	}
	if on && e.screenConfig != nil && e.rules() != nil {
		e.status.Screen.Firewall = e.fwScreen
	}
	h.listenWSLProxyScreen(e)
}

// RepickScreenPort は、LAN の画面の入口の覚えたポートがほかに使われているとき（このホストでも、WSLプロキシの待つ Windows でも）、空いている番号を取り直して覚え、
// その番号で開き直す（利用者が［別のポートにする］を確かめたとき）。規則を読み書きする常駐では、規則を取り直した番号へ付け替え（UAC 1 回）、そろわなければポートは変えず、許可が効かない様子にする
func (h *Hub) RepickScreenPort() error {
	e := h.entrance.Load()
	if e == nil {
		return errors.New("there is no screen entrance")
	}
	e.fwMu.Lock()
	defer e.fwMu.Unlock()
	e.mu.Lock()
	c := e.screenConfig
	if e.closed || c == nil || c.Port == 0 || (e.status.Screen.Failed != HostPortInUse && e.status.Screen.WSLProxy != peer.WSLProxyPortInUse) {
		e.mu.Unlock()
		return errors.New("the kept port of the screen entrance is not taken")
	}
	from, host, rules := c.Port, e.config.Port, e.rules()
	e.mu.Unlock()
	to, err := freeScreenPort(rules, host, from)
	if err != nil {
		return err
	}
	if rules == nil {
		e.mu.Lock()
		e.moveScreenPort(to)
		e.mu.Unlock()
		h.kickHostEntrance()
		return nil
	}
	h.moveFirewallRule(e, rules, from, to, e.moveScreenPort)
	return nil
}

// moveScreenPort は、LAN の画面の入口のポートを port にして覚え、開いていれば閉じる（次の開け閉めでその番号で開く。e.mu を持って呼ぶ）
func (e *hostEntrance) moveScreenPort(port int) {
	e.keepScreenPort(port)
	if e.screen != nil {
		e.closeLANScreen()
	}
	e.status.Screen = LANScreenStatus{}
}

// viaWSLProxy は、LAN から WSLプロキシを通して受けるか（NAT の WSL で、WSLプロキシが立たないと分かっていない間。e.mu を持って呼ぶ）
func (e *hostEntrance) viaWSLProxy() bool {
	return e.config.WSLProxy != nil && !e.wslNoProxy
}

// listenWSLProxyScreen は、LAN の画面の入口が開いている間だけ、WSLプロキシにそのポートで Windows の LAN で待つよう頼み、様子を写す（e.mu を持って呼ぶ）
func (h *Hub) listenWSLProxyScreen(e *hostEntrance) {
	link := e.wslLink()
	if link == nil || !link.State().Ready() {
		e.wslScreen = nil
		e.screenProxyStatus(nil)
		return
	}
	switch {
	case e.screen != nil && (!link.ScreenListenAsked() || e.wslScreen != e.screen.srv):
		ln, err := link.ListenScreen(e.screenConfig.Port)
		if err != nil {
			fmt.Fprintln(os.Stderr, "hosts: could not ask the WSL proxy to listen for the screen:", err)
			break
		}
		srv, conns := e.screen.srv, e.screen.conns
		e.wslScreen = srv
		go func() { _ = srv.ServeTLS(conns.wrap(ln), "", "") }() // 受け口を閉じたら戻る
	case e.screen == nil && link.ScreenListenAsked():
		link.UnlistenScreen()
		e.wslScreen = nil
	}
	e.screenProxyStatus(link)
}

// screenProxyStatus は、WSLプロキシがLAN の画面の入口のポートで待つ様子を、様子に写す（e.mu を持って呼ぶ。link は今の WSLプロキシか nil）。
// WSLプロキシを通して受ける間は、ほかのマシンのブラウザが開く番地は Windows の物で、証明書もその番地に合わせて作り直す（様子に番地が出るときには、証明書にも入っている）
func (e *hostEntrance) screenProxyStatus(link *peer.WSLProxyLink) {
	if e.screen == nil {
		return
	}
	if !e.viaWSLProxy() {
		e.status.Screen.WSLProxy = ""
		return
	}
	e.status.Screen.WSLProxy, e.status.Screen.Addrs = "", nil
	if link != nil {
		e.status.Screen.WSLProxy, e.status.Screen.Addrs = link.ScreenState()
	}
	e.renameLANScreen() // 写したあとに WSLプロキシの番地を読み直すので、証明書は様子より古くならない
}

// wslScreenState は、WSLプロキシが LAN の画面の入口のポートで待つ様子が変わったとき: 様子と証明書を写し直し（screenProxyStatus）、窓に知らせる
func (h *Hub) wslScreenState(e *hostEntrance, link *peer.WSLProxyLink) {
	e.mu.Lock()
	if e.closed || e.wslLink() != link || e.screen == nil {
		e.mu.Unlock()
		return
	}
	was := e.status
	e.screenProxyStatus(link)
	now := e.status
	e.mu.Unlock()
	h.tellHostStatus(was, now)
}

// lanScreenNames は、LAN の画面の入口が受ける名前（e.mu を持って呼ぶ）: LAN の番地（WSLプロキシの物も）・ループバック・localhost・OS のホスト名とその .local
func (e *hostEntrance) lanScreenNames() *lanNames {
	n := &lanNames{hosts: []string{"localhost"}}
	addIP := func(s string) {
		if ip := net.ParseIP(s); ip != nil && !slices.Contains(n.ips, ip.String()) {
			n.ips = append(n.ips, ip.String())
		}
	}
	for _, a := range peer.ReachableAddrs() {
		addIP(a)
	}
	for _, a := range e.status.WSLProxyAddrs {
		addIP(a)
	}
	if link := e.wslLink(); link != nil {
		_, addrs := link.ScreenState()
		for _, a := range addrs {
			addIP(a)
		}
	}
	addIP("127.0.0.1")
	if name := strings.ToLower(e.config.OSHostName); name != "" && !strings.ContainsAny(name, " /:") {
		n.hosts = append(n.hosts, name, name+".local")
	}
	return n
}

// openLANScreen は、覚えたポートで LAN の画面の入口を開く。覚えていなければ空いている番号を取って覚える（e.mu を持って呼ぶ）
func (e *hostEntrance) openLANScreen(h *Hub) {
	c := e.screenConfig
	l := &lanScreen{conns: newConnLimit("the screen entrance", lanScreenConnsAll, lanScreenConnsEach)}
	names := e.lanScreenNames()
	cert, err := e.lanScreenCert(names)
	if err != nil {
		fmt.Fprintln(os.Stderr, "hosts: could not make the certificate of the screen entrance:", err)
		e.status.Screen = LANScreenStatus{Failed: HostListen}
		return
	}
	l.cert.Store(cert)
	l.names.Store(names)
	ln, port, failed := e.listenKept(c.Port, e.keepScreenPort, "the screen entrance")
	if ln == nil {
		e.status.Screen = LANScreenStatus{Port: port, Failed: failed}
		return
	}
	l.ln = ln
	l.srv = &http.Server{
		Handler:           c.Handler,
		ConnState:         l.conns.follow,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       peer.EntranceReadWait,
		IdleTimeout:       peer.EntranceIdleClose, // 知らせにつながっている接続は閉じない
		HTTP2:             &http.HTTP2Config{SendPingTimeout: lanScreenPingIdle, PingTimeout: lanScreenPingWait},
		BaseContext:       func(net.Listener) context.Context { return context.WithValue(context.Background(), lanScreenKey{}, l) },
		TLSConfig: &tls.Config{
			MinVersion:     tls.VersionTLS12,
			GetCertificate: func(*tls.ClientHelloInfo) (*tls.Certificate, error) { return l.cert.Load(), nil },
		},
	}
	e.screen = l
	srv := l.srv
	go func() {
		err := srv.ServeTLS(l.conns.wrap(ln), "", "")
		if err == nil || errors.Is(err, http.ErrServerClosed) {
			return
		}
		fmt.Fprintln(os.Stderr, "hosts: the screen entrance stopped:", err)
		h.stoppedLANScreen(e, l)
	}()
	e.status.Screen = LANScreenStatus{Open: true, Port: port, Addrs: names.lan()}
	e.screenProxyStatus(nil)
}

// stoppedLANScreen は、LAN の画面の入口 l が自分で止まったとき（閉じたのでなく）、開いていない様子にして窓に知らせ、WSLプロキシにも待つのをやめるよう頼む。
// 設定を入れ直せば開き直す（stoppedHostEntrance と同じ）
func (h *Hub) stoppedLANScreen(e *hostEntrance, l *lanScreen) {
	e.mu.Lock()
	if e.screen != l {
		e.mu.Unlock()
		return
	}
	was := e.status
	e.closeLANScreen()
	e.status.Screen.Open, e.status.Screen.Addrs, e.status.Screen.Failed, e.status.Screen.WSLProxy = false, nil, HostListen, ""
	h.listenWSLProxyScreen(e)
	now := e.status
	e.mu.Unlock()
	h.tellHostStatus(was, now)
}

// renameLANScreen は、LAN の番地とホスト名が変わったら、受ける名前と証明書を作り直す（e.mu を持って呼ぶ。開き直さない）
func (e *hostEntrance) renameLANScreen() {
	names := e.lanScreenNames()
	if was := e.screen.names.Load(); was != nil && slices.Equal(was.ips, names.ips) && slices.Equal(was.hosts, names.hosts) {
		return
	}
	cert, err := e.lanScreenCert(names)
	if err != nil {
		fmt.Fprintln(os.Stderr, "hosts: could not make the certificate of the screen entrance:", err)
		return
	}
	e.screen.cert.Store(cert)
	e.screen.names.Store(names)
	if !e.viaWSLProxy() {
		e.status.Screen.Addrs = names.lan()
	}
}

// closeLANScreen は、LAN の画面の入口を閉じる（e.mu を持って呼ぶ）
func (e *hostEntrance) closeLANScreen() {
	e.screen.srv.Close()
	e.screen = nil
}

// lanScreenCert は、名前 names の証明書。保存した物が同じ名前で、期限まで十分あればそれを使い、無ければ（鍵は保存した物を使って）作り直して保存する（e.mu を持って呼ぶ）
func (e *hostEntrance) lanScreenCert(names *lanNames) (*tls.Certificate, error) {
	c := e.screenConfig
	now := time.Now()
	key, cert := parseLANScreenCert(c.Cert)
	if cert != nil && slices.Equal(certIPs(cert), names.ips) && slices.Equal(cert.DNSNames, names.hosts) && cert.NotAfter.Sub(now) > lanScreenCertRenew {
		return &tls.Certificate{Certificate: [][]byte{cert.Raw}, PrivateKey: key, Leaf: cert}, nil
	}
	if key == nil {
		k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
		if err != nil {
			return nil, err
		}
		key = k
	}
	serial, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 127))
	if err != nil {
		return nil, err
	}
	ips := make([]net.IP, len(names.ips))
	for i, s := range names.ips {
		ips[i] = net.ParseIP(s)
	}
	tmpl := &x509.Certificate{
		SerialNumber: serial, Subject: pkix.Name{CommonName: "matomezu"},
		NotBefore: now.Add(-time.Hour), NotAfter: now.Add(lanScreenCertAge),
		IPAddresses: ips, DNSNames: names.hosts,
		KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, key.Public(), key)
	if err != nil {
		return nil, err
	}
	leaf, err := x509.ParseCertificate(der)
	if err != nil {
		return nil, err
	}
	keyDER, err := x509.MarshalECPrivateKey(key)
	if err != nil {
		return nil, err
	}
	saved := append(pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: keyDER}), pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})...)
	c.Cert = saved
	if c.SaveCert != nil {
		if err := c.SaveCert(saved); err != nil {
			fmt.Fprintln(os.Stderr, "hosts: could not keep the certificate of the screen entrance:", err)
		}
	}
	return &tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key, Leaf: leaf}, nil
}

// parseLANScreenCert は、保存した鍵と証明書（読めない物は nil）
func parseLANScreenCert(b []byte) (key *ecdsa.PrivateKey, cert *x509.Certificate) {
	for {
		var block *pem.Block
		block, b = pem.Decode(b)
		if block == nil {
			break
		}
		switch block.Type {
		case "EC PRIVATE KEY":
			key, _ = x509.ParseECPrivateKey(block.Bytes)
		case "CERTIFICATE":
			cert, _ = x509.ParseCertificate(block.Bytes)
		}
	}
	if key == nil || cert == nil || !key.PublicKey.Equal(cert.PublicKey) {
		return key, nil
	}
	return key, cert
}

func certIPs(c *x509.Certificate) []string {
	out := make([]string, len(c.IPAddresses))
	for i, ip := range c.IPAddresses {
		out[i] = ip.String()
	}
	return out
}

// 黙って切れた相手（スリープ・無線の切り替え）を見つける確かめ: 何も届かない間がこれだけ続いたら確かめ、答えがこれだけ来なければ閉じる
const (
	lanScreenPingIdle = 30 * time.Second
	lanScreenPingWait = 15 * time.Second
)

// lanBodyMax は、LAN の画面の入口で受ける頼みの本文の上限（ビジターはデータを変えないので、送るのは名乗りや検索の短い物だけ）
const lanBodyMax = 256 << 10

// lanRoutes は、口の並び（ServeMux）と、そのうち LAN の画面の入口でも通す口。LAN の画面の入口で受けた頼みは、通す口のほかは無い物として答える
type lanRoutes struct {
	mux *http.ServeMux
	lan map[string]bool
	all []string // 足した口（テストが、通す口のほかを確かめる）
}

// screenRoute は、screen で包んだ口（LAN の画面の入口でも通す）
type screenRoute struct{ http.Handler }

// Handle は口を足す（screen で包んだ口は、LAN の画面の入口でも通す）
func (m *lanRoutes) Handle(pattern string, h http.Handler) {
	if _, ok := h.(screenRoute); ok {
		m.lan[pattern] = true
	}
	m.all = append(m.all, pattern)
	m.mux.Handle(pattern, h)
}

// HandleLAN は、screen で包まずに LAN の画面の入口でも通す口を足す（画面のファイルと、画面 cookie の無いブラウザが使う口）
func (m *lanRoutes) HandleLAN(pattern string, h http.Handler) {
	m.lan[pattern] = true
	m.all = append(m.all, pattern)
	m.mux.Handle(pattern, h)
}

func (m *lanRoutes) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if lanScreenOf(r.Context()) != nil {
		if _, pattern := m.mux.Handler(r); !m.lan[pattern] {
			http.NotFound(w, r)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, lanBodyMax)
	}
	m.mux.ServeHTTP(w, r)
}
