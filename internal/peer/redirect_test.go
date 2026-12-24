package peer

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// ホストどうしの頼みは、相手がほかの番地を指す答え（3xx）を返しても、その番地へは送らない。答えはそのまま呼び手に返る。
// 確かめる道は、こちらから張る接続と、相手が張ったリバース接続の 2 つ
func TestRequestsToAHostDoNotFollowRedirects(t *testing.T) {
	var hits atomic.Int32
	other := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { hits.Add(1) }))
	defer other.Close()
	a, b := newIdentity(t), newIdentity(t)
	redirecting := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		code := http.StatusFound
		if r.Method == http.MethodPost {
			code = http.StatusTemporaryRedirect
		}
		http.Redirect(w, r, other.URL+"/taken", code)
	})

	addr, accepted := reverseHost(t, b, Protocol, func(id string) bool { return id == a.HostID })
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	conn, err := DialReverse(ctx, a, b.HostID, Protocol, addr)
	if err != nil {
		t.Fatal(err)
	}
	go func() { _ = ServeReverse(ctx, conn, a, b.HostID, redirecting) }()
	reverse, _, err := ReverseClient(ctx, <-accepted, b, a.HostID, Protocol, 5*time.Second)
	if err != nil {
		t.Fatal(err)
	}

	for _, c := range []struct {
		name, url string
		client    *http.Client
	}{
		{"direct", serve(t, a, redirecting), Client(b, a.HostID, Protocol, 5*time.Second)},
		{"reverse", "https://reverse", reverse},
	} {
		for method, want := range map[string]int{http.MethodGet: http.StatusFound, http.MethodPost: http.StatusTemporaryRedirect} {
			hits.Store(0)
			var body io.Reader
			if method == http.MethodPost {
				body = strings.NewReader(`{"secret":true}`)
			}
			req, err := http.NewRequest(method, c.url+"/x", body)
			if err != nil {
				t.Fatal(err)
			}
			resp, err := c.client.Do(req)
			if err != nil {
				t.Errorf("%s %s: %v", c.name, method, err)
			} else {
				resp.Body.Close()
				if resp.StatusCode != want {
					t.Errorf("%s %s: answered %d, want the host's own answer %d", c.name, method, resp.StatusCode, want)
				}
			}
			if n := hits.Load(); n != 0 {
				t.Errorf("%s %s: another address got %d requests", c.name, method, n)
			}
		}
	}
}
