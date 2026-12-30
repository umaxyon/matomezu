package server

import (
	"context"
	"crypto/ecdsa"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/umaxyon/matomezu/internal/firewall"
	"github.com/umaxyon/matomezu/internal/peer"
	"github.com/umaxyon/matomezu/internal/storage"
)

// lanScreenHost は、LAN の画面の入口を用意した常駐（127.0.0.1 だけで待つ）。覚えたポートと証明書は saved に入る
type lanScreenHost struct {
	hub     *Hub
	cookies *ScreenCookies
	routes  *lanRoutes
	port    int
	cert    []byte
}

func newLANScreenHost(t *testing.T, cert []byte, port int) *lanScreenHost {
	t.Helper()
	store, err := storage.OpenSQLite(filepath.Join(t.TempDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { store.Close() })
	l := &lanScreenHost{cookies: NewScreenCookies(nil, nil), cert: cert, port: port}
	_, l.hub = newServerOn(t, Options{Cookies: l.cookies}, store)
	saved := 0
	testHost(t, l.hub, 0, &saved)
	l.routes = Handler(Options{Web: fstest.MapFS{"index.html": {Data: []byte("<!doctype html>top")}}, Token: "secret", Version: "v1", Hub: l.hub, Cookies: l.cookies}).(*lanRoutes)
	l.hub.SetLANScreen(LANScreenConfig{
		Handler: l.routes, Port: port,
		SavePort: func(p int) error { l.port = p; return nil },
		Cert:     cert, SaveCert: func(b []byte) error { l.cert = b; return nil },
	})
	return l
}

// lanClient は、LAN の画面の入口へ頼むクライアント（自前の証明書なので、確かめずに結ぶ。結んだ証明書は *seen に入る）
func lanClient(seen **x509.Certificate) *http.Client {
	return &http.Client{
		Timeout:       5 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		Transport: &http.Transport{TLSClientConfig: &tls.Config{
			InsecureSkipVerify: true,
			VerifyConnection: func(cs tls.ConnectionState) error {
				if seen != nil {
					*seen = cs.PeerCertificates[0]
				}
				return nil
			},
		}},
	}
}

func lanDo(t *testing.T, c *http.Client, method, url, host, body string, headers map[string]string) (int, string, *http.Response) {
	t.Helper()
	req, _ := http.NewRequest(method, url, strings.NewReader(body))
	if host != "" {
		req.Host = host
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	res, err := c.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	return res.StatusCode, strings.TrimSpace(string(b)), res
}

// 「ほかのマシンのブラウザから使う」が入なら、LAN の画面の入口を HTTPS（ECDSA の自前の証明書）で開き、切なら閉じる。ポートと証明書は覚え、開き直しても同じ物を使う
func TestTheLANScreenFollowsTheSetting(t *testing.T) {
	serial(t, "閉じたポートを誰も取らないことを当てにする（同じ番号で開き直すこと）")
	l := newLANScreenHost(t, nil, 0)
	if s := waitHost(t, l.hub, func(s HostStatus) bool { return s.HostID != "" }); s.Screen.Open {
		t.Fatalf("before = %+v", s.Screen)
	}
	setHostSettings(t, l.hub, `{"@matomezu/network:lan-screen":true}`)
	s := waitHost(t, l.hub, func(s HostStatus) bool { return s.Screen.Open })
	if s.Open || s.Screen.Port == 0 || l.port != s.Screen.Port || len(l.cert) == 0 || slices.ContainsFunc(s.Screen.Addrs, func(a string) bool { return net.ParseIP(a).IsLoopback() }) {
		t.Fatalf("open = %+v (kept port %d, cert %d bytes)", s, l.port, len(l.cert))
	}
	var seen *x509.Certificate
	url := "https://" + net.JoinHostPort("127.0.0.1", strconv.Itoa(s.Screen.Port))
	if code, body, _ := lanDo(t, lanClient(&seen), "GET", url+"/", "", "", nil); code != 200 || body != "<!doctype html>top" {
		t.Fatalf("/ = %d %s", code, body)
	}
	if _, ok := seen.PublicKey.(*ecdsa.PublicKey); !ok || !slices.Contains(certIPs(seen), "127.0.0.1") || !slices.Contains(seen.DNSNames, "desk.local") || !slices.Contains(seen.DNSNames, "desk") {
		t.Fatalf("certificate = %T %v %v", seen.PublicKey, certIPs(seen), seen.DNSNames)
	}
	first := seen.Raw

	port := s.Screen.Port
	setHostSettings(t, l.hub, `{"@matomezu/network:lan-screen":false}`)
	if s = waitHost(t, l.hub, func(s HostStatus) bool { return !s.Screen.Open }); s.Screen.Port != 0 || s.Screen.Addrs != nil {
		t.Fatalf("closed = %+v", s.Screen)
	}
	if c, err := net.DialTimeout("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(port)), time.Second); err == nil {
		c.Close()
		t.Fatal("the screen entrance still listens after it was turned off")
	}
	// 起こし直した常駐も、覚えたポートと証明書で開く
	again := newLANScreenHost(t, l.cert, l.port)
	setHostSettings(t, again.hub, `{"@matomezu/network:lan-screen":true}`)
	if s = waitHost(t, again.hub, func(s HostStatus) bool { return s.Screen.Open }); s.Screen.Port != port {
		t.Fatalf("reopened on %d, kept %d", s.Screen.Port, port)
	}
	lanDo(t, lanClient(&seen), "GET", url+"/", "", "", nil)
	if !slices.Equal(seen.Raw, first) {
		t.Error("the certificate was made again for the same names")
	}
}

// LAN の画面の入口は、画面の口・画面コードを打つ口・画面のファイルのほかは無い物として答える（エンドポイント(MCP)は合言葉があっても通さない）。
// 宛先がこの常駐の名前でない頼み・ほかのサイトのページからの頼みは断る。画面コードで受けた cookie は Secure で、その cookie で画面の口を使える
func TestTheLANScreenPassesOnlyTheScreen(t *testing.T) {
	t.Parallel()
	l := newLANScreenHost(t, nil, 0)
	setHostSettings(t, l.hub, `{"@matomezu/network:lan-screen":true}`)
	s := waitHost(t, l.hub, func(s HostStatus) bool { return s.Screen.Open })
	host := net.JoinHostPort("127.0.0.1", strconv.Itoa(s.Screen.Port))
	url := "https://" + host
	c := lanClient(nil)

	secret, _ := l.cookies.Redeem(l.cookies.NewCode(), "", Visit{})
	cookie := "matomezu-" + strconv.Itoa(s.Screen.Port) + "=" + secret
	for _, pattern := range l.routes.all {
		if l.routes.lan[pattern] {
			continue
		}
		method, path, found := strings.Cut(pattern, " ")
		if !found {
			method, path = "GET", pattern
		}
		path = strings.NewReplacer("{id}", "x", "{file}", "x", "{page}", "x", "{binder}", "x", "{asset}", "x", "{n}", "0", "{shot}", "x").Replace(path)
		if strings.Contains(path, "{") {
			t.Fatalf("give a value to the wildcard of %s", pattern)
		}
		headers := map[string]string{"Authorization": "Bearer secret", "Cookie": cookie, "Content-Type": "application/json", "Origin": url}
		if code, _, _ := lanDo(t, c, method, url+path, "", `{}`, headers); code != 404 {
			t.Errorf("%s on the LAN screen = %d; want 404", pattern, code)
		}
	}
	for _, pattern := range []string{"GET /api/ping", "POST /api/ai/perform", "GET /cookie"} {
		if !slices.Contains(l.routes.all, pattern) {
			t.Errorf("%s is not a route", pattern)
		}
	}

	// 宛先がこの常駐の名前でない・ほかのサイトのページから・平文の Origin
	data := map[string]string{"Cookie": cookie}
	if code, _, _ := lanDo(t, c, "GET", url+"/api/data", "", "", data); code != 200 {
		t.Fatalf("data = %d", code)
	}
	// LAN の画面の入口では、利用者の役の鍵でもビジター（利用者だけが使える口は断る）
	headers := map[string]string{"Cookie": cookie, "Content-Type": "application/json", "Origin": url}
	if code, body, _ := lanDo(t, c, "POST", url+"/api/screen/code", "", `{}`, headers); code != 403 || !strings.Contains(body, "visitor-refused") {
		t.Errorf("a user key on the LAN screen = %d %s; want visitor-refused", code, body)
	}
	// 裏窓の役と内蔵ブラウザの役の鍵は、LAN の画面の入口では通さない
	drawKey, _, ok := l.cookies.RedeemDraw(l.cookies.NewDrawCode("x"))
	if !ok {
		t.Fatal("the draw code")
	}
	for name, key := range map[string]string{"draw": drawKey, "pane": l.cookies.NewPane()} {
		if !l.cookies.checkForTest(key) {
			t.Fatalf("the %s key is not a key of this host", name)
		}
		headers := map[string]string{"Cookie": "matomezu-" + strconv.Itoa(s.Screen.Port) + "=" + key}
		if code, body, _ := lanDo(t, c, "GET", url+"/api/data", "", "", headers); code != 403 || !strings.Contains(body, "cookie-required") {
			t.Errorf("a %s key on the LAN screen = %d %s; want cookie-required", name, code, body)
		}
	}
	for name, h := range map[string]struct{ host, origin string }{
		"another name": {"evil.example:" + strconv.Itoa(s.Screen.Port), ""},
		"another site": {"", "https://evil.example"},
		"plain origin": {"", "http://" + host},
	} {
		headers := map[string]string{"Cookie": cookie}
		if h.origin != "" {
			headers["Origin"] = h.origin
		}
		if code, _, _ := lanDo(t, c, "GET", url+"/api/data", h.host, "", headers); code != 403 {
			t.Errorf("%s = %d; want 403", name, code)
		}
	}
	if code, _, _ := lanDo(t, c, "GET", url+"/api/data", "desk.local:"+strconv.Itoa(s.Screen.Port), "", data); code != 200 {
		t.Errorf("data by the host name = %d", code)
	}

	// 画面コードで cookie を受ける（Secure）
	w := l.hub.Join("")
	code, _ := l.cookies.NewBrowserCode()
	status, body, res := lanDo(t, c, "POST", url+"/cookie/code", "", `{"code":"`+code+`"}`, map[string]string{"Content-Type": "application/json", "Origin": url, "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15"})
	if status != 200 || body != `{"ok":true}` || len(res.Cookies()) != 1 || !res.Cookies()[0].Secure {
		t.Fatalf("short code = %d %s %+v", status, body, res.Cookies())
	}
	mac := res.Cookies()[0]
	if code, _, _ := lanDo(t, c, "GET", url+"/api/data", "", "", map[string]string{"Cookie": mac.Name + "=" + mac.Value}); code != 200 {
		t.Errorf("data with the cookie by the short code = %d", code)
	}
	// コードは窓への知らせに出ない
	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer cancel()
	for done := false; !done; {
		select {
		case e := <-w.ch:
			if strings.Contains(string(e.data), code) {
				t.Errorf("the event %s has the short code", e.name)
			}
		case <-ctx.Done():
			done = true
		}
	}
}

// screenOnly は、LAN の画面の入口の口の代わり（何にでも 200）
var screenOnly = http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, "screen") })

// 規則を見る常駐（Windows の直）: LAN の画面の入口は、許可するまで開かない。1 回の許可（UAC 1 回）で、ホストどうしの入口のポートも一緒に許可し、
// あとでつなぐを入れても UAC を出さない。取り消せば閉じる
func TestTheLANScreenOpensOnlyWhileTheFirewallAllows(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	saved, screenPort := 0, 0
	f := newFakeFirewall()
	firewallHost(t, h, 0, &saved, f)
	h.SetLANScreen(LANScreenConfig{Handler: screenOnly, SavePort: func(p int) error { screenPort = p; return nil }})
	setHostSettings(t, h, `{"@matomezu/network:lan-screen":true}`)
	s := waitHost(t, h, func(s HostStatus) bool { return s.Screen.Firewall != "" })
	if s.Screen.Open || s.Screen.Firewall != firewall.Absent || saved == 0 || screenPort == 0 || saved == screenPort {
		t.Fatalf("not allowed = %+v, ports %d %d", s, saved, screenPort)
	}
	if err := h.SetFirewall(true); err != nil {
		t.Fatal(err)
	}
	s = waitHost(t, h, func(s HostStatus) bool { return s.Screen.Open })
	if elevated, _ := f.count(); s.Screen.Port != screenPort || s.Screen.Firewall != firewall.Allowed || !f.allowed[saved] || !f.allowed[screenPort] || elevated != 1 || s.Open {
		t.Fatalf("allowed = %+v, %d UAC, rules %v", s, elevated, f.allowed)
	}
	setHostSettings(t, h, `{"@matomezu/network:lan-screen":true,"@matomezu/network:connect-hosts":true,"@matomezu/base:user-name":"u"}`)
	if s = waitHost(t, h, func(s HostStatus) bool { return s.Open }); s.Port != saved {
		t.Fatalf("host entrance = %+v", s)
	}
	if elevated, _ := f.count(); elevated != 1 {
		t.Errorf("turning on connect asked UAC again (%d)", elevated)
	}
	if err := h.SetFirewall(false); err != nil {
		t.Fatal(err)
	}
	if s = waitHost(t, h, func(s HostStatus) bool { return !s.Screen.Open && !s.Open }); s.Screen.Firewall != firewall.Absent || len(f.allowed) != 0 {
		t.Fatalf("denied = %+v, rules %v", s, f.allowed)
	}
}

// NAT の WSL: 許可したら、WSLプロキシに LAN の画面の入口のポートで（名乗らずに）待つよう頼み、ほかのマシンのブラウザが開く番地は Windows の物を見せる。
// つなぐが切なら、ホストどうしの入口の分は頼まない。つなぐが入のままほかのマシンのブラウザから使うを切れば、その分だけ待つのをやめるよう頼む
func TestTheWSLProxyListensForTheLANScreen(t *testing.T) {
	t.Parallel()
	f := newFakeWSLProxy()
	h := emptyHub(t)
	id, err := peer.LoadOrCreate(filepath.Join(t.TempDir(), "host.key"))
	if err != nil {
		t.Fatal(err)
	}
	h.SetBuild(Build{Version: "dev"})
	h.SetHostEntrance(HostConfig{Identity: id, OSHostName: "wsl", Loopback: true, WSL: true, WSLProxy: f.launch})
	cleanup(t, h.CloseHostEntrance)
	screenPort := 0
	h.SetLANScreen(LANScreenConfig{Handler: screenOnly, SavePort: func(p int) error { screenPort = p; return nil }})
	setHostSettings(t, h, `{"@matomezu/network:lan-screen":true}`)
	f.started(t)
	waitHost(t, h, func(s HostStatus) bool { return s.Screen.Firewall == firewall.Absent })
	if err := h.SetFirewall(true); err != nil {
		t.Fatal(err)
	}
	var a proxyAsk
	select {
	case a = <-f.screenAsked:
	case <-time.After(5 * time.Second):
		t.Fatal("WSL did not ask the WSL proxy to listen for the screen")
	}
	if a.ListenScreen == nil || a.ListenScreen.Port != screenPort || a.ListenScreen.Advert != (peer.Advert{}) {
		t.Fatalf("screen ask = %+v (port %d)", a, screenPort)
	}
	s := waitHost(t, h, func(s HostStatus) bool { return s.Screen.WSLProxy == peer.WSLProxyRunning })
	if !s.Screen.Open || !slices.Equal(s.Screen.Addrs, []string{"192.0.2.1"}) || s.Open {
		t.Fatalf("screen = %+v", s)
	}
	select {
	case a := <-f.asked:
		t.Fatalf("asked for the host entrance while connect is off: %+v", a)
	default:
	}
	// WSLプロキシが流してくる接続にも、LAN の画面の入口が答える。証明書には Windows の番地も入る
	var seen *x509.Certificate
	listen := proxyListen{Secret: a.ListenScreen.Secret, Targets: a.ListenScreen.Targets}
	via := forwardAs(t, listen, "192.0.2.7:5555")
	c := lanClient(&seen)
	c.Transport.(*http.Transport).DialContext = func(ctx context.Context, network, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, network, via)
	}
	if code, body, _ := lanDo(t, c, "GET", "https://192.0.2.1:"+strconv.Itoa(screenPort)+"/", "", "", nil); code != 200 || body != "screen" {
		t.Fatalf("through the WSL proxy = %d %s", code, body)
	}
	if !slices.Contains(certIPs(seen), "192.0.2.1") {
		t.Errorf("the certificate does not name the Windows address: %v", certIPs(seen))
	}
	// つなぐが入のまま切れば、WSLプロキシは残して、LAN の画面の入口の分だけやめるよう頼む
	setHostSettings(t, h, `{"@matomezu/network:lan-screen":false,"@matomezu/network:connect-hosts":true,"@matomezu/base:user-name":"u"}`)
	select {
	case a := <-f.screenAsked:
		if !a.UnlistenScreen {
			t.Fatalf("ask after turning off = %+v", a)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("WSL did not ask the WSL proxy to stop listening for the screen")
	}
}

// stopLANScreen は、LAN の画面の入口を、閉じるのでなくひとりでに止まらせる
func stopLANScreen(h *Hub) {
	e := h.entrance.Load()
	e.mu.Lock()
	defer e.mu.Unlock()
	e.screen.ln.Close()
}

// waitLANScreenStopped は、窓 w に LAN の画面の入口が開いていない様子が届くのを待つ。
// 止まる前に頼んだ開け閉めは止まったあとで開き直すので、今の様子でなく窓への知らせを見る
func waitLANScreenStopped(t *testing.T, w *client) HostStatus {
	t.Helper()
	for deadline := time.After(5 * time.Second); ; {
		select {
		case ev := <-w.ch:
			var s HostStatus
			if ev.name == "host-status" && json.Unmarshal(ev.data, &s) == nil && !s.Screen.Open {
				return s
			}
		case <-deadline:
			t.Fatal("the window was not told the screen entrance stopped")
		}
	}
}

// LAN の画面の入口がひとりでに止まれば（閉じたのでなく）、開いていない様子（listen）にして窓に知らせる。設定を入れ直せば、同じポートで開き直す
func TestTheLANScreenTellsWhenItStops(t *testing.T) {
	t.Parallel()
	l := newLANScreenHost(t, nil, 0)
	setHostSettings(t, l.hub, `{"@matomezu/network:lan-screen":true}`)
	port := waitHost(t, l.hub, func(s HostStatus) bool { return s.Screen.Open }).Screen.Port
	w := l.hub.Join("")
	cleanup(t, func() { l.hub.Leave(w.conn) })
	stopLANScreen(l.hub)
	if s := waitLANScreenStopped(t, w); s.Screen.Failed != HostListen || s.Screen.Port != port || s.Screen.Addrs != nil {
		t.Fatalf("stopped = %+v", s.Screen)
	}
	setHostSettings(t, l.hub, `{"@matomezu/network:lan-screen":false}`)
	waitHost(t, l.hub, func(s HostStatus) bool { return !s.Screen.Open && s.Screen.Failed == "" })
	setHostSettings(t, l.hub, `{"@matomezu/network:lan-screen":true}`)
	if s := waitHost(t, l.hub, func(s HostStatus) bool { return s.Screen.Open }); s.Screen.Port != port || s.Screen.Failed != "" {
		t.Fatalf("opened again = %+v", s.Screen)
	}
}

// NAT の WSL で LAN の画面の入口がひとりでに止まれば、WSLプロキシにもそのポートで待つのをやめるよう頼む。規則の様子は残す
func TestTheWSLProxyStopsListeningWhenTheLANScreenStops(t *testing.T) {
	t.Parallel()
	f := newFakeWSLProxy()
	h := emptyHub(t)
	id, err := peer.LoadOrCreate(filepath.Join(t.TempDir(), "host.key"))
	if err != nil {
		t.Fatal(err)
	}
	h.SetBuild(Build{Version: "dev"})
	h.SetHostEntrance(HostConfig{Identity: id, OSHostName: "wsl", Loopback: true, WSL: true, WSLProxy: f.launch})
	cleanup(t, h.CloseHostEntrance)
	h.SetLANScreen(LANScreenConfig{Handler: screenOnly, SavePort: func(int) error { return nil }})
	setHostSettings(t, h, `{"@matomezu/network:lan-screen":true}`)
	f.started(t)
	waitHost(t, h, func(s HostStatus) bool { return s.Screen.Firewall == firewall.Absent })
	if err := h.SetFirewall(true); err != nil {
		t.Fatal(err)
	}
	waitHost(t, h, func(s HostStatus) bool { return s.Screen.WSLProxy == peer.WSLProxyRunning })
	<-f.screenAsked // 待つ頼み
	w := h.Join("")
	cleanup(t, func() { h.Leave(w.conn) })
	stopLANScreen(h)
	if s := waitLANScreenStopped(t, w); s.Screen.Failed != HostListen || s.Screen.WSLProxy != "" || s.Screen.Addrs != nil || s.Screen.Firewall != firewall.Allowed {
		t.Fatalf("stopped = %+v", s.Screen)
	}
	select {
	case a := <-f.screenAsked:
		if !a.UnlistenScreen {
			t.Fatalf("ask after the screen entrance stopped = %+v", a)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("WSL did not ask the WSL proxy to stop listening for the screen")
	}
}

// LAN の画面の入口の覚えたポートが使われているとき、利用者が選び直すと、ホストどうしの入口のでない空いている番号で開いてその番号を覚える。使われていなければ断る
func TestRepickingTheLANScreenPortOpensOnAFreeOne(t *testing.T) {
	t.Parallel()
	taken, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer taken.Close()
	kept := taken.Addr().(*net.TCPAddr).Port
	l := newLANScreenHost(t, nil, kept)
	if err := l.hub.RepickScreenPort(); err == nil {
		t.Fatal("repicked a port that is not taken")
	}
	setHostSettings(t, l.hub, `{"@matomezu/network:lan-screen":true}`)
	if s := waitHost(t, l.hub, func(s HostStatus) bool { return s.Screen.Failed != "" }); s.Screen.Failed != HostPortInUse || s.Screen.Port != kept {
		t.Fatalf("taken = %+v", s.Screen)
	}
	if err := l.hub.RepickScreenPort(); err != nil {
		t.Fatal(err)
	}
	s := waitHost(t, l.hub, func(s HostStatus) bool { return s.Screen.Open })
	if s.Screen.Port == kept || l.port != s.Screen.Port || s.Screen.Failed != "" || s.Screen.Port == s.Port {
		t.Fatalf("repicked = %+v, kept %d, saved %d", s.Screen, kept, l.port)
	}
	if code, _, _ := lanDo(t, lanClient(nil), "GET", "https://"+net.JoinHostPort("127.0.0.1", strconv.Itoa(s.Screen.Port))+"/", "", "", nil); code != 200 {
		t.Fatalf("the repicked entrance answered %d", code)
	}
	if err := l.hub.RepickScreenPort(); err == nil {
		t.Fatal("repicked an open entrance")
	}
}

// Windows: 選び直すと、画面のポートの規則を空いている番号へ付け替え（UAC 1 回）、そろったらその番号で開く。断られたらポートは変えない
func TestRepickingTheLANScreenPortMovesTheRule(t *testing.T) {
	t.Parallel()
	taken, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer taken.Close()
	kept := taken.Addr().(*net.TCPAddr).Port
	h := emptyHub(t)
	saved, screenPort := 0, kept
	f := newFakeFirewall()
	firewallHost(t, h, 0, &saved, f)
	h.SetLANScreen(LANScreenConfig{Handler: screenOnly, Port: kept, SavePort: func(p int) error { screenPort = p; return nil }})
	setHostSettings(t, h, `{"@matomezu/network:lan-screen":true}`)
	waitHost(t, h, func(s HostStatus) bool { return s.Screen.Firewall == firewall.Absent })
	if err := h.SetFirewall(true); err != nil {
		t.Fatal(err)
	}
	waitHost(t, h, func(s HostStatus) bool { return s.Screen.Failed == HostPortInUse })
	f.set(func(f *fakeFirewall) { f.refuse = true })
	if err := h.RepickScreenPort(); err != nil {
		t.Fatal(err)
	}
	if elevated, _ := f.count(); elevated != 2 || screenPort != kept || !f.allowed[kept] {
		t.Fatalf("refused: %d UAC, port %d, rules %v", elevated, screenPort, f.allowed)
	}
	f.set(func(f *fakeFirewall) { f.refuse = false })
	if err := h.RepickScreenPort(); err != nil {
		t.Fatal(err)
	}
	s := waitHost(t, h, func(s HostStatus) bool { return s.Screen.Open })
	if elevated, _ := f.count(); elevated != 3 || s.Screen.Port != screenPort || screenPort == kept || f.allowed[kept] || !f.allowed[screenPort] || !f.allowed[saved] || s.Screen.Firewall != firewall.Allowed {
		t.Fatalf("moved: %d UAC, %+v, port %d, rules %v", elevated, s.Screen, screenPort, f.allowed)
	}
}
