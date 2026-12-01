package server

import (
	"encoding/json"
	"os"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"
)

// ビジターにも開く口は、何も書かず窓の様子にも関わらない読み取りの口だけ。ほかの画面の口は、ビジターの画面 cookie では visitor-refused で断る
// （口は server.go の登録から読むので、口を足したら、ここに書き足さなくても確かめられる）
func TestVisitorsUseOnlyTheRoutesOpenToThem(t *testing.T) {
	t.Parallel()
	src, err := os.ReadFile("server.go")
	if err != nil {
		t.Fatal(err)
	}
	p := NewScreenCookies(nil, nil)
	s := newServerWith(t, Options{Cookies: p})
	code, _ := p.NewBrowserCode(CookieRoleVisitor)
	secret, ok := p.RedeemBrowserCode(code, Visit{})
	if !ok {
		t.Fatal("the visitor's code is not taken")
	}
	visitor := map[string]string{"Cookie": strings.Split(testCookie(s.URL), "=")[0] + "=" + secret}
	var open []string
	placeholder := regexp.MustCompile(`\{[a-z]+\}`)
	for _, m := range regexp.MustCompile(`mux\.Handle\("(GET|POST) (/api/[^"]+)", o\.(screen|screenForVisitors)\(`).FindAllStringSubmatch(string(src), -1) {
		method, path, wrap := m[1], placeholder.ReplaceAllString(m[2], "x"), m[3]
		body := ""
		if method == "POST" {
			body = `{}`
		}
		if wrap == "screenForVisitors" {
			open = append(open, m[1]+" "+m[2])
			if path == "/api/events" {
				continue // つながったまま返らない（つながることは TestAVisitorWindowIsNotAWindow が確かめる）
			}
			if code, body := send(t, method, s.URL+path, body, visitor); code == 403 {
				t.Errorf("%s %s for a visitor = 403 %s", method, path, body)
			}
			continue
		}
		headers := visitor
		if path == "/api/assets" {
			headers = map[string]string{"Cookie": visitor["Cookie"], "Content-Type": octetStream}
		}
		if code, body := send(t, method, s.URL+path, body, headers); code != 403 || body != "visitor-refused" {
			t.Errorf("%s %s for a visitor = %d %q; want 403 visitor-refused", method, path, code, body)
		}
	}
	slices.Sort(open)
	want := []string{"GET /api/assets/{id}", "GET /api/data", "GET /api/events", "GET /api/plugins/{n}/{file}", "GET /api/search", "POST /api/asset-pages", "POST /api/hold", "POST /api/page-users"}
	if !slices.Equal(open, want) {
		t.Errorf("routes open to visitors = %v; want %v", open, want)
	}
}

// ビジターの窓は窓に数えない: hello で役を知らせ、全部のつながりへの知らせは届くが、承認待ちの AI 間メッセージは届かず、AI の view・show の先にも、窓の数にもならない
func TestAVisitorWindowIsNotAWindow(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	v := h.JoinVisitor("k")
	cleanup(t, func() { h.Leave(v) })
	if e := <-v.ch; e.name != "hello" || !strings.Contains(string(e.data), `"role":"visitor"`) {
		t.Fatalf("hello = %s %s", e.name, e.data)
	}
	h.mu.Lock()
	if h.window() != nil || h.latestPending() || len(h.clients) != 0 {
		t.Error("a visitor window is a window for the AI's view and show")
	}
	h.mu.Unlock()
	if !h.noWindow(time.Now().Add(time.Hour)) {
		t.Error("a visitor window is counted as a window")
	}
	h.mu.Lock()
	h.tellPendingHeld()
	h.broadcast("touched", map[string]any{})
	h.mu.Unlock()
	if e := <-v.ch; e.name != "touched" {
		t.Errorf("a visitor window got %s", e.name)
	}
}

// 画面コードは、頼んだ役（書かなければ利用者の役）の鍵を渡す。知らない役は出さない。鍵の上限は役ごと
func TestTheBrowserCodeCarriesTheRole(t *testing.T) {
	t.Parallel()
	p := NewScreenCookies(nil, nil)
	s := newServerWith(t, Options{Cookies: p})
	if code, body := send(t, "POST", s.URL+"/api/screen/code", `{"role":"admin"}`, nil); code != 400 {
		t.Errorf("an unknown role = %d %s", code, body)
	}
	for _, role := range []CookieRole{CookieRoleVisitor, CookieRoleUser} {
		body := `{"role":"` + string(role) + `"}`
		if role == CookieRoleUser {
			body = `{}`
		}
		code, got := send(t, "POST", s.URL+"/api/screen/code", body, nil)
		var out struct {
			Code string `json:"code"`
		}
		if code != 200 || json.Unmarshal([]byte(got), &out) != nil {
			t.Fatalf("code for %s = %d %s", role, code, got)
		}
		secret, ok := p.RedeemBrowserCode(out.Code, Visit{})
		if k, found := p.find(secret, Visit{}); !ok || !found || k.Role != role {
			t.Errorf("the key of a code for %s = %+v", role, k)
		}
	}
	if maxCookieKeys[CookieRoleVisitor] != 100 || maxCookieKeys[CookieRoleUser] != 20 {
		t.Errorf("max keys = %v", maxCookieKeys)
	}
}
