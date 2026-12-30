package server

import (
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/storage"
)

// checkForTest は鍵が画面 cookie の鍵か（合えば最後に使った時刻を更新し、しばらく経っていれば保存し直す）
func (p *ScreenCookies) checkForTest(secret string) bool {
	_, ok := p.find(secret, Visit{})
	return ok
}

// 画面からの入口は、画面 cookie を持たないブラウザ（cookie が無い・違う）には、どれも断る（reset-for-test などテストの用意の入口は対象外）
func TestScreenRoutesNeedTheScreenCookie(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	routes := []struct{ method, path, body string }{
		{"GET", "/api/data", ""},
		{"GET", "/api/events", ""},
		{"GET", "/api/plugins/a/ui.js", ""},
		{"GET", "/api/plugins/a/files/x.svg", ""},
		{"POST", "/api/perform", `{}`},
		{"POST", "/api/perform-bulks", `{}`},
		{"POST", "/api/view", `{}`},
		{"POST", "/api/warnings", `{}`},
		{"POST", "/api/log", `{}`},
		{"POST", "/api/ai-edit-tickets", `{}`},
		{"POST", "/api/screen/code", `{}`},
		{"GET", "/api/screen/browsers", ""},
		{"POST", "/api/screen/browsers/revoke", `{"id":""}`},
	}
	for _, r := range routes {
		for name, cookie := range map[string]string{"no cookie": "", "wrong key": strings.Split(testCookie(s.URL), "=")[0] + "=nope"} {
			if code, body := send(t, r.method, s.URL+r.path, r.body, map[string]string{"Cookie": cookie}); code != 403 || body != "cookie-required" {
				t.Errorf("%s %s (%s) = %d %q; want 403 cookie-required", r.method, r.path, name, code, body)
			}
		}
		if r.path == "/api/events" {
			continue // 画面 cookie があれば、つながったまま返らない（つながることは、ほかのテストが確かめている）
		}
		if code, _ := send(t, r.method, s.URL+r.path, r.body, nil); code == 403 {
			t.Errorf("%s %s with the screen cookie = 403", r.method, r.path)
		}
	}
	// 合言葉の入口は、画面 cookie と関係なく合言葉で通る
	if code, _ := get(t, s.URL+"/api/ping", "secret"); code != 200 {
		t.Errorf("ping = %d", code)
	}
}

// コードは 1 度だけ使え、期限が切れたら使えない。使うと鍵が cookie（HttpOnly・SameSite=Strict）に置かれ、その鍵で通る
func TestCookieCodeIsUsedOnceAndExpires(t *testing.T) {
	t.Parallel()
	p := NewScreenCookies(nil, nil)
	now := time.Date(2026, 11, 9, 0, 0, 0, 0, time.UTC)
	p.now = func() time.Time { return now }
	s := newServerWith(t, Options{Cookies: p})
	noRedirect := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	give := func(code string) *http.Response {
		res, err := noRedirect.Get(s.URL + "/cookie?code=" + url.QueryEscape(code))
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res
	}

	code := p.NewCode()
	res := give(code)
	if res.StatusCode != http.StatusSeeOther || res.Header.Get("Location") != "/" {
		t.Fatalf("cookie = %d %s", res.StatusCode, res.Header.Get("Location"))
	}
	if res.Header.Get("Cache-Control") != "no-store" || res.Header.Get("Referrer-Policy") != "no-referrer" {
		t.Errorf("headers = %v", res.Header)
	}
	cookies := res.Cookies()
	if len(cookies) != 1 || !cookies[0].HttpOnly || cookies[0].SameSite != http.SameSiteStrictMode || cookies[0].MaxAge <= 0 || cookies[0].Path != "/" {
		t.Fatalf("cookies = %+v", cookies)
	}
	if !strings.HasPrefix(cookies[0].Name, "matomezu-") || strings.Contains(p.keys[len(p.keys)-1].Hash, cookies[0].Value) {
		t.Errorf("cookie name %q, or the key is kept as it is", cookies[0].Name)
	}
	if code, _ := send(t, "GET", s.URL+"/api/data", "", map[string]string{"Cookie": cookies[0].Name + "=" + cookies[0].Value}); code != 200 {
		t.Errorf("data with the new key = %d", code)
	}
	if got := give(code).StatusCode; got != 403 {
		t.Errorf("a used code = %d", got)
	}
	old := p.NewCode()
	now = now.Add(cookieCodeTTL + time.Second)
	if got := give(old).StatusCode; got != 403 {
		t.Errorf("an expired code = %d", got)
	}
	if got := give("").StatusCode; got != 403 {
		t.Errorf("no code = %d", got)
	}
}

// show がブラウザを開くとき、コードはブラウザの URL にだけ載り、どの呼び出しの結果にも載らない（開けなかったときのコードは使えなくなる）
func TestCookieCodeIsOnlyInTheBrowserURL(t *testing.T) {
	t.Parallel()
	var opened []string
	var failing bool
	p := NewScreenCookies(nil, nil)
	s := newServerWith(t, Options{URL: "http://screen/", Wait: 20 * time.Millisecond, Cookies: p, Open: func(u string) error {
		opened = append(opened, u)
		if failing {
			return http.ErrNotSupported
		}
		return nil
	}})
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	auth := showingAI(t, s.URL)
	for _, c := range []struct{ name, path, body string }{{"show", "/api/ai/show", `{"book":"b1"}`}, {"open", "/api/open", ``}} {
		for _, fail := range []bool{false, true} {
			failing = fail
			opened = nil
			_, body := send(t, "POST", s.URL+c.path, c.body, auth)
			if len(opened) != 1 || !strings.HasPrefix(opened[0], "http://screen/cookie?code=") {
				t.Fatalf("%s (fail %v): opened = %v", c.name, fail, opened)
			}
			code := strings.TrimPrefix(opened[0], "http://screen/cookie?code=")
			if strings.Contains(body, code) {
				t.Errorf("%s (fail %v): the reply has the code: %s", c.name, fail, body)
			}
			if _, valid := p.Redeem(code, "", Visit{}); valid == fail {
				t.Errorf("%s (fail %v): the code is valid = %v", c.name, fail, valid)
			}
		}
	}
	// 合言葉が無ければ開かせない
	opened = nil
	if code, _ := send(t, "POST", s.URL+"/api/open", "", map[string]string{"Authorization": "Bearer nope"}); code != 401 || len(opened) != 0 {
		t.Errorf("open without the token = %d, opened %v", code, opened)
	}
}

// 常駐が起こし直されても、保存した鍵のハッシュで通る。鍵は最後に使った順に maxCookieKeys の件数まで
func TestCookieKeysSurviveARestartAndAreLimited(t *testing.T) {
	t.Parallel()
	var saved []CookieKey
	p := NewScreenCookies(nil, func(ks []CookieKey) error { saved = ks; return nil })
	now := time.Date(2026, 11, 9, 0, 0, 0, 0, time.UTC)
	p.now = func() time.Time { return now }
	first, _ := p.Redeem(p.NewCode(), "", Visit{})
	if len(saved) != 1 || strings.Contains(saved[0].Hash, first) {
		t.Fatalf("saved = %+v", saved)
	}
	again := NewScreenCookies(saved, nil)
	if !again.checkForTest(first) || again.checkForTest("other") || again.checkForTest("") {
		t.Error("the restarted cookies does not know the key")
	}
	for range maxCookieKeys[CookieRoleUser] {
		now = now.Add(time.Minute)
		p.Redeem(p.NewCode(), "", Visit{})
	}
	if len(saved) != maxCookieKeys[CookieRoleUser] {
		t.Fatalf("keys = %d; want %d", len(saved), maxCookieKeys[CookieRoleUser])
	}
	if p.checkForTest(first) {
		t.Error("the oldest key is kept")
	}
	// 使うと最後に使った時刻が新しくなり、残る
	kept, _ := p.Redeem(p.NewCode(), "", Visit{})
	for range maxCookieKeys[CookieRoleUser] - 1 {
		now = now.Add(time.Minute)
		p.checkForTest(kept)
		p.Redeem(p.NewCode(), "", Visit{})
	}
	if !p.checkForTest(kept) {
		t.Error("a key in use was dropped")
	}
}

// 画面 cookie を持たない画面を開くだけ（画面のファイルは配る。データは配らない）
func TestScreenFilesNeedNoCookie(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	res, err := http.Get(s.URL + "/")
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != 200 {
		t.Errorf("/ = %d", res.StatusCode)
	}
}

// 画面コード: 画面が出し、画面 cookie の無いブラウザが打って鍵を受ける。1 度だけ・期限・出し直すと前の物は消える。
// 打ち間違いは打った者を問わずコードごとに数え、browserCodeTries 回でコードが消える（正しいコードでも受けない）
func TestBrowserCodeGivesACookie(t *testing.T) {
	t.Parallel()
	p := NewScreenCookies(nil, nil)
	now := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	p.now = func() time.Time { return now }
	s := newServerWith(t, Options{Cookies: p})
	issue := func() string {
		t.Helper()
		code, body := send(t, "POST", s.URL+"/api/screen/code", `{}`, nil)
		var out struct {
			Code   string    `json:"code"`
			Expiry time.Time `json:"expiry"`
		}
		if code != 200 || json.Unmarshal([]byte(body), &out) != nil || len(out.Code) != browserCodeDigits || !out.Expiry.Equal(now.Add(cookieCodeTTL)) {
			t.Fatalf("code = %d %s", code, body)
		}
		return out.Code
	}
	redeem := func(code string) (bool, []*http.Cookie) {
		t.Helper()
		req, _ := http.NewRequest("POST", s.URL+"/cookie/code", strings.NewReader(`{"code":"`+code+`"}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15")
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var out struct {
			OK bool `json:"ok"`
		}
		if err := json.NewDecoder(res.Body).Decode(&out); err != nil || res.StatusCode != 200 || res.Header.Get("Cache-Control") != "no-store" {
			t.Fatalf("redeem = %d %v", res.StatusCode, err)
		}
		return out.OK, res.Cookies()
	}
	wrong := func(code string) string {
		if code == "000000" {
			return "000001"
		}
		return "000000"
	}

	code := issue()
	ok, cookies := redeem(code[:3] + " " + code[3:]) // 間の空白は読み飛ばす
	if !ok || len(cookies) != 1 || !cookies[0].HttpOnly || cookies[0].Secure || cookies[0].SameSite != http.SameSiteStrictMode {
		t.Fatalf("redeem = %v %+v", ok, cookies)
	}
	if code, _ := send(t, "GET", s.URL+"/api/data", "", map[string]string{"Cookie": cookies[0].Name + "=" + cookies[0].Value}); code != 200 {
		t.Errorf("data with the new key = %d", code)
	}
	if ok, _ := redeem(code); ok {
		t.Error("a used short code is taken again")
	}
	// 出し直すと前のコードは消える
	first := issue()
	second := issue()
	if ok, _ := redeem(first); ok && first != second {
		t.Error("the short code before the last one is taken")
	}
	// 打ち間違いが上限に届くと、正しいコードも受けない
	code = issue()
	for range browserCodeTries - 1 {
		if ok, _ := redeem(wrong(code)); ok {
			t.Fatal("a wrong code is taken")
		}
	}
	if ok, _ := redeem(code); !ok {
		t.Error("the code is not taken after fewer misses than the limit")
	}
	code = issue()
	for range browserCodeTries {
		redeem(wrong(code))
	}
	if ok, _ := redeem(code); ok {
		t.Error("the code is taken after the misses reached the limit")
	}
	// 期限が切れたら受けない
	code = issue()
	now = now.Add(cookieCodeTTL + time.Second)
	if ok, _ := redeem(code); ok {
		t.Error("an expired short code is taken")
	}
	// ほかのサイトのページからは打てない
	if c, _ := send(t, "POST", s.URL+"/cookie/code", `{"code":"123456"}`, map[string]string{"Origin": "http://evil.example", "Cookie": ""}); c != 403 {
		t.Errorf("a short code from another site = %d", c)
	}
}

// 使っているブラウザの一覧: コードを受けたブラウザの名前（User-Agent から）と、頼んだブラウザ自身の印。取り消すと、その鍵の頼みは断られ、つないでいる知らせも切れる
func TestBrowsersAreListedAndRevoked(t *testing.T) {
	t.Parallel()
	p := NewScreenCookies(nil, nil)
	s := newServerWith(t, Options{Cookies: p, Keep: 20 * time.Millisecond})
	other, _ := p.Redeem(p.NewCode(), "", Visit{Browser: "Safari", OS: "Mac", From: "192.168.11.30"})
	name := strings.Split(testCookie(s.URL), "=")[0]
	code, body := send(t, "GET", s.URL+"/api/screen/browsers", "", nil)
	var list struct {
		Browsers []ScreenBrowser `json:"browsers"`
	}
	if code != 200 || json.Unmarshal([]byte(body), &list) != nil || len(list.Browsers) != 2 {
		t.Fatalf("browsers = %d %s", code, body)
	}
	var mac ScreenBrowser
	current := 0
	for _, b := range list.Browsers {
		if b.Current {
			current++
		}
		if b.Browser == "Safari" {
			mac = b
		}
		if len(b.ID) != browserIDLen || b.Role != CookieRoleUser {
			t.Errorf("browser = %+v", b)
		}
	}
	if current != 1 || mac.OS != "Mac" || mac.From != "192.168.11.30" || mac.Current || strings.Contains(body, hashOf(other)) {
		t.Fatalf("browsers = %s", body)
	}
	// 取り消す前につないだ知らせは、取り消すと切れる
	req, _ := http.NewRequest("GET", s.URL+"/api/events", nil)
	req.Header.Set("Cookie", name+"="+other)
	res, err := http.DefaultClient.Do(req)
	if err != nil || res.StatusCode != 200 {
		t.Fatalf("events = %v %v", res, err)
	}
	ended := make(chan struct{})
	go func() {
		_, _ = io.Copy(io.Discard, res.Body)
		close(ended)
	}()
	if code, body := send(t, "POST", s.URL+"/api/screen/browsers/revoke", `{"id":"`+mac.ID+`"}`, nil); code != 200 || !strings.Contains(body, `"ok":true`) {
		t.Fatalf("revoke = %d %s", code, body)
	}
	select {
	case <-ended:
	case <-time.After(5 * time.Second):
		t.Fatal("the events of a revoked key go on")
	}
	res.Body.Close()
	if code, _ := send(t, "GET", s.URL+"/api/data", "", map[string]string{"Cookie": name + "=" + other}); code != 403 {
		t.Errorf("data with a revoked key = %d", code)
	}
	if code, body := send(t, "POST", s.URL+"/api/screen/browsers/revoke", `{"id":"`+mac.ID+`"}`, nil); code != 200 || !strings.Contains(body, `"ok":false`) {
		t.Errorf("revoke again = %d %s", code, body)
	}
}

// User-Agent からブラウザと OS の名前を決める
// 名前を覚える前に作った鍵は、画面の口で使われたときにそのブラウザの名前を覚えて保存し直す。覚えた名前と開いた所は、ほかのブラウザで使っても変えない
func TestAnUnnamedKeyTakesTheNameOfTheBrowserUsingIt(t *testing.T) {
	t.Parallel()
	var saved []CookieKey
	p := NewScreenCookies([]CookieKey{{Hash: hashOf("old"), Used: time.Now(), Role: CookieRoleUser}}, func(ks []CookieKey) error { saved = ks; return nil })
	s := newServerWith(t, Options{Cookies: p})
	name := strings.Split(testCookie(s.URL), "=")[0]
	use := func(ua string) {
		t.Helper()
		req, _ := http.NewRequest("GET", s.URL+"/api/screen/browsers", nil)
		req.Header.Set("Cookie", name+"=old")
		req.Header.Set("Origin", s.URL)
		req.Header.Set("User-Agent", ua)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != 200 {
			t.Fatalf("browsers = %d", res.StatusCode)
		}
	}
	old := func() CookieKey {
		for _, k := range saved {
			if k.Hash == hashOf("old") {
				return k
			}
		}
		return CookieKey{}
	}
	use("curl/8.0")
	if saved != nil && old().Browser != "" {
		t.Fatalf("saved a name from curl: %+v", saved)
	}
	use("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0")
	if k := old(); k.Browser != "Edge" || k.OS != "Windows" || k.From != "" {
		t.Fatalf("saved = %+v", saved)
	}
	use("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15")
	for _, b := range p.Browsers("old") {
		if b.Current && b.Browser != "Edge" {
			t.Fatalf("the name changed to %q", b.Browser)
		}
	}
}

func TestUserAgentNames(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ ua, browser, os string }{
		{"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "Chrome", "Windows"},
		{"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0", "Edge", "Windows"},
		{"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", "Safari", "Mac"},
		{"Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:131.0) Gecko/20100101 Firefox/131.0", "Firefox", "Mac"},
		{"Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1", "Chrome", "iPhone"},
		{"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "Chrome", "Linux"},
		{"curl/8.0", "", ""},
	} {
		if b, o := userAgentOf(c.ua); b != c.browser || o != c.os {
			t.Errorf("%s = %q %q; want %q %q", c.ua, b, o, c.browser, c.os)
		}
	}
}

// 窓の id を名指す頼み（中身を持つ物・見ているもの・warning・ログ・アクション・読み直し）は、その窓をつないだブラウザからだけ受け、ほかのブラウザからは知らない窓と同じに断る
func TestAWindowIsNamedOnlyByTheBrowserThatOpenedIt(t *testing.T) {
	t.Parallel()
	p := NewScreenCookies(nil, nil)
	store, err := storage.OpenSQLite(filepath.Join(t.TempDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { store.Close() })
	s, hub := newServerOn(t, Options{Cookies: p}, store)
	other, _ := p.Redeem(p.NewCode(), "", Visit{})
	name := strings.Split(testCookie(s.URL), "=")[0]
	mine := hub.Join(hashOf(strings.SplitN(testCookie(s.URL), "=", 2)[1]))
	cleanup(t, func() { hub.Leave(mine.conn) })
	theirs := map[string]string{"Cookie": name + "=" + other}
	for _, c := range []struct{ method, path, body string }{
		{"POST", "/api/hold", `{"client":"` + mine.id + `","entries":[]}`},
		{"POST", "/api/view", `{"client":"` + mine.id + `","view":{},"focused":true}`},
		{"POST", "/api/warnings", `{"client":"` + mine.id + `","warnings":[]}`},
		{"POST", "/api/log", `{"client":"` + mine.id + `","lines":[]}`},
		{"POST", "/api/perform", `{"client":"` + mine.id + `","seq":1,"actions":[{"action":"@matomezu/base:settings-set","args":{}}]}`},
		{"GET", "/api/data?client=" + mine.id, ""},
	} {
		if code, body := send(t, c.method, s.URL+c.path, c.body, theirs); code != 404 || !strings.Contains(body, "unknown client") {
			t.Errorf("%s %s from another browser = %d %s", c.method, c.path, code, body)
		}
	}
	if code, body := send(t, "POST", s.URL+"/api/hold", `{"client":"`+mine.id+`","entries":[]}`, nil); code != 200 {
		t.Errorf("hold from its own browser = %d %s", code, body)
	}
}

// 同じブラウザでもう一度 open しても、先に開いた窓から編集と読み込みができる
func TestCookieOpenKeepsWindow(t *testing.T) {
	t.Parallel()
	p := NewScreenCookies(nil, nil)
	store, err := storage.OpenSQLite(filepath.Join(t.TempDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { store.Close() })
	s, hub := newServerOn(t, Options{Cookies: p}, store)
	cookie := testCookie(s.URL)
	mine := hub.Join(hashOf(strings.SplitN(cookie, "=", 2)[1]))
	cleanup(t, func() { hub.Leave(mine.conn) })
	code := p.NewCode()
	client := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	for _, want := range []int{http.StatusSeeOther, http.StatusForbidden} {
		req, err := http.NewRequest("GET", s.URL+"/cookie?code="+code, nil)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Cookie", cookie)
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != want {
			t.Errorf("open = %d, want %d", res.StatusCode, want)
		}
		for _, c := range res.Cookies() {
			cookie = c.Name + "=" + c.Value
		}
	}
	if n := len(p.Browsers("")); n != 1 {
		t.Errorf("browsers = %d", n)
	}
	headers := map[string]string{"Cookie": cookie}
	if status, body := send(t, "POST", s.URL+"/api/perform", `{"client":"`+mine.id+`","seq":1,"actions":[{"action":"@matomezu/base:book-create","args":{"title":"F"}}]}`, headers); status != 200 || !strings.Contains(body, `"ok":true`) {
		t.Errorf("perform = %d %s", status, body)
	}
	if status, body := send(t, "POST", s.URL+"/api/hold", `{"client":"`+mine.id+`","entries":[]}`, headers); status != 200 {
		t.Errorf("hold = %d %s", status, body)
	}
}

// open は別の役の鍵や取り消した鍵を使い回さず、新しい利用者の鍵を渡す
func TestCookieOpenReplacesOtherKeys(t *testing.T) {
	t.Parallel()
	p := NewScreenCookies(nil, nil)
	code, _ := p.NewBrowserCode()
	visitor, _ := p.RedeemBrowserCode(code, Visit{})
	draw, _, _ := p.RedeemDraw(p.NewDrawCode("page"))
	revoked, _ := p.Redeem(p.NewCode(), "", Visit{})
	p.Revoke(hashOf(revoked)[:browserIDLen])
	for name, current := range map[string]string{"visitor": visitor, "draw": draw, "pane": p.NewPane(), "revoked": revoked} {
		secret, ok := p.Redeem(p.NewCode(), current, Visit{})
		key, found := p.find(secret, Visit{})
		if !ok || secret == current || !found || key.Role != CookieRoleUser {
			t.Errorf("open with %s did not issue a new user key", name)
		}
	}
}
