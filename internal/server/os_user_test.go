package server

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"runtime"
	"testing"
)

// 持ち主の表から、つないだ側の行だけを見て決める
func TestSameUserInTable(t *testing.T) {
	t.Parallel()
	if runtime.GOARCH == "s390x" {
		t.Skip("the rows below are written by a little-endian machine")
	}
	client, server := netip.MustParseAddrPort("127.0.0.1:39898"), netip.MustParseAddrPort("127.0.0.1:47831")
	const (
		head     = "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n"
		mid      = " 00000000:00000000 00:00000000 00000000 "
		up       = "   1: 0100007F:9BDA 0100007F:BAD7 01" + mid
		gone     = "   1: 0100007F:9BDA 0100007F:BAD7 05" + mid
		mapped   = "   1: 0000000000000000FFFF00000100007F:9BDA 0000000000000000FFFF00000100007F:BAD7 01" + mid
		serverUp = "   2: 0100007F:BAD7 0100007F:9BDA 01" + mid
	)
	for _, c := range []struct {
		name, rows  string
		linux, onWS error
	}{
		{"mine", up + "1000 0 77 1\n", nil, nil},
		{"mine over an IPv6 socket", mapped + "1000 0 77 1\n", nil, nil},
		{"another user", up + "1001 0 77 1\n", errOtherOSUser, errOtherOSUser},
		{"another user over an IPv6 socket", mapped + "1001 0 77 1\n", errOtherOSUser, errOtherOSUser},
		{"root (the relay from Windows on WSL)", up + "0 0 77 1\n", errOtherOSUser, nil},
		{"another user who closed only the sending side", gone + "1001 0 77 1\n", errOtherOSUser, errOtherOSUser},
		{"closed by its program", gone + "0 0 0 3\n", errUnknownOSUser, nil},
		{"only the server's end", serverUp + "1000 0 78 1\n", errUnknownOSUser, nil},
		{"no row", "", errUnknownOSUser, nil},
	} {
		for onWSL, want := range map[bool]error{false: c.linux, true: c.onWS} {
			if err := sameUserInTable(head+c.rows, client, server, 1000, onWSL); !errors.Is(err, want) {
				t.Errorf("%s (WSL %v) = %v, want %v", c.name, onWSL, err, want)
			}
		}
	}
}

// lsof の出力では、つないだ側の端だけを数える（常駐の側の端は、だれがつないでも自分の物）
func TestInLsof(t *testing.T) {
	t.Parallel()
	client, server := netip.MustParseAddrPort("127.0.0.1:49400"), netip.MustParseAddrPort("127.0.0.1:49399")
	const mine = "p9111\nf4\nn127.0.0.1:49399->127.0.0.1:49400\n"
	if inLsof(mine, client, server) {
		t.Error("took the server's end for the client")
	}
	if !inLsof(mine+"p9112\nf3\nn127.0.0.1:49400->127.0.0.1:49399\n", client, server) {
		t.Error("did not find the client's end")
	}
}

// 本物のつなぎの持ち主を、この OS から読める
func TestSameOSUserReadsARealConnection(t *testing.T) {
	t.Parallel()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	c, err := net.Dial("tcp", l.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	client, server := netip.MustParseAddrPort(c.LocalAddr().String()), netip.MustParseAddrPort(l.Addr().String())
	check := SameOSUser(false)
	if err := check(t.Context(), client, server); err != nil {
		t.Errorf("my own connection = %v", err)
	}
	if runtime.GOOS == "windows" {
		return // 確かめない
	}
	if err := check(t.Context(), server, client); err == nil {
		t.Error("took a connection that is not there")
	}
}

// 別の OS 利用者からの頼みは断り、コードは残る（そのあと本人が使える）。確かめを渡さなければ断る
func TestTheCookieCodesAreOnlyForTheSameOSUser(t *testing.T) {
	t.Parallel()
	var answer error
	p := NewScreenCookies(nil, nil)
	s := newServerWith(t, Options{Cookies: p, SameOSUser: func(context.Context, netip.AddrPort, netip.AddrPort) error { return answer }})
	browser := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	status := func(url string) int {
		res, err := browser.Get(url)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res.StatusCode
	}
	for path, code := range map[string]string{"/cookie": p.NewCode(), "/draw": p.NewDrawCode("shot")} {
		for _, answer = range []error{errOtherOSUser, errUnknownOSUser} {
			if got := status(s.URL + path + "?code=" + code); got != http.StatusForbidden {
				t.Errorf("%s with %v = %d, want 403", path, answer, got)
			}
		}
		answer = nil
		if got := status(s.URL + path + "?code=" + code); got != http.StatusSeeOther {
			t.Errorf("%s for the same user after a refusal = %d, want 303", path, got)
		}
	}
	w := httptest.NewRecorder()
	Options{}.fromSameOSUser(func(http.ResponseWriter, *http.Request) { t.Error("let it through with no check") }).
		ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/cookie", nil))
	if w.Code != http.StatusForbidden {
		t.Errorf("with no check = %d, want 403", w.Code)
	}
}
