package server

import (
	"context"
	"crypto/ecdsa"
	"crypto/tls"
	"crypto/x509"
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
	crossesHosts(t)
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

// LAN の画面の入口は、画面の口・短いコードを打つ口・画面のファイルのほかは無い物として答える（AI の口は合言葉があっても通さない）。
// 宛先がこの常駐の名前でない頼み・ほかのサイトのページからの頼みは断る。短いコードで受けた cookie は Secure で、その cookie で画面の口を使える
func TestTheLANScreenPassesOnlyTheScreen(t *testing.T) {
	t.Parallel()
	crossesHosts(t)
	l := newLANScreenHost(t, nil, 0)
	setHostSettings(t, l.hub, `{"@matomezu/network:lan-screen":true}`)
	s := waitHost(t, l.hub, func(s HostStatus) bool { return s.Screen.Open })
	host := net.JoinHostPort("127.0.0.1", strconv.Itoa(s.Screen.Port))
	url := "https://" + host
	c := lanClient(nil)

	secret, _ := l.cookies.Redeem(l.cookies.NewCode(), Visit{})
	cookie := "matomezu-" + strconv.Itoa(s.Screen.Port) + "=" + secret
	for _, pattern := range l.routes.all {
		if l.routes.lan[pattern] {
			continue
		}
		method, path, found := strings.Cut(pattern, " ")
		if !found {
			method, path = "GET", pattern
		}
		path = strings.NewReplacer("{id}", "x", "{file}", "x", "{page}", "x", "{n}", "0").Replace(path)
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

	// 短いコードで cookie を受ける（Secure）
	w := l.hub.Join()
	code, _ := l.cookies.NewShortCode(CookieRoleUser)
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
