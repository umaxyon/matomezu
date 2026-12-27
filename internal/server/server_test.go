package server

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/storage"
)

// bookBatch は、ブックの本文 body（並びにページとバインダの中身ごと持つ形）を分けて、置き場所 store の書庫ホームに入れて置く書き込み
func bookBatch(t *testing.T, store storage.Storage, body string) storage.Batch {
	t.Helper()
	split, ok := storage.SplitBook(json.RawMessage(body), map[string]bool{})
	if !ok {
		t.Fatalf("the book cannot be split: %s", body)
	}
	var b storage.Batch
	// ブックは、置いてある書庫ホームの並びの末尾に入れる
	folders, err := store.Folders()
	if err != nil {
		t.Fatal(err)
	}
	book := split.Folders[0].ID
	for _, f := range folders {
		if f.ID != storage.HomeID {
			continue
		}
		var home map[string]any
		if err := json.Unmarshal(f.Body, &home); err != nil {
			t.Fatal(err)
		}
		home["lineup"] = append(home["lineup"].([]any), map[string]string{"kind": "book", "id": book})
		raw, err := json.Marshal(home)
		if err != nil {
			t.Fatal(err)
		}
		b.Folders = append(b.Folders, storage.RowWrite{ID: f.ID, Body: raw, Base: f.Version})
		b.Entries = append(b.Entries, storage.EntryPut{ID: book, Folder: f.ID})
	}
	for _, p := range split.Pages {
		b.Pages = append(b.Pages, storage.RowWrite{ID: p.ID, Body: p.Body})
	}
	for _, f := range split.Folders {
		b.Folders = append(b.Folders, storage.RowWrite{ID: f.ID, Body: f.Body})
	}
	for _, id := range slices.Sorted(maps.Keys(split.Entries)) {
		b.Entries = append(b.Entries, storage.EntryPut{ID: id, Folder: split.Entries[id]})
	}
	return b
}

// putBook は、置き場所 store にブックの本文 body を置く（Hub を作る前の用意）
func putBook(t *testing.T, store storage.Storage, body string) {
	t.Helper()
	if err := store.Apply(bookBatch(t, store, body)); err != nil {
		t.Fatal(err)
	}
}

// cleanup は t.Cleanup と同じく、テストの終わりに f を行う。行ったら f を放す
// （testing は並べるテストの *testing.T を全部の並べるテストが済むまで持ち、t.Cleanup に渡した関数も放さないので、f の掴む常駐や置き場所がそのあいだ残る）
func cleanup(t *testing.T, f func()) {
	t.Cleanup(func() {
		f()
		f = nil
	})
}

// serial は、ほかのテストと並べないテストの印。何もしない。why に並べない訳を書く（test/rules が、Test 関数の最初の文が t.Parallel() か serial かを見張る）
func serial(_ *testing.T, why string) {}

func newServer(t *testing.T, stop func()) *httptest.Server {
	return newServerWith(t, Options{Stop: stop})
}

// newServerWith は、o に画面のファイル・合言葉・版・状態を足した常駐
func newServerWith(t *testing.T, o Options) *httptest.Server {
	store, err := storage.OpenSQLite(filepath.Join(t.TempDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { store.Close() })
	s, _ := newServerOn(t, o, store)
	return s
}

// newServerOn は、newServerWith と同じ常駐を、置き場所 store の状態で作る（その Hub も返す）
func newServerOn(t *testing.T, o Options, store storage.Storage) (*httptest.Server, *Hub) {
	web := fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><head></head>top")},
		"app.js":     {Data: []byte("js")},
	}
	eng := testEngine(t)
	hub, err := NewHub(store, eng)
	if err != nil {
		t.Fatal(err)
	}
	hub.SetTempDir(t.TempDir())
	o.Web, o.Token, o.Version, o.Hub = web, "secret", "v1", hub
	if o.Cookies == nil {
		o.Cookies = NewScreenCookies(nil, nil)
	}
	if o.SameOSUser == nil {
		o.SameOSUser = SameOSUser(false)
	}
	s := httptest.NewUnstartedServer(withRoutesForTest(Handler(o), o))
	s.Config.RegisterOnShutdown(hub.CloseAll)
	s.Start()
	testHubs.Store(s.URL, hub)
	cleanup(t, func() { testHubs.Delete(s.URL) })
	cookieTestBrowser(t, s, o.Cookies)
	cleanup(t, hub.CloseAll)
	cleanup(t, s.Close)
	return s, hub
}

func get(t *testing.T, url, token string) (int, string) {
	t.Helper()
	req, _ := http.NewRequest(http.MethodGet, url, nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	return res.StatusCode, string(b)
}

func TestServesScreen(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	if code, body := get(t, s.URL+"/", ""); code != 200 || !strings.HasSuffix(body, "</head>top") {
		t.Fatalf("/ = %d %q", code, body)
	}
	if code, body := get(t, s.URL+"/app.js", ""); code != 200 || body != "js" {
		t.Fatalf("/app.js = %d %q", code, body)
	}
	if code, _ := get(t, s.URL+"/nope.js", ""); code != 404 {
		t.Fatalf("/nope.js = %d", code)
	}
	if code, _ := get(t, s.URL+"/api/nope", "secret"); code != 404 {
		t.Fatalf("/api/nope = %d", code)
	}
}

func TestPingNeedsToken(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	for _, token := range []string{"", "wrong"} {
		if code, _ := get(t, s.URL+"/api/ping", token); code != 401 {
			t.Fatalf("ping with %q = %d; want 401", token, code)
		}
	}
	if code, body := get(t, s.URL+"/api/ping", "secret"); code != 200 || body == "" {
		t.Fatalf("ping = %d %q", code, body)
	}
}

func TestStopNeedsTokenAndPost(t *testing.T) {
	t.Parallel()
	stopped := make(chan struct{}, 1)
	s := newServer(t, func() { stopped <- struct{}{} })
	post := func(token string) int {
		req, _ := http.NewRequest(http.MethodPost, s.URL+"/api/stop", nil)
		req.Header.Set("Authorization", "Bearer "+token)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res.StatusCode
	}
	if code := post("wrong"); code != 401 {
		t.Fatalf("stop with a wrong token = %d", code)
	}
	if code, _ := get(t, s.URL+"/api/stop", "secret"); code == 200 {
		t.Fatalf("GET stop = %d; want a refusal", code)
	}
	if code := post("secret"); code != 200 {
		t.Fatalf("stop = %d", code)
	}
	<-stopped
}

// cookieTestBrowser は、テストの常駐 s に画面 cookie を持つブラウザを 1 つ作る。画面からの頼みは、この鍵が要る（send と listen は、この鍵を cookie に付ける）
func cookieTestBrowser(t *testing.T, s *httptest.Server, p *ScreenCookies) {
	t.Helper()
	secret, _ := p.Redeem(p.NewCode(), Visit{})
	_, port, _ := net.SplitHostPort(strings.TrimPrefix(s.URL, "http://"))
	testCookies.Store(s.URL, "matomezu-"+port+"="+secret)
	cleanup(t, func() { testCookies.Delete(s.URL) })
}

// testCookies は、テストの常駐の URL ごとの、画面 cookie を持つブラウザの cookie
var testCookies sync.Map

// testCookie は、to の常駐（scheme と host が同じ物）の画面 cookie を持つブラウザの cookie
func testCookie(to string) string {
	u, err := url.Parse(to)
	if err != nil {
		return ""
	}
	cookie, _ := testCookies.Load(u.Scheme + "://" + u.Host)
	s, _ := cookie.(string)
	return s
}

// send は画面からの頼みを送る（headers の Origin などはそのまま付ける）
// postPerform は、/api/perform にアクションバルクを送り、答えの状態と本文を返す。steps はアクション 1 つずつの JSON の object（action・args・on・lang・ids・now）。
// バルクに 1 つの項目（client・seq・key）は steps のどれに書いてもよく、バルクの項目として送る
func postPerform(t *testing.T, url string, steps ...string) (int, string) {
	t.Helper()
	bulk := map[string]json.RawMessage{}
	actions := make([]map[string]json.RawMessage, 0, len(steps))
	for _, s := range steps {
		var step map[string]json.RawMessage
		if err := json.Unmarshal([]byte(s), &step); err != nil {
			t.Fatalf("a step that is not JSON: %s", s)
		}
		for _, k := range []string{"client", "seq", "key"} {
			if v, ok := step[k]; ok {
				bulk[k] = v
				delete(step, k)
			}
		}
		actions = append(actions, step)
	}
	bulk["actions"], _ = json.Marshal(actions)
	body, _ := json.Marshal(bulk)
	return send(t, "POST", url+"/api/perform", string(body), nil)
}

func send(t *testing.T, method, url, body string, headers map[string]string) (int, string) {
	t.Helper()
	if _, own := headers["Cookie"]; !own {
		if c := testCookie(url); c != "" {
			headers = maps.Clone(headers)
			if headers == nil {
				headers = map[string]string{}
			}
			headers["Cookie"] = c
		}
	}
	req, _ := http.NewRequest(method, url, strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	return res.StatusCode, strings.TrimSpace(string(b))
}

// pluginDir は追加プラグインのフォルダ（files に matomezu.json を足したもの）
func pluginDir(t *testing.T, id string, files map[string]string) string {
	t.Helper()
	dir := t.TempDir()
	files["matomezu.json"] = `{ "id": "` + id + `", "version": "1.0.0", "title": "` + id + `", "engine": "index.ts", "ui": "ui.tsx", "pluginApi": "0.1.0" }`
	for name, text := range files {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

// copyDir は from を新しいフォルダに写し、すぐ下のファイルを change で書き換える
func copyDir(t *testing.T, from string, change func(name, text string) string) string {
	t.Helper()
	dir := t.TempDir()
	if err := os.CopyFS(dir, os.DirFS(from)); err != nil {
		t.Fatal(err)
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		path := filepath.Join(dir, e.Name())
		b, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(change(e.Name(), string(b))), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

var ai = map[string]string{"Authorization": "Bearer secret"}

// testHubs は、テストが立てた常駐の URL → その Hub（link が有効にするため）
var testHubs sync.Map

// hubOf は、テストが立てた常駐 s の Hub
func hubOf(s *httptest.Server) *Hub {
	h, _ := testHubs.Load(s.URL)
	return h.(*Hub)
}

// turnOn は、利用者が追加プラグイン id を有効にしたことにする（設定を書き、組み直す）
func turnOn(t *testing.T, h *Hub, id string) {
	t.Helper()
	h.mu.Lock()
	defer h.mu.Unlock()
	values := map[string]json.RawMessage{}
	if len(h.settings) > 0 && string(h.settings) != "null" {
		if err := json.Unmarshal(h.settings, &values); err != nil {
			t.Fatal(err)
		}
	}
	var ids []string
	if v, ok := values[enabledPluginsSetting]; ok {
		if err := json.Unmarshal(v, &ids); err != nil {
			t.Fatal(err)
		}
	}
	if slices.Contains(ids, id) {
		return
	}
	values[enabledPluginsSetting], _ = json.Marshal(append(ids, id))
	body, _ := json.Marshal(values)
	if err := h.store.Apply(storage.Batch{Settings: &storage.UserBody{User: user, Body: body}}); err != nil {
		t.Fatal(err)
	}
	h.settings = body
	h.reusePluginsForSettings("")
}

// installAt は、常駐の口で開発者のフォルダ dir をインストールし、入れた物を利用者が有効にしたことにする（入れると無効に戻るので。
// 有効・無効の確かめは TestAddedPluginsAreOffUntilEnabled、入れると無効に戻るのは TestAddingAPluginTurnsItOff）。
// newServerOn で立てた常駐なら、保管庫フォルダが決まっていなければテストの一時フォルダにし、入れた物を有効にする（ほかの常駐は、テストが保管庫フォルダを決めておく）。
// 窓には、入れた知らせと有効にした知らせの 2 つの plugins が届く
func installAt(t *testing.T, s *httptest.Server, dir string) string {
	t.Helper()
	v, known := testHubs.Load(s.URL)
	if known {
		if _, err := v.(*Hub).installRoot(); err != nil {
			v.(*Hub).SetPluginsDir(filepath.Join(t.TempDir(), "plugins"))
		}
	}
	body, _ := json.Marshal(map[string]any{"source": pathSource(dir)})
	_, got := send(t, "POST", s.URL+"/api/plugins/install", string(body), ai)
	var out struct{ ID string }
	if json.Unmarshal([]byte(got), &out) == nil && out.ID != "" && known {
		turnOn(t, v.(*Hub), out.ID)
	}
	return got
}

func TestServesTheAddedPluginsToTheScreen(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	a := pluginDir(t, "a", map[string]string{"index.ts": `export default { id: "a" }`, "ui.tsx": `import "./a.css"` + "\nexport default 1", "a.css": ".a{color:red}"})
	b := pluginDir(t, "b", map[string]string{"index.ts": `export default { id: "b" }`, "ui.tsx": "export default 2"})
	for id, dir := range []string{a, b} {
		if got := installAt(t, s, dir); got != `{"id":"`+[]string{"a", "b"}[id]+`","ok":true}` {
			t.Fatalf("link %s = %s", dir, got)
		}
	}
	origin := func(dir string) string {
		b, _ := json.Marshal(dir)
		return `"origin":{"kind":"path","path":` + string(b) + `}`
	}
	want := `"plugins":[{"id":"a","version":"1.0.0","title":"a","ui":"api/plugins/a/ui.js?v=4","css":"api/plugins/a/ui.css?v=4",` + origin(a) + `},{"id":"b","version":"1.0.0","title":"b","ui":"api/plugins/b/ui.js?v=4",` + origin(b) + `}]`
	if code, body := send(t, "GET", s.URL+"/api/data", "", nil); code != 200 || !strings.Contains(body, want) {
		t.Fatalf("data = %d %s", code, body)
	}
	for path, body := range map[string]string{"a/ui.js": "ui_default = 1", "a/ui.css": "color: red", "b/ui.js": "ui_default = 2"} {
		if code, got := send(t, "GET", s.URL+"/api/plugins/"+path, "", nil); code != 200 || !strings.Contains(got, body) {
			t.Fatalf("%s = %d %s", path, code, got)
		}
	}
	for _, path := range []string{"b/ui.css", "c/ui.js", "0/ui.js", "a/other.js"} {
		if code, _ := send(t, "GET", s.URL+"/api/plugins/"+path, "", nil); code != 404 {
			t.Fatalf("%s = %d, want 404", path, code)
		}
	}
	if code, _ := send(t, "GET", s.URL+"/api/plugins/a/ui.js", "", map[string]string{"Origin": "http://evil.example"}); code != 403 {
		t.Fatalf("from another site = %d, want 403", code)
	}
	if code, _ := send(t, "POST", s.URL+"/api/plugins/install", `{"source":{"kind":"path","path":"`+a+`"}}`, nil); code != 401 {
		t.Fatalf("link without the token = %d, want 401", code)
	}
}

func TestAddsReplacesAndRemovesPluginsWhileRunning(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	ai := joinedAI(t, s)
	screen := listen(t, s.URL)
	next(t, screen) // hello
	catalog := func() string { _, c := get(t, s.URL+"/api/ai/catalog", "secret"); return c }
	entries := func(id string) string { _, c := get(t, s.URL+"/api/ai/catalog?ids="+id, "secret"); return c }
	perform := func(body string) string {
		_, got := send(t, "POST", s.URL+"/api/ai/perform", body, ai)
		return got
	}
	flow := "../../test/added-plugins/ex2"
	// 足して有効にすると、画面に足した知らせと有効にした知らせの 2 つが届く
	twoPlugins := func(what string) {
		t.Helper()
		for range 2 {
			if got := next(t, screen); !strings.HasPrefix(got, "plugins ") {
				t.Fatalf("event after %s = %s", what, got)
			}
		}
	}

	// 足す: 画面に知らせ、そのタイプのブックを作れる
	if got := installAt(t, s, flow); got != `{"id":"ex2","ok":true}` {
		t.Fatalf("link = %s", got)
	}
	twoPlugins("linking")
	if c := catalog(); !strings.Contains(c, `"ex2:`) {
		t.Fatalf("catalog after linking = %s", c)
	}
	made := perform(`{"action":"@matomezu/base:book-create","args":{"title":"F"}}`)
	if !strings.Contains(made, `"ok":true`) {
		t.Fatalf("@matomezu/base:book-create = %s", made)
	}
	var created struct{ Result struct{ Book string } }
	_ = json.Unmarshal([]byte(made), &created)
	next(t, screen) // changed
	if got := perform(`{"action":"@matomezu/base:page-add","args":{"type":"ex2:flow","title":"P"},"on":{"book":"` + created.Result.Book + `"}}`); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("@matomezu/base:page-add = %s", got)
	}
	next(t, screen) // changed
	_, read := get(t, s.URL+"/api/ai/books/"+created.Result.Book, "secret")
	var book struct {
		Book struct {
			Pages []struct{ ID string } `json:"lineup"`
		}
	}
	if json.Unmarshal([]byte(read), &book) != nil || len(book.Book.Pages) == 0 {
		t.Fatalf("book = %s", read)
	}
	place := `{"action":"@matomezu/paper:item-place","args":{"item":"ex2:diamond","at":{"x":40,"y":40},"props":{"caption":"D"},"crowd":"push"},"on":{"page":"` + book.Book.Pages[0].ID + `"}}`
	if got := perform(readFirst(t, s.URL, place, ai)); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("place = %s", got)
	}
	next(t, screen) // changed

	// 入れ替える: 同じ id のフォルダを足すと、新しいコードで組み直す
	changed := copyDir(t, flow, func(name, text string) string {
		return strings.ReplaceAll(text, `size: DIAMOND_SIZE,`, `size: { w: 123, h: 64 },`) // min は変えない（置いた形が読めなくなる）
	})
	if got := installAt(t, s, changed); got != `{"id":"ex2","ok":true}` {
		t.Fatalf("replace = %s", got)
	}
	twoPlugins("replacing")
	if c := entries("ex2:diamond"); !strings.Contains(c, `"w":123`) || strings.Count(c, `"id":"ex2:diamond"`) != 1 {
		t.Fatalf("catalog after replacing = %s", c)
	}
	if got := perform(readFirst(t, s.URL, place, ai)); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("place after replacing = %s", got)
	}
	next(t, screen) // changed

	// 台帳アセンブルで食い違うものを足して有効にすると、それだけを無効に戻して組み、組めない訳を行の問題に出す。直した物を足し直して有効にすれば戻る
	broken := copyDir(t, flow, func(name, text string) string {
		return strings.ReplaceAll(text, `items: [DIAMOND,`, `items: [DIAMOND, DIAMOND,`)
	})
	if got := installAt(t, s, broken); got != `{"id":"ex2","ok":true}` {
		t.Fatalf("link a broken plugin = %s", got)
	}
	twoPlugins("a broken plugin")
	if _, body := send(t, "GET", s.URL+"/api/data", "", nil); !strings.Contains(body, `"failed":{"ex2":"`) || !strings.Contains(body, `"id":"ex2","version":"1.0.0","title":"Example 2","disabled":true`) ||
		!strings.Contains(body, `"settings":{"`+enabledPluginsSetting+`":[]`) {
		t.Fatalf("data after a broken plugin = %s", body)
	}
	if c := entries("ex2:diamond"); strings.Contains(c, `"w":123`) {
		t.Fatalf("catalog after a broken plugin = %s", c)
	}
	if got := installAt(t, s, changed); got != `{"id":"ex2","ok":true}` {
		t.Fatalf("link the fixed plugin = %s", got)
	}
	twoPlugins("the fixed plugin")
	if _, body := send(t, "GET", s.URL+"/api/data", "", nil); !strings.Contains(body, `"failed":{}`) {
		t.Fatalf("data after the fixed plugin = %s", body)
	}
	if got := perform(readFirst(t, s.URL, place, ai)); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("place after the fixed plugin = %s", got)
	}
	next(t, screen) // changed

	// 外す: そのタイプのページではアクションを断り、ほかは動く
	if _, got := send(t, "POST", s.URL+"/api/plugins/uninstall", `{"id":"ex2"}`, ai); got != `{"ok":true}` {
		t.Fatalf("remove = %s", got)
	}
	// 知らせには、読めない物のフォルダへ移した物の訳ごとの数を添える
	if got := next(t, screen); got != `plugins {"moved":[{"code":"W027","type":"ex2:flow","owners":["ex2"],"count":1}],"version":9}` {
		t.Fatalf("event = %s", got)
	}
	// 定義から消える（読めなくなったページは読めない物のフォルダへ移り、warning は件数と理由の番号の W032 だけ）
	if c := catalog(); strings.Contains(c, `"ex2:`) || !strings.Contains(c, "W032 : the library: 1 thing(s)") || !strings.Contains(c, "(W027 x 1)") || strings.Contains(c, "W027 ex2") {
		t.Fatalf("catalog after removing = %s", c)
	}
	// 設定画面の追加プラグインの行に出す物: 外したプラグインのせいで読めない物の数
	if _, got := send(t, "GET", s.URL+"/api/data", "", nil); !regexp.MustCompile(`"pluginProblems":\{"dropped":\[\],"owners":\{"[^"]+":\["ex2"\]\},"warned":\[\],"unmet":\{\},"failed":\{\}\}`).MatchString(got) {
		t.Fatalf("problems after removing = %s", got)
	}
	if got := perform(place); strings.Contains(got, `"ok":true`) {
		t.Fatalf("place after removing = %s", got)
	}
	if got := perform(`{"action":"@matomezu/base:book-create","args":{"title":"D","page":{"type":"@matomezu/drawing:drawing"}}}`); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("@matomezu/base:book-create drawing = %s", got)
	}
	if _, got := send(t, "POST", s.URL+"/api/plugins/uninstall", `{"id":"ex2"}`, ai); !strings.Contains(got, `"ok":false`) {
		t.Fatalf("remove again = %s", got)
	}
}

func TestBooksAreKeptWithVersions(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	// 起動したときに足したドキュメントは除いて比べる
	if code, body := send(t, "GET", s.URL+"/api/data", "", nil); code != 200 ||
		!strings.HasPrefix(withoutDocuments(body), `{"annotations":{},"bookAnnotations":{},"counters":{},"folders":[{"id":"library-home","folder":{"folderRole":"home","id":"library-home","lineup":[]},"version":2},{"id":"library-trash","folder":{"folderRole":"trash","id":"library-trash","lineup":[]},"version":1},{"id":"library-unreadable","folder":{"folderRole":"unreadable","id":"library-unreadable","lineup":[]},"version":1}],"pages":[],"participantCalls":{},"participantLive":{},"participantReady":[],"pluginClosures":{},"pluginProblems":{"dropped":[],"owners":{},"warned":[],"unmet":{},"failed":{}},"plugins":[],"recordAnnotations":[],"recordedCalls":{},"records":{}`) ||
		!strings.HasSuffix(withoutYardBooksJSON(body), `},"settings":null,"tendedRecords":[],"touched":{},"unreadableBooks":[]}`) {
		t.Fatalf("empty data = %d %s", code, body)
	}
	book := func(title string) string {
		return `{"id":"b1","title":"` + title + `","lineup":[]}`
	}
	put := func(title string, base int) (int, string) {
		return send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+book(title)+`,"base":`+strconv.Itoa(base)+`}`, nil)
	}
	if code, body := put("A", 0); code != 200 || body != `{"version":1}` {
		t.Fatalf("add = %d %s", code, body)
	}
	if code, body := put("B", 1); code != 200 || body != `{"version":2}` {
		t.Fatalf("update = %d %s", code, body)
	}
	// 触れた時刻（touched）は書いた時刻なので、その前までを比べる
	want := `{"annotations":{},"bookAnnotations":{},"counters":{},"folders":[{"id":"b1","folder":{"folderRole":"book","id":"b1","lineup":[],"title":"B"},"version":2},{"id":"library-home","folder":{"folderRole":"home","id":"library-home","lineup":[{"id":"b1","kind":"book"}]},"version":3},{"id":"library-trash","folder":{"folderRole":"trash","id":"library-trash","lineup":[]},"version":1},{"id":"library-unreadable","folder":{"folderRole":"unreadable","id":"library-unreadable","lineup":[]},"version":1}],"pages":[],"participantCalls":{},"participantLive":{},"participantReady":[],"pluginClosures":{},"pluginProblems":{"dropped":[],"owners":{},"warned":[],"unmet":{},"failed":{}},"plugins":[],"recordAnnotations":[],"recordedCalls":{},"records":{}`
	if code, body := send(t, "GET", s.URL+"/api/data", "", nil); code != 200 || !strings.HasPrefix(withoutDocuments(body), want) || !strings.Contains(withoutYardBooksJSON(body), `"touched":{"b1":"`) {
		t.Fatalf("data = %d %s", code, withoutDocuments(body))
	}
}

func TestResetForTestLeavesOnlyTheGivenBooks(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	// 名前の重ならないブック（重なっていると、置いたあとにドキュメントを足せない）
	book := func(id string) string {
		return `{"id":"` + id + `","title":"` + id + `","lineup":[]}`
	}
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+book("b1")+`,"base":0}`, nil)
	postPerform(t, s.URL, `{"action":"@matomezu/base:settings-set","args":{"values":{"@matomezu/base:skin":"@matomezu/base:dark"}},"lang":"ja"}`)
	if code, body := send(t, "POST", s.URL+"/api/reset-for-test", `{"books":[`+book("b3")+`,`+book("b2")+`]}`, nil); code != 200 {
		t.Fatalf("reset = %d %s", code, body)
	}
	folder := func(id string) string {
		return `{"id":"` + id + `","folder":{"folderRole":"book","id":"` + id + `","lineup":[],"title":"` + id + `"},"version":1}`
	}
	// 触れた時刻（touched）は置いた時刻なので、その前までを比べる
	want := `{"annotations":{},"bookAnnotations":{},"counters":{},"folders":[` + folder("b2") + `,` + folder("b3") + `,{"id":"library-home","folder":{"folderRole":"home","id":"library-home","lineup":[{"id":"b3","kind":"book"},{"id":"b2","kind":"book"}]},"version":7},{"id":"library-trash","folder":{"folderRole":"trash","id":"library-trash","lineup":[]},"version":2},{"id":"library-unreadable","folder":{"folderRole":"unreadable","id":"library-unreadable","lineup":[]},"version":2}],"pages":[],"participantCalls":{},"participantLive":{},"participantReady":[],"pluginClosures":{},"pluginProblems":{"dropped":[],"owners":{},"warned":[],"unmet":{},"failed":{}},"plugins":[],"recordAnnotations":[],"recordedCalls":{},"records":{},"settings":null,"tendedRecords":[],"touched":{`
	if code, body := send(t, "GET", s.URL+"/api/data", "", nil); code != 200 || !strings.HasPrefix(withoutDocuments(body), want) {
		t.Fatalf("data = %d %s", code, body)
	}
	// AI に見せる並びは、置いた順
	if _, got := send(t, "GET", s.URL+"/api/ai/books", "", ai); got != `{"books":[{"id":"b3","title":"b3","version":1},{"id":"b2","title":"b2","version":1}]}` {
		t.Fatalf("ai books = %s", got)
	}
	if code, _ := send(t, "POST", s.URL+"/api/reset-for-test", `{"books":[{"title":"no id"}]}`, nil); code != 400 {
		t.Fatalf("a book without an id = %d", code)
	}
}

func TestScreenAPIOnlyFromItsOwnPage(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	host := strings.TrimPrefix(s.URL, "http://")
	cases := []struct {
		name    string
		headers map[string]string
		want    int
	}{
		{"own page", map[string]string{"Origin": s.URL}, 200},
		{"another site", map[string]string{"Origin": "https://evil.example"}, 403},
		{"a name pointed at this machine", map[string]string{"Host": "evil.example:" + strings.Split(host, ":")[1]}, 403},
	}
	for _, c := range cases {
		req, _ := http.NewRequest("POST", s.URL+"/api/perform", strings.NewReader(`{"actions":[{"action":"nope"}]}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Cookie", testCookie(s.URL))
		for k, v := range c.headers {
			req.Header.Set(k, v)
		}
		if h, ok := c.headers["Host"]; ok {
			req.Host = h
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != c.want {
			t.Errorf("%s = %d; want %d", c.name, res.StatusCode, c.want)
		}
	}
	req, _ := http.NewRequest("POST", s.URL+"/api/perform", strings.NewReader(`{}`))
	req.Header.Set("Content-Type", "text/plain")
	req.Header.Set("Cookie", testCookie(s.URL))
	res, _ := http.DefaultClient.Do(req)
	res.Body.Close()
	if res.StatusCode != 415 {
		t.Errorf("a body that is not JSON = %d; want 415", res.StatusCode)
	}
}

const drawing = `{"id":"b1","title":"T","lineup":[{"kind":"page","id":"p1","type":"@matomezu/drawing:drawing","title":"P","paper":"@matomezu/base:a4","orientation":"landscape","defVersions":{"@matomezu/drawing:drawing":2}}]}`

// listen は /api/events につなぎ、届いたイベントを「名前 data」の行で返す通り道
func listen(t *testing.T, url string) <-chan string {
	t.Helper()
	req, _ := http.NewRequest(http.MethodGet, url+"/api/events", nil)
	req.Header.Set("Cookie", testCookie(url))
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { res.Body.Close() })
	lines := make(chan string, 16)
	go func() {
		defer close(lines)
		sc := bufio.NewScanner(res.Body)
		name := ""
		for sc.Scan() {
			l := sc.Text()
			if v, ok := strings.CutPrefix(l, "event: "); ok {
				name = v
			} else if v, ok := strings.CutPrefix(l, "data: "); ok {
				lines <- name + " " + v
			}
		}
	}()
	return lines
}

// next は次の知らせ（ブックに触れた時刻の知らせ touched と、keepAlive ごとの keep と、AI の呼び出しが callsAnnounceGap 空いたときの participant-calls は飛ばす。touched は nextTouched で、ほかは nextAny で読む）
func next(t *testing.T, lines <-chan string) string {
	t.Helper()
	for {
		l := nextAny(t, lines)
		if !strings.HasPrefix(l, "touched ") && l != "keep {}" && !strings.HasPrefix(l, "participant-calls ") {
			return l
		}
	}
}

func nextAny(t *testing.T, lines <-chan string) string {
	t.Helper()
	select {
	case l := <-lines:
		return l
	case <-time.After(3 * time.Second):
		t.Fatal("no event")
		return ""
	}
}

// nextTouched は次の、ブックに触れた時刻の知らせ（ほかの知らせは飛ばす）
func nextTouched(t *testing.T, lines <-chan string) string {
	t.Helper()
	for {
		if l := nextAny(t, lines); strings.HasPrefix(l, "touched ") {
			return l
		}
	}
}

func TestPerformTellsEveryScreen(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	a, b := listen(t, s.URL), listen(t, s.URL)
	if got := next(t, a); got != `hello {"client":"c1","role":"user"}` {
		t.Fatalf("a hello = %s", got)
	}
	next(t, b)
	for _, c := range []string{"c1", "c2"} {
		send(t, "POST", s.URL+"/api/hold", `{"client":"`+c+`","entries":["b1"]}`, nil)
	}
	code, body := postPerform(t, s.URL, `{"action":"@matomezu/paper:item-place","args":{"item":"@matomezu/box:shape-nest-box","at":{"x":1,"y":2}},"on":{"page":"p1"},"lang":"ja","ids":["k1"],"client":"c1","seq":7}`)
	if code != 200 || body != `{"ok":true,"result":{"item":"k1","at":{"x":1,"y":2}}}` {
		t.Fatalf("perform = %d %s", code, body)
	}
	for name, lines := range map[string]<-chan string{"a": a, "b": b} {
		got := next(t, lines)
		// 変わったのはページ p1 だけ: pages にその 1 枚が新しい版で並び、folders は空
		if !strings.HasPrefix(got, `changed {"act":"`) || !strings.Contains(got, `-1","actions":["@matomezu/paper:item-place"],"annotations":{},"books":["b1"],"by":"window","client":"c1","folders":[],"pages":[{"id":"p1","page":{`) ||
			!strings.Contains(got, `"id":"k1"`) || !strings.HasSuffix(got, `},"version":2}],"records":[],"results":[{"item":"k1","at":{"x":1,"y":2}}],"seq":7,"unreadableBooks":[],"window":""}`) {
			t.Fatalf("%s changed = %s", name, got)
		}
	}
	if got := next(t, a); got != `ack {"ok":true,"reason":"","results":[{"item":"k1","at":{"x":1,"y":2}}],"seq":7}` {
		t.Fatalf("a ack = %s", got)
	}
	// 版が上がるのはそのページだけで、ブックのフォルダの版は変わらない
	// （システムフォルダの行は除いて比べる。id の順に並ぶので、振った id によって b1 と書庫ホームの間に入る）
	_, data := send(t, "GET", s.URL+"/api/data", "", nil)
	data = withoutDocuments(data)
	if !strings.Contains(data, `"id":"k1"`) || !strings.Contains(data, `"props":{}}]},"version":2}],"participantCalls"`) ||
		!strings.Contains(data, `{"id":"b1","folder":{"folderRole":"book","id":"b1","lineup":[{"id":"p1","kind":"page"}],"title":"T"},"version":1},{"id":"library-home",`) {
		t.Fatalf("data = %s", data)
	}
}

func TestSameKeyIsPerformedOnce(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	a := listen(t, s.URL)
	next(t, a)
	place := func(client string, seq int) string {
		_, body := postPerform(t, s.URL, fmt.Sprintf(`{"action":"@matomezu/paper:item-place","args":{"item":"@matomezu/box:shape-nest-box","at":{"x":1,"y":2}},"on":{"page":"p1"},"lang":"ja","ids":["k1"],"client":%q,"seq":%d,"key":"x1"}`, client, seq))
		return body
	}
	first := place("c1", 1)
	next(t, a) // changed
	next(t, a) // ack
	// 答えが届かずつなぎ直した画面が、同じ番号で送り直す: 行わずに前の結果を返し、新しいつながりに ack だけを送る
	b := listen(t, s.URL)
	next(t, b)
	if again := place("c2", 1); again != first {
		t.Fatalf("again = %s, first = %s", again, first)
	}
	if got := next(t, b); got != `ack {"ok":true,"reason":"","results":[{"item":"k1","at":{"x":1,"y":2}}],"seq":1}` {
		t.Fatalf("ack = %s", got)
	}
	_, data := send(t, "GET", s.URL+"/api/data", "", nil)
	if strings.Count(data, `"id":"k1"`) != 1 || !strings.Contains(data, `"version":2`) {
		t.Fatalf("data = %s", data)
	}
}

func TestRefusedActionChangesNothing(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	a := listen(t, s.URL)
	next(t, a)
	code, body := postPerform(t, s.URL, `{"action":"@matomezu/paper:item-update","args":{"item":"gone","props":{}},"on":{"page":"p1"},"lang":"ja","client":"c1","seq":1}`)
	if code != 200 || !strings.HasPrefix(body, `{"ok":false,"reason":"refused","detail":`) {
		t.Fatalf("perform = %d %s", code, body)
	}
	if got := next(t, a); got != `ack {"ok":false,"reason":"refused","seq":1}` {
		t.Fatalf("ack = %s", got)
	}
}

func TestSettingsActions(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	ai := joinedAI(t, s)
	a := listen(t, s.URL)
	next(t, a)
	postPerform(t, s.URL, `{"action":"@matomezu/base:settings-set","args":{"values":{"@matomezu/base:skin":"@matomezu/base:dark"}},"lang":"ja"}`)
	if got := next(t, a); !strings.HasPrefix(got, `changed {`) || !strings.Contains(got, `"settings":{`) || !strings.Contains(got, `"@matomezu/base:skin":"@matomezu/base:dark"`) {
		t.Fatalf("settings = %s", got)
	}
	_, data := send(t, "GET", s.URL+"/api/data", "", nil)
	if !strings.Contains(data, `"@matomezu/base:skin":"@matomezu/base:dark"`) {
		t.Fatalf("data = %s", data)
	}
	// AI も設定を読んで変えられる
	if _, got := send(t, "GET", s.URL+"/api/ai/settings", "", ai); !strings.Contains(got, `"@matomezu/base:skin":"@matomezu/base:dark"`) {
		t.Fatalf("ai settings = %s", got)
	}
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:settings-set","args":{"values":{"@matomezu/base:skin":"@matomezu/base:light"}}}`, writerAI(t, s.URL)); got != `{"ok":true,"result":{}}` {
		t.Fatalf("ai perform = %s", got)
	}
}

// ページが宛先のアクションは、そのページを持っているブックで行い、そのページを書く。ゴミ箱のブックのページは no-page
func TestPerformOnAPage(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	a := listen(t, s.URL)
	next(t, a)
	// 窓は b1 の中身を持つと名乗る（名乗った物のページだけを中身ごと知らせる）
	send(t, "POST", s.URL+"/api/hold", `{"client":"c1","entries":["b1"]}`, nil)
	perform := func(action, args, on string) string {
		_, got := postPerform(t, s.URL, `{"action":"@matomezu/base:`+action+`","args":`+args+`,"on":`+on+`,"lang":"ja","now":"2026-10-29T00:00:00.000Z"}`)
		return got
	}
	if got := perform("page-lock", `{}`, `{"page":"p1"}`); got != `{"ok":true,"result":{}}` {
		t.Fatalf("lock = %s", got)
	}
	if got := next(t, a); !strings.HasPrefix(got, "changed ") || !strings.Contains(got, `"books":["b1"]`) || !strings.Contains(got, `"folders":[],"pages":[{"id":"p1","page":{`) || !strings.Contains(got, `"locked":true,"defVersions":{"@matomezu/drawing:drawing":2}},"version":2}]`) {
		t.Fatalf("changed after lock = %s", got)
	}
	perform("page-unlock", `{}`, `{"page":"p1"}`)
	if got := perform("entry-trash", `{"entry":"b1"}`, `null`); got != `{"ok":true,"result":{}}` {
		t.Fatalf("trash = %s", got)
	}
	if got := perform("page-lock", `{}`, `{"page":"p1"}`); !strings.Contains(got, `"reason":"no-page"`) {
		t.Fatalf("lock a page of a trashed book = %s", got)
	}
}

// ほかのブックにもう在る id のページを足すアクションは refused で断られ、何も変わらない（ページの id は状態の中で重ならない）
func TestAddingAPageWithAnIdAnotherBookHasIsRefused(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b2", `{"book":{"id":"b2","title":"U","lineup":[]},"base":0}`, nil)
	a := listen(t, s.URL)
	next(t, a)
	_, before := send(t, "GET", s.URL+"/api/data", "", nil)
	add := func(id string) string {
		_, got := postPerform(t, s.URL, `{"action":"@matomezu/base:page-add","args":{"type":"@matomezu/drawing:drawing","title":"追加"},"on":{"book":"b2"},"lang":"ja","ids":["`+id+`"],"client":"c1","seq":1}`)
		return got
	}
	if got := add("p1"); !strings.HasPrefix(got, `{"ok":false,"reason":"refused"`) {
		t.Fatalf("add a page with the id of a page of another book = %s", got)
	}
	if got := next(t, a); got != `ack {"ok":false,"reason":"refused","seq":1}` {
		t.Fatalf("ack = %s", got)
	}
	if _, after := send(t, "GET", s.URL+"/api/data", "", nil); after != before {
		t.Fatalf("data changed:\n%s\n%s", before, after)
	}
	// ほかのブックのフォルダの id も同じ。状態に無い id なら足せる
	if got := add("b1"); !strings.HasPrefix(got, `{"ok":false,"reason":"refused"`) {
		t.Fatalf("add a page with the id of another book = %s", got)
	}
	next(t, a)
	if got := add("p2"); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("add a page with a free id = %s", got)
	}
}

// ブックを作るアクションが最初のページに振る id は、ほかのブックにもう在るページの id を飛ばす（在るページを書き換えない）
func TestCreatingABookSkipsAPageIdAnotherBookHas(t *testing.T) {
	t.Parallel()
	store, err := storage.OpenSQLite(filepath.Join(t.TempDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { store.Close() })
	s, hub := newServerOn(t, Options{}, store)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+boxed+`,"base":0}`, nil)
	before := hub.PageVersion("p1")
	_, got := postPerform(t, s.URL, `{"action":"@matomezu/base:book-create","args":{"title":"U","into":"`+storage.HomeID+`","page":{"type":"@matomezu/drawing:drawing"}},"lang":"ja","ids":["b2","p1"]}`)
	if !strings.HasPrefix(got, `{"ok":true,"result":{"book":"b2","into":"`+storage.HomeID+`","page":{"page":"`) || strings.Contains(got, `"page":"p1"`) {
		t.Fatalf("book-create with the id of a page of another book = %s", got)
	}
	if hub.PageVersion("p1") != before {
		t.Fatalf("the page another book has was written: version %d -> %d", before, hub.PageVersion("p1"))
	}
}

// ページを足すと、新しいページとブックのフォルダが changed に並び、置き場所のエントリの表にそのページ → ブックが入る。ページを消すと、表から消える
func TestAddingAndRemovingAPageKeepsTheEntries(t *testing.T) {
	t.Parallel()
	path := filepath.Join(t.TempDir(), "data.db")
	store, err := storage.OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	putBook(t, store, drawing)
	store.Close()
	h, s := hubAt(t, path)
	a := listen(t, s.URL)
	next(t, a)
	// 起動したときに足したドキュメントの行と、プロジェクト情報のブック（バックヤードの中）とそのページの行は除く
	entries := func() string {
		got, err := h.store.Entries()
		if err != nil {
			t.Fatal(err)
		}
		for _, d := range documentsOf(t, h) {
			delete(got, d)
		}
		var drop func(id string)
		drop = func(id string) {
			delete(got, id)
			for in, parent := range got {
				if parent == id {
					drop(in)
				}
			}
		}
		for id, parent := range got {
			if strings.HasPrefix(parent, "library-backyard-") {
				drop(id)
			}
		}
		return fmt.Sprint(got)
	}
	perform := func(action, args, on string, ids string) string {
		_, got := postPerform(t, s.URL, `{"action":"@matomezu/base:`+action+`","args":`+args+`,"on":`+on+`,"lang":"ja","ids":`+ids+`}`)
		return got
	}
	if got := perform("page-add", `{"type":"@matomezu/drawing:drawing","title":"追加"}`, `{"book":"b1"}`, `["p2"]`); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("page-add = %s", got)
	}
	got := next(t, a)
	if !strings.HasPrefix(got, "changed ") || !strings.Contains(got, `"books":["b1"]`) ||
		!strings.Contains(got, `"folders":[{"folder":{"id":"b1","title":"T","folderRole":"book","lineup":[{"kind":"page","id":"p1"},{"kind":"page","id":"p2"}]},"id":"b1","version":2}]`) ||
		!strings.Contains(got, `"pages":[{"id":"p2","page":{`) || !strings.Contains(got, `"title":"追加"`) || strings.Contains(got, `"id":"p1","page"`) {
		t.Fatalf("changed after page-add = %s", got)
	}
	if got := entries(); got != "map[b1:library-home p1:b1 p2:b1]" {
		t.Fatalf("entries after page-add = %s", got)
	}
	if h.PageVersion("p1") != 1 || h.PageVersion("p2") != 1 {
		t.Fatalf("page versions = %d %d", h.PageVersion("p1"), h.PageVersion("p2"))
	}
	if got := perform("page-remove", `{"page":"p2"}`, `{"book":"b1"}`, `[]`); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("page-remove = %s", got)
	}
	got = next(t, a)
	if !strings.HasPrefix(got, "changed ") || !strings.Contains(got, `"lineup":[{"kind":"page","id":"p1"}]},"id":"b1","version":3}]`) || !strings.Contains(got, `"pages":[{"id":"p2","removed":true}]`) {
		t.Fatalf("changed after page-remove = %s", got)
	}
	if got := entries(); got != "map[b1:library-home p1:b1]" {
		t.Fatalf("entries after page-remove = %s", got)
	}
	// バックヤードの原本を除くと、残るのは p1 だけ。
	pages, _ := h.tablesForTest()
	h.mu.Lock()
	yard := yardEntriesHeld(h)
	h.mu.Unlock()
	pages = slices.DeleteFunc(pages, func(p storage.Page) bool { return yard[p.ID] })
	if len(pages) != 1 || !slices.ContainsFunc(pages, func(p storage.Page) bool { return p.ID == "p1" }) {
		t.Fatalf("pages after page-remove = %+v", pages)
	}
}

// 常駐を起動し直しても（同じ置き場所から状態を作り直す）、バインダのあるブックは同じ中身に組み直され、ページとフォルダの版も同じ
func TestABookWithBindersIsAssembledTheSameAfterARestart(t *testing.T) {
	t.Parallel()
	const book = `{"id":"b1","title":"T","lineup":[` +
		`{"kind":"page","id":"p1","type":"@matomezu/drawing:drawing","title":"図","paper":"@matomezu/base:a4","orientation":"landscape"},` +
		`{"kind":"binder","id":"f1","title":"スライド","pageType":"@matomezu/slide-page:slide","lineup":[]},` +
		`{"kind":"binder","id":"f2","title":"空","pageType":"@matomezu/slide-page:slide","lineup":[]}]}`
	path := filepath.Join(t.TempDir(), "data.db")
	// read は、AI に見せるブックと、画面に渡すページとフォルダ（触れた時刻の前まで）
	read := func(s *httptest.Server) (string, string) {
		code, shown := send(t, "GET", s.URL+"/api/ai/books/b1", "", ai)
		if code != 200 {
			t.Fatalf("ai book = %d %s", code, shown)
		}
		_, data := send(t, "GET", s.URL+"/api/data", "", nil)
		tables, _, _ := strings.Cut(data, `"participantCalls"`)
		return shown, tables
	}
	var shown, tables string
	ok := t.Run("before", func(t *testing.T) {
		_, s := hubAt(t, path)
		if code, body := send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+book+`,"base":0}`, nil); code != 200 {
			t.Fatalf("put = %d %s", code, body)
		}
		// バインダにページを足し、版がそろわないように、ページ 1 枚とバインダを変えておく
		for _, req := range []string{
			`{"action":"@matomezu/base:page-add","args":{"type":"@matomezu/slide-page:slide","title":"1","into":{"binder":"f1"}},"on":{"book":"b1"},"lang":"ja","ids":["s1"]}`,
			`{"action":"@matomezu/base:page-add","args":{"type":"@matomezu/slide-page:slide","title":"2","into":{"binder":"f1"}},"on":{"book":"b1"},"lang":"ja","ids":["s2"]}`,
			`{"action":"@matomezu/base:page-update","args":{"title":"図 2"},"on":{"page":"p1"},"lang":"ja"}`,
			`{"action":"@matomezu/base:page-remove","args":{"page":"s1"},"on":{"book":"b1"},"lang":"ja"}`,
		} {
			if _, got := postPerform(t, s.URL, req); !strings.HasPrefix(got, `{"ok":true`) {
				t.Fatalf("%s = %s", req, got)
			}
		}
		shown, tables = read(s)
	})
	if !ok {
		return
	}
	for _, want := range []string{`"title":"図 2"`, `"id":"f1"`, `"id":"s2"`, `"id":"f2"`} {
		if !strings.Contains(shown, want) {
			t.Fatalf("ai book = %s; want %s", shown, want)
		}
	}
	if strings.Contains(shown, `"id":"s1"`) || !strings.Contains(tables, `"id":"f1","folder":{`) || !strings.Contains(tables, `"version":5`) {
		t.Fatalf("ai book = %s\ntables = %s", shown, tables)
	}
	_, s := hubAt(t, path)
	if again, tablesAgain := read(s); again != shown || tablesAgain != tables {
		t.Fatalf("after a restart:\n%s\n%s\nbefore:\n%s\n%s", again, tablesAgain, shown, tables)
	}
}

// entry-trash はブックに trashed の時刻を付けて知らせ（AI の読む口からは外れる）、/api/data にはゴミ箱に入ったまま出る。entry-restore で戻し、trash-empty で消す（ブックのフォルダとページが removed で並ぶ）
func TestTrashABook(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	a := listen(t, s.URL)
	next(t, a)
	perform := func(action, args string) string {
		_, got := postPerform(t, s.URL, `{"action":"@matomezu/base:`+action+`","args":`+args+`,"lang":"ja","now":"2026-10-29T00:00:00.000Z"}`)
		return got
	}
	if got := perform("entry-trash", `{"entry":"b1"}`); got != `{"ok":true,"result":{}}` {
		t.Fatalf("trash = %s", got)
	}
	// 変わるのは書庫ホームとゴミ箱の並びだけ（ブックのフォルダは変わらない）。知らせの books には、ゴミ箱に入ったブックが入る
	if got := next(t, a); !strings.HasPrefix(got, "changed ") || !strings.Contains(got, `"books":["b1"]`) || !strings.Contains(got, `{"kind":"book","id":"b1","trashed":"2026-10-29T00:00:00.000Z","from":["library-home"]}`) || !strings.Contains(got, `"pages":[]`) || strings.Contains(got, `"title":"T"`) {
		t.Fatalf("changed after trash = %s", got)
	}
	if _, data := send(t, "GET", s.URL+"/api/data", "", nil); !strings.Contains(data, `"trashed":"2026-10-29T00:00:00.000Z"`) {
		t.Fatalf("data = %s", data)
	}
	if _, got := send(t, "GET", s.URL+"/api/ai/books", "", ai); got != `{"books":[]}` {
		t.Fatalf("ai books = %s", got)
	}
	if code, _ := send(t, "GET", s.URL+"/api/ai/books/b1", "", ai); code != 404 {
		t.Fatalf("ai book = %d", code)
	}
	if got := perform("entry-restore", `{"entry":"b1"}`); got != `{"ok":true,"result":{"into":"library-home"}}` {
		t.Fatalf("restore = %s", got)
	}
	// 知らせ event の、変わった後のフォルダの行（library の前と後は入らない）。ここに、ゴミ箱に入れた印は残らない
	after := func(event string) string {
		var body struct {
			Folders json.RawMessage `json:"folders"`
		}
		if err := json.Unmarshal([]byte(strings.TrimPrefix(event, "changed ")), &body); err != nil {
			t.Fatalf("changed event = %s: %v", event, err)
		}
		return string(body.Folders)
	}
	if got := next(t, a); !strings.HasPrefix(got, "changed ") || strings.Contains(after(got), `"trashed"`) || !strings.Contains(got, `"books":["b1"]`) || !strings.Contains(got, `"},{"kind":"book","id":"b1"}]}`) || !strings.Contains(got, `{"folderRole":"trash","id":"library-trash","lineup":[]}`) {
		t.Fatalf("changed after restore = %s", got)
	}
	// 戻したブックは、AI の読む口にまた出る
	if code, _ := send(t, "GET", s.URL+"/api/ai/books/b1", "", ai); code != 200 {
		t.Fatalf("ai book after restore = %d", code)
	}
	perform("entry-trash", `{"entry":"b1"}`)
	next(t, a)
	if got := perform("trash-empty", `{}`); got != `{"ok":true,"result":{}}` {
		t.Fatalf("empty = %s", got)
	}
	if got := next(t, a); !strings.HasPrefix(got, "changed ") || !strings.Contains(got, `"books":["b1"]`) || !strings.Contains(got, `"folders":[{"folder":{"folderRole":"trash","id":"library-trash","lineup":[]},"id":"library-trash","version":5},{"id":"b1","removed":true}],"pages":[{"id":"p1","removed":true}]`) {
		t.Fatalf("changed after empty = %s", got)
	}
	if _, data := send(t, "GET", s.URL+"/api/data", "", nil); !strings.Contains(data, `{"id":"library-home","folder":{"folderRole":"home","id":"library-home","lineup":[{"kind":"folder","id":"`) ||
		!strings.Contains(data, `"}]},"version":6},{"id":"library-trash","folder":{"folderRole":"trash","id":"library-trash","lineup":[]},"version":5},{"id":"library-unreadable","folder":{"folderRole":"unreadable","id":"library-unreadable","lineup":[]},"version":1}],"pages":[`) ||
		// 残るのは、プロジェクト情報のブックとそのページ（プロジェクトの管理者ノート）だけ
		strings.Contains(data, `"id":"p1"`) || strings.Contains(data, `"b1":`) {
		t.Fatalf("data after empty = %s", data)
	}
}

// AI はゴミ箱から戻せず、消せない（利用者だけのアクション）
func TestAICannotRestoreOrPurge(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	send(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:entry-trash","args":{"entry":"b1"}}`, writerAI(t, s.URL))
	for _, req := range []string{
		`{"action":"@matomezu/base:entry-restore","args":{"entry":"b1"}}`,
		`{"action":"@matomezu/base:entry-purge","args":{"entries":["b1"]}}`,
		`{"action":"@matomezu/base:trash-empty","args":{}}`,
	} {
		if _, got := send(t, "POST", s.URL+"/api/ai/perform", req, writerAI(t, s.URL)); !strings.HasPrefix(got, `{"ok":false,"reason":"not-allowed","detail":`) {
			t.Fatalf("ai %s = %s", req, got)
		}
	}
}

// AI は、どこかの窓に出ているブックをゴミ箱に入れられない（open-on-screen）。出ていなければ入れられる
func TestAICannotTrashABookOnAScreen(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	ai := joinedAI(t, s)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	a := listen(t, s.URL)
	next(t, a)
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":`+window+`,"opened":["b1"],"focused":true}`, nil)
	trash := `{"action":"@matomezu/base:entry-trash","args":{"entry":"b1"}}`
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", trash, writerAI(t, s.URL)); got != `{"ok":false,"reason":"open-on-screen"}` {
		t.Fatalf("ai trash on a screen = %s", got)
	}
	if _, got := send(t, "GET", s.URL+"/api/ai/books", "", ai); !strings.Contains(got, `"id":"b1"`) {
		t.Fatalf("the book left: %s", got)
	}
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":{"stages":[{"id":"s1"}]}}`, nil)
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", trash, writerAI(t, s.URL)); got != `{"ok":true,"result":{}}` {
		t.Fatalf("ai trash = %s", got)
	}
}

// AI は書庫にフォルダを作り、ブックを入れ、名前を変えられる。窓に出ているブックを中に持つフォルダは、ゴミ箱に入れられない（open-on-screen）。
// 出ていなければ中身ごと入り、AI の読む口から外れる。同じ名前は断り（title-taken）、number なら番号を付ける
func TestAIWorksOnLibraryEntries(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	ai := joinedAI(t, s)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	a := listen(t, s.URL)
	next(t, a)
	do := func(action, args string) string {
		t.Helper()
		_, got := send(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:`+action+`","args":`+args+`}`, writerAI(t, s.URL))
		return got
	}
	made := do("folder-create", `{"title":"仕事","into":"library-home"}`)
	var out struct {
		OK     bool `json:"ok"`
		Result struct {
			Folder string `json:"folder"`
		} `json:"result"`
	}
	if err := json.Unmarshal([]byte(made), &out); err != nil || !out.OK || out.Result.Folder == "" {
		t.Fatalf("folder-create = %s", made)
	}
	f := out.Result.Folder
	if got := do("folder-create", `{"title":"仕事","into":"library-home"}`); !strings.Contains(got, `"kind":"title-taken"`) {
		t.Fatalf("the same title = %s", got)
	}
	if got := do("entry-move", `{"entry":"b1","into":"`+f+`"}`); got != `{"ok":true,"result":{}}` {
		t.Fatalf("entry-move = %s", got)
	}
	if got := do("entry-rename", `{"entry":"`+f+`","title":"しごと"}`); got != `{"ok":true,"result":{}}` {
		t.Fatalf("entry-rename = %s", got)
	}
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":`+window+`,"opened":["b1"],"focused":true}`, nil)
	if got := do("entry-trash", `{"entry":"`+f+`"}`); got != `{"ok":false,"reason":"open-on-screen"}` {
		t.Fatalf("ai trash of a folder holding a book on a screen = %s", got)
	}
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":{"stages":[{"id":"s1"}]}}`, nil)
	if got := do("entry-trash", `{"entry":"`+f+`"}`); got != `{"ok":true,"result":{}}` {
		t.Fatalf("ai trash of a folder = %s", got)
	}
	if _, got := send(t, "GET", s.URL+"/api/ai/books", "", ai); strings.Contains(got, `"id":"b1"`) {
		t.Fatalf("the book in the trashed folder is still listed: %s", got)
	}
	if got := do("entry-restore", `{"entry":"`+f+`"}`); !strings.Contains(got, `"ok":false`) {
		t.Fatalf("ai restore = %s", got)
	}
}

// コントロールセンターがカレントスクリーンの窓の後ろに、ブックスクリーンが開いているブックも、AI はゴミ箱に入れられない（open-on-screen）
func TestAICannotTrashABookBehindTheControlCenter(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	ai := joinedAI(t, s)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	a := listen(t, s.URL)
	next(t, a)
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":{"current":"plain-screen","hidden":{"entry":{"kind":"book","id":"b1"},"stages":[{"id":"s1","entry":{"kind":"book","id":"b1"}}],"canSplit":true}},"opened":["b1"],"focused":true}`, nil)
	trash := `{"action":"@matomezu/base:entry-trash","args":{"entry":"b1"}}`
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", trash, ai); got != `{"ok":false,"reason":"open-on-screen"}` {
		t.Fatalf("ai trash behind the control center = %s", got)
	}
}

// コントロールセンターがカレントスクリーンの間、後ろのブックスクリーンのブックは開いたことにならない。ブックスクリーンがカレントスクリーンに戻ったら開いたことになる
func TestTouchedIgnoresTheBookScreenBehindTheControlCenter(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	screen := listen(t, s.URL)
	next(t, screen)
	touched := func() map[string]string {
		_, body := send(t, "GET", s.URL+"/api/data", "", nil)
		var data struct {
			Touched map[string]string `json:"touched"`
		}
		if err := json.Unmarshal([]byte(body), &data); err != nil {
			t.Fatal(err)
		}
		return data.Touched
	}
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":{"current":"plain-screen","hidden":{"entry":{"kind":"book","id":"b0"},"stages":[{"id":"s1","entry":{"kind":"book","id":"b0"}}]}},"seq":1}`, nil)
	if got := touched(); got["b0"] != "" {
		t.Fatalf("touched behind the control center = %v", got)
	}
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":{"current":"book-screen","entry":{"kind":"book","id":"b0"},"stages":[{"id":"s1","entry":{"kind":"book","id":"b0"}}]},"seq":2}`, nil)
	nextTouched(t, screen)
	if got := touched(); got["b0"] == "" {
		t.Fatalf("touched after the book screen became the current screen = %v", got)
	}
}

// AI の view は、コントロールセンターがカレントスクリーンの間、カレントスクリーンの種類（current）と、隠れているブックスクリーンの entry・page（hidden）を分けて返す。
// show は隠れているブックスクリーンのステージを指せる
func TestViewSeparatesTheHiddenBookScreen(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	a := listen(t, s.URL)
	next(t, a)
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":{"current":"plain-screen","hidden":{"entry":{"kind":"book","id":"b1"},"page":"p1","stage":"s1","stages":[{"id":"s1","entry":{"kind":"book","id":"b1"}}],"canSplit":true}},"focused":true}`, nil)
	_, got := send(t, "GET", s.URL+"/api/ai/view", "", ai)
	if got != `{"current":"plain-screen","hidden":{"awaiting":[],"canSplit":true,"entry":{"kind":"book","id":"b1"},"page":"p1","stage":"s1","stages":[{"id":"s1","entry":{"kind":"book","id":"b1"}}]}}` {
		t.Fatalf("view = %s", got)
	}
	if _, body := send(t, "POST", s.URL+"/api/ai/show", `{"book":"b1","stage":"s1"}`, showingAI(t, s.URL)); !strings.Contains(body, `"ok":true`) {
		t.Fatalf("show onto a hidden stage = %s", body)
	}
	if _, body := send(t, "POST", s.URL+"/api/ai/show", `{"book":"b1","stage":"s9"}`, showingAI(t, s.URL)); !strings.Contains(body, `"no-stage"`) {
		t.Fatalf("show onto a stage that is not there = %s", body)
	}
}

// 上下に並べて見えているほかのブックスクリーン（alsoShown）: AI の view はそれぞれに awaiting を添え、show はそのステージを指せ（分けられるかはそのブックスクリーンの canSplit）、
// そのブックは開いたことになる。窓が開いていると知らせたステージエントリ（opened）は、AI はゴミ箱に入れられない
func TestViewAddsTheOtherBookScreensOnView(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	showingAI(t, s.URL)
	writer := joinedAI(t, s)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b2", `{"book":`+strings.NewReplacer(`"id":"b1"`, `"id":"b2"`, `"id":"p1"`, `"id":"p2"`).Replace(drawing)+`,"base":0}`, nil)
	a := listen(t, s.URL)
	next(t, a)
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":{"current":"book-screen","entry":{"kind":"book","id":"b1"},"page":"p1","stage":"s1","stages":[{"id":"s1","entry":{"kind":"book","id":"b1"}}],"canSplit":true,"shownAt":1,`+
		`"alsoShown":[{"shownAt":2,"entry":{"kind":"book","id":"b2"},"page":"p2","stage":"s2","stages":[{"id":"s2","entry":{"kind":"book","id":"b2"}},{"id":"s3","entry":{"kind":"book","id":"b2"}}],"canSplit":false}]},"opened":["b1","b2"],"focused":true}`, nil)
	nextTouched(t, a)
	_, got := send(t, "GET", s.URL+"/api/ai/view", "", writer)
	if !strings.Contains(got, `"alsoShown":[{"awaiting":[],"canSplit":false,"entry":{"kind":"book","id":"b2"}`) || !strings.Contains(got, `"shownAt":1`) {
		t.Fatalf("view = %s", got)
	}
	if _, body := send(t, "POST", s.URL+"/api/ai/show", `{"book":"b1","stage":"s3"}`, writer); !strings.Contains(body, `"ok":true`) {
		t.Fatalf("show onto a stage of the other book screen = %s", body)
	}
	if _, body := send(t, "POST", s.URL+"/api/ai/show", `{"book":"b1","stage":"s3","split":true}`, writer); !strings.Contains(body, `"no-split"`) {
		t.Fatalf("split a stage of the other book screen that cannot split = %s", body)
	}
	if _, body := send(t, "POST", s.URL+"/api/ai/show", `{"book":"b1","split":true}`, writer); !strings.Contains(body, `"ok":true`) {
		t.Fatalf("split the current stage = %s", body)
	}
	trash := `{"action":"@matomezu/base:entry-trash","args":{"entry":"b2"}}`
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", trash, writer); got != `{"ok":false,"reason":"open-on-screen"}` {
		t.Fatalf("ai trash of the other book on view = %s", got)
	}
	_, body := send(t, "GET", s.URL+"/api/data", "", nil)
	var data struct {
		Touched map[string]string `json:"touched"`
	}
	if err := json.Unmarshal([]byte(body), &data); err != nil || data.Touched["b2"] == "" {
		t.Fatalf("touched = %v (%v)", data.Touched, err)
	}
}

// AI はロックを掛けられるが外せない（外すアクションは画面からだけ）。ロック中のブックは AI も変えられない
func TestAICanLockButNotUnlock(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	on := `,"args":{},"on":{"book":"b1"}}`
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:book-lock"`+on, writerAI(t, s.URL)); got != `{"ok":true,"result":{}}` {
		t.Fatalf("lock = %s", got)
	}
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:book-update","args":{"title":"x"},"on":{"book":"b1"}}`, writerAI(t, s.URL)); !strings.HasPrefix(got, `{"ok":false,"reason":"denied","permission":"@matomezu/base:lock","detail":"by @matomezu/base:lock: the book or a page it would change is locked`) {
		t.Fatalf("update = %s", got)
	}
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:book-unlock"`+on, writerAI(t, s.URL)); !strings.HasPrefix(got, `{"ok":false,"reason":"not-allowed","detail":`) {
		t.Fatalf("ai unlock = %s", got)
	}
	if _, got := postPerform(t, s.URL, `{"action":"@matomezu/base:book-unlock","lang":"ja"`+on); got != `{"ok":true,"result":{}}` {
		t.Fatalf("unlock = %s", got)
	}
	// 外すアクションは AI の actions に出さない
	if _, got := send(t, "GET", s.URL+"/api/ai/catalog", "", ai); strings.Contains(got, "book-unlock") || !strings.Contains(got, "book-lock") {
		t.Fatalf("catalog lists book-unlock or misses book-lock")
	}
}

func TestViewIsTheLastFocusedScreens(t *testing.T) {
	t.Parallel()
	s := newServerWith(t, Options{Latest: 50 * time.Millisecond})
	a, b := listen(t, s.URL), listen(t, s.URL)
	next(t, a)
	next(t, b)
	ai := func() string {
		_, body := send(t, "GET", s.URL+"/api/ai/view", "", map[string]string{"Authorization": "Bearer secret"})
		return body
	}
	// どの窓も知らせないまま上限を過ぎれば null
	if got := ai(); got != "null" {
		t.Fatalf("view before any report = %s", got)
	}
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":{"entry":{"kind":"book","id":"A"}},"focused":true}`, nil)
	send(t, "POST", s.URL+"/api/view", `{"client":"c2","view":{"entry":{"kind":"book","id":"B"}}}`, nil)
	if got := ai(); got != `{"awaiting":[],"entry":{"kind":"book","id":"A"}}` {
		t.Fatalf("view = %s; want the focused screen's", got)
	}
	send(t, "POST", s.URL+"/api/view", `{"client":"c2","focused":true}`, nil)
	if got := ai(); got != `{"awaiting":[],"entry":{"kind":"book","id":"B"}}` {
		t.Fatalf("view after c2 is focused = %s", got)
	}
	if code, _ := send(t, "POST", s.URL+"/api/view", `{"client":"c9"}`, nil); code != 404 {
		t.Fatalf("an unknown client = %d", code)
	}
}

// 最後にフォーカスされた窓（つないだばかりの窓）がまだ知らせていなければ、AI の view は知らせが来るまで待ち、その窓の答えを返す（前の窓を選ばない）
func TestViewWaitsForTheLatestWindow(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	a := listen(t, s.URL)
	next(t, a)
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":{"entry":{"kind":"book","id":"old"}},"focused":true}`, nil)
	b := listen(t, s.URL)
	next(t, b)
	got := make(chan string)
	go func() {
		_, body := send(t, "GET", s.URL+"/api/ai/view", "", map[string]string{"Authorization": "Bearer secret"})
		got <- body
	}()
	time.Sleep(50 * time.Millisecond)
	start := time.Now()
	send(t, "POST", s.URL+"/api/view", `{"client":"c2","view":{"entry":{"kind":"book","id":"new"}}}`, nil)
	if body := <-got; body != `{"awaiting":[],"entry":{"kind":"book","id":"new"}}` {
		t.Fatalf("view = %s; want the latest window's", body)
	}
	if waited := time.Since(start); waited > time.Second {
		t.Fatalf("answered %v after the report; want at once", waited)
	}
}

// 窓の知らせは届く順が入れ替わることがあるので、受けたものより古い番号の見ているものは捨てる（フォーカスは数える）
func TestViewKeepsTheNewestReport(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	a := listen(t, s.URL)
	next(t, a)
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":{"stage":"s2"},"focused":true,"seq":2}`, nil)
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":{"stage":"s1"},"seq":1}`, nil)
	if _, got := send(t, "GET", s.URL+"/api/ai/view", "", map[string]string{"Authorization": "Bearer secret"}); got != `{"awaiting":[],"stage":"s2"}` {
		t.Fatalf("view = %s; want the newer report", got)
	}
}

func TestAIEntrancesNeedTheToken(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	auth := map[string]string{"Authorization": "Bearer secret"}
	for _, path := range []string{"/api/ai/view", "/api/ai/books", "/api/ai/books/b1", "/api/ai/settings", "/api/ai/catalog"} {
		if code, _ := send(t, "GET", s.URL+path, "", nil); code != 401 {
			t.Errorf("%s without the token = %d", path, code)
		}
	}
	if _, body := send(t, "GET", s.URL+"/api/ai/books", "", auth); body != `{"books":[{"id":"b1","title":"T","version":1}]}` {
		t.Fatalf("books = %s", body)
	}
	writer := writerAI(t, s.URL)
	code, body := send(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:page-add","args":{"type":"@matomezu/drawing:drawing","title":"Two"},"on":{"book":"b1"}}`, writer)
	if code != 200 || !strings.HasPrefix(body, `{"ok":true,"result":{"page":"`) {
		t.Fatalf("perform = %d %s", code, body)
	}
	if _, body := send(t, "GET", s.URL+"/api/ai/books/b1", "", auth); !strings.Contains(body, `"title":"Two"`) || !strings.Contains(body, `"version":2`) {
		t.Fatalf("book = %s", body)
	}
}

const window = `{"entry":{"kind":"book","id":"b1"},"page":"p1","selection":[],"stage":"s1","stages":[{"id":"s1","entry":{"kind":"book","id":"b1"},"page":"p1"}],"canSplit":true}`

func TestShowGoesToTheLastFocusedWindow(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	auth := showingAI(t, s.URL)
	a, b := listen(t, s.URL), listen(t, s.URL)
	next(t, a)
	next(t, b)
	show := func(body string) string {
		_, out := send(t, "POST", s.URL+"/api/ai/show", body, auth)
		return out
	}
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":`+window+`}`, nil)
	send(t, "POST", s.URL+"/api/view", `{"client":"c2","view":`+strings.Replace(window, `"canSplit":true`, `"canSplit":false`, 1)+`,"focused":true}`, nil)
	if got := show(`{"book":"b1","page":"p1","stage":"s1"}`); got != "{\"ok\":true,\"opened\":false}" {
		t.Fatalf("show = %s", got)
	}
	if got := next(t, b); got != `show {"to":"book","book":"b1","page":"p1","stage":"s1"}` {
		t.Fatalf("b = %s", got)
	}
	for body, reason := range map[string]string{
		`{"book":"gone"}`:            "no-book",
		`{"book":"b1","stage":"s9"}`: "no-stage",
		`{"book":"b1","split":true}`: "no-split",
	} {
		if got := show(body); !strings.Contains(got, `"reason":"`+reason+`"`) {
			t.Errorf("show %s = %s; want %s", body, got, reason)
		}
	}
	// ブックに触れた時刻の知らせ（窓が b1 を開いた）はどの窓にも届くので飛ばす
	for {
		select {
		case l := <-a:
			if strings.HasPrefix(l, "touched ") {
				continue
			}
			t.Fatalf("a window not focused last got %s", l)
		default:
		}
		break
	}
}

func TestShowOpensABrowserWhenNoWindowIsThere(t *testing.T) {
	t.Parallel()
	var s *httptest.Server
	opened := make(chan (<-chan string), 1)
	s = newServerWith(t, Options{URL: "http://screen/", Open: func(url string) error {
		if !strings.HasPrefix(url, "http://screen/cookie?code=") {
			t.Errorf("the browser was opened at %s", url)
		}
		go func() {
			lines := listen(t, s.URL)
			<-lines // hello
			send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":`+window+`,"focused":true}`, nil)
			opened <- lines
		}()
		return nil
	}})
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	auth := showingAI(t, s.URL)
	if _, got := send(t, "POST", s.URL+"/api/ai/show", `{"book":"b1","split":true}`, auth); got != "{\"ok\":true,\"opened\":true}" {
		t.Fatalf("show = %s", got)
	}
	if got := next(t, <-opened); got != `show {"to":"book","book":"b1","split":true}` {
		t.Fatalf("the opened window got %s", got)
	}
}

func TestShowWithoutAWindowNorABrowser(t *testing.T) {
	t.Parallel()
	s := newServerWith(t, Options{URL: "http://screen/", Wait: 50 * time.Millisecond, Open: func(string) error { return nil }})
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	auth := showingAI(t, s.URL)
	if _, got := send(t, "POST", s.URL+"/api/ai/show", `{"book":"b1"}`, auth); got != "{\"ok\":false,\"reason\":\"no-window\",\"url\":\"http://screen/\"}" {
		t.Fatalf("show = %s", got)
	}
}

// タイプの無いページは、読めるブックの中の読めないページになる: AI のブックの一覧では warning、そのページへのアクションは番号だけで断り、ほかのページへのアクションは効く。
// プラグインを足せば読めるようになり、外せばまた読めなくなる（データはそのまま）。ブックの形が壊れていれば、ブックごと読めず、一覧に理由が付き、アクションはその理由で断る
func TestListsWhyABookCannotBeRead(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	// ex2 を結んでいる間に書いたフローのページは、ex2 を外すと読めなくなり、読めない物のフォルダへ移る
	flow := `{"id":"f1","title":"Flow","lineup":[{"kind":"page","id":"p1","type":"ex2:flow","title":"P","paper":"@matomezu/base:a4","orientation":"portrait"}]}`
	if got := installAt(t, s, "../../test/added-plugins/ex2"); got != `{"id":"ex2","ok":true}` {
		t.Fatalf("link = %s", got)
	}
	if code, body := send(t, "PUT", s.URL+"/api/books-for-test/f1", `{"book":`+flow+`,"base":0}`, nil); code != 200 {
		t.Fatalf("put = %d %s", code, body)
	}
	if _, got := send(t, "POST", s.URL+"/api/plugins/uninstall", `{"id":"ex2"}`, ai); got != `{"ok":true}` {
		t.Fatalf("unlink = %s", got)
	}
	head := func(id string) (problem, warning string) {
		_, body := get(t, s.URL+"/api/ai/books", "secret")
		var got struct {
			Books []struct {
				ID      string `json:"id"`
				Problem string `json:"problem"`
				Warning string `json:"warning"`
			} `json:"books"`
		}
		_ = json.Unmarshal([]byte(body), &got)
		for _, b := range got.Books {
			if b.ID == id {
				return b.Problem, b.Warning
			}
		}
		return "missing", ""
	}
	moved := func() string {
		_, body := get(t, s.URL+"/api/ai/catalog", "secret")
		return body
	}
	if problem, warning := head("f1"); problem != "" || warning != "" || !strings.Contains(moved(), "(W027 x 1)") {
		t.Fatalf("after unlinking = %q %q", problem, warning)
	}
	// 移ったページへのアクションは、どのブックにも無いページと同じ no-page
	lock := func(page string) string {
		_, got := send(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:page-lock","args":{},"on":{"page":"`+page+`"}}`, writerAI(t, s.URL))
		return got
	}
	for _, page := range []string{"p1", "gone"} {
		if got := lock(page); !strings.Contains(got, `"reason":"no-page"`) || !strings.Contains(got, "there is no page with the id "+page) {
			t.Fatalf("perform on %s = %s", page, got)
		}
	}
	// ページの移ったブックにも、ページを足せる
	page := `{"action":"@matomezu/base:page-add","args":{"type":"@matomezu/drawing:drawing","title":"p"},"on":{"book":"f1"}}`
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", page, writerAI(t, s.URL)); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("page-add to a book whose page moved = %s", got)
	}
	if got := installAt(t, s, "../../test/added-plugins/ex2"); got != `{"id":"ex2","ok":true}` {
		t.Fatalf("link again = %s", got)
	}
	if got := lock("p1"); !strings.HasPrefix(got, `{"ok":true`) || strings.Contains(moved(), "W032") {
		t.Fatalf("perform on p1 after linking again = %s", got)
	}
	// 形の壊れたブックは、ブックごと移る（一覧に出ず、アクションは無いブックと同じ no-book）
	if code, body := send(t, "PUT", s.URL+"/api/books-for-test/z1", `{"book":{"id":"z1","title":"Z","lineup":"no"},"base":0}`, nil); code != 200 {
		t.Fatalf("put = %d %s", code, body)
	}
	if problem, _ := head("z1"); problem != "missing" || !strings.Contains(moved(), "(W005 x 1)") {
		t.Fatalf("a broken book = %q", problem)
	}
	add := `{"action":"@matomezu/base:page-add","args":{"type":"@matomezu/drawing:drawing","title":"p"},"on":{"book":"z1"}}`
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", add, writerAI(t, s.URL)); !strings.Contains(got, `"reason":"no-book"`) {
		t.Fatalf("perform on a moved book = %s", got)
	}
}

// 一部のプラグインが無いだけのブックは読め、AI のブックの一覧には warning が付く（problem は付かない）
func TestListsAWarningForAPartlyKnownBook(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	book := `{"id":"u1","title":"Stars","lineup":[{"kind":"page","id":"p1","type":"@matomezu/drawing:drawing","title":"P","paper":"@matomezu/base:a4","orientation":"landscape","items":[{"id":"s","item":"@foo/stars:star","x":0,"y":0,"props":{}}]}]}`
	if code, body := send(t, "PUT", s.URL+"/api/books-for-test/u1", `{"book":`+book+`,"base":0}`, nil); code != 200 {
		t.Fatalf("put = %d %s", code, body)
	}
	_, body := get(t, s.URL+"/api/ai/books", "secret")
	if !strings.Contains(body, `"warning":"W007 @foo/stars: book u1 (Stars): it has @foo/stars:star, not in the catalog (kept as they are)"`) || strings.Contains(body, `"problem"`) {
		t.Fatalf("books = %s", body)
	}
}

// AI のブックの一覧の 1 行は、ブックの本文からブックの名前（title）だけを読む: 名前に problem・warning・awaiting の名前のフィールドに見える字があっても、名前のまま
func TestListsOnlyTheTitleFromABooksBody(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	tricky := `{"id":"z2","title":"Z\",\"problem\":\"fake","lineup":[]}`
	if code, body := send(t, "PUT", s.URL+"/api/books-for-test/z2", `{"book":`+tricky+`,"base":0}`, nil); code != 200 {
		t.Fatalf("put = %d %s", code, body)
	}
	_, body := get(t, s.URL+"/api/ai/books", "secret")
	if !strings.Contains(body, `"id":"z2","title":"Z\",\"problem\":\"fake","version":`) || strings.Contains(body, `"problem":"fake"`) || strings.Contains(body, `"awaiting"`) {
		t.Fatalf("books = %s", body)
	}
}

func TestWindowWarningsAreGatheredForAI(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	a, b := listen(t, s.URL), listen(t, s.URL)
	next(t, a)
	next(t, b)
	auth := map[string]string{"Authorization": "Bearer secret"}
	catalog := func() string {
		_, body := send(t, "GET", s.URL+"/api/ai/catalog", "", auth)
		return body
	}
	if strings.Contains(catalog(), `"warnings"`) {
		t.Fatalf("catalog before = %s", catalog())
	}
	// 2 つの窓が同じ warning を知らせても 1 つ。表に無い番号は捨てる
	w016 := `{"code":"W016","plugin":"acme","params":{"widget":"acme:w","target":"acme:x","slot":"top"}}`
	send(t, "POST", s.URL+"/api/warnings", `{"client":"c1","warnings":[`+w016+`,{"code":"W999","plugin":"x","params":{}}]}`, nil)
	send(t, "POST", s.URL+"/api/warnings", `{"client":"c2","warnings":[`+w016+`]}`, nil)
	body := catalog()
	if strings.Count(body, "W016 acme: widget acme:w: place names acme:x in slot top") != 1 || strings.Contains(body, "W999") {
		t.Fatalf("catalog after = %s", body)
	}
	// 窓が warning は無いと知らせれば、その窓の分が消える（ほかの窓の分は残る）
	send(t, "POST", s.URL+"/api/warnings", `{"client":"c1","warnings":[]}`, nil)
	if !strings.Contains(catalog(), "W016 acme") {
		t.Fatalf("c2's warning is gone: %s", catalog())
	}
	send(t, "POST", s.URL+"/api/warnings", `{"client":"c2","warnings":[]}`, nil)
	if strings.Contains(catalog(), `"warnings"`) {
		t.Fatalf("catalog cleared = %s", catalog())
	}
	if code, _ := send(t, "POST", s.URL+"/api/warnings", `{"client":"c9","warnings":[]}`, nil); code != 404 {
		t.Fatalf("an unknown client = %d", code)
	}
	if code, _ := send(t, "POST", s.URL+"/api/warnings", `{"client":"c1","warnings":[]}`, map[string]string{"Origin": "https://evil.example"}); code != 403 {
		t.Fatalf("from another site = %d", code)
	}
}

func TestTouchedIsWhenABookWasOpenedOrWritten(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	screen := listen(t, s.URL)
	next(t, screen)
	// 書くと、そのブックに触れた時刻を知らせ、/api/data にも出る
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	if got := nextTouched(t, screen); !strings.Contains(got, `"book":"b1"`) {
		t.Fatalf("touched after writing = %s", got)
	}
	// 窓に新しく出たブックは開いた時刻を残す（DB に無いブックも）
	view := func(seq int, books ...string) {
		stages := ""
		for i, b := range books {
			if i > 0 {
				stages += ","
			}
			stages += fmt.Sprintf(`{"id":"s%d","entry":{"kind":"book","id":"%s"}}`, i+1, b)
		}
		send(t, "POST", s.URL+"/api/view", fmt.Sprintf(`{"client":"c1","view":{"entry":{"kind":"book","id":"%s"},"stages":[%s]},"seq":%d}`, books[0], stages, seq), nil)
	}
	touched := func() map[string]string {
		_, body := send(t, "GET", s.URL+"/api/data", "", nil)
		var data struct {
			Touched map[string]string `json:"touched"`
		}
		if err := json.Unmarshal([]byte(body), &data); err != nil {
			t.Fatal(err)
		}
		return data.Touched
	}
	view(1, "b0", "b1")
	if got := nextTouched(t, screen); !strings.Contains(got, `"book":"b0"`) && !strings.Contains(got, `"book":"b1"`) {
		t.Fatalf("touched after opening = %s", got)
	}
	first := touched()
	if first["b0"] == "" || first["b1"] == "" {
		t.Fatalf("touched = %v", first)
	}
	// 出したままのブックは、ほかの知らせ（カレントの操作など）があっても開き直さない
	time.Sleep(5 * time.Millisecond)
	view(2, "b0", "b1")
	if got := touched(); got["b0"] != first["b0"] || got["b1"] != first["b1"] {
		t.Fatalf("kept on screen = %v; want %v", got, first)
	}
	// 一度消えてまた出たら、開き直した。時刻は新しい方を残すので、時計が戻った（WSL が時計を合わせ直すなど）ときは、前の時刻を過ぎるまで出し直す
	seq := 3
	var got map[string]string
	for deadline := time.Now().Add(5 * time.Second); ; {
		view(seq, "b0")
		time.Sleep(5 * time.Millisecond)
		view(seq+1, "b0", "b1")
		seq += 2
		if got = touched(); got["b1"] > first["b1"] || time.Now().After(deadline) {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if got["b1"] <= first["b1"] || got["b0"] != first["b0"] {
		t.Fatalf("shown again = %v; was %v", got, first)
	}
}

// AI は、どこかの窓で利用者が直している物（locks）を変えも消しもできない（being-edited。中の物が変わっても断る）。
// ほかの物は変えられ、利用者は変えられる。窓が離れたら解ける
func TestAICannotChangeWhatTheUserIsEditing(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	k1, k1b := placeBox(t, s.URL, 10, "一")
	k2, k2b := placeBox(t, s.URL, 300, "二")
	a := listen(t, s.URL)
	next(t, a)
	b := listen(t, s.URL)
	next(t, b)
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":`+window+`,"focused":true,"seq":1}`, nil)
	send(t, "POST", s.URL+"/api/view", `{"client":"c2","view":`+window+`,"editLocks":{"b1":["`+k1+`"]},"seq":1}`, nil)
	if _, got := aiWrite(t, s.URL, renameBox(k1, k1b, "AI")); got != `{"ok":false,"reason":"being-edited"}` {
		t.Fatalf("ai update of a locked thing = %s", got)
	}
	remove := `{"action":"@matomezu/paper:item-remove","args":{"items":["` + k1 + `"]},"on":{"page":"p1"}}`
	if _, got := aiWrite(t, s.URL, remove); got != `{"ok":false,"reason":"being-edited"}` {
		t.Fatalf("ai remove of a locked thing = %s", got)
	}
	if _, got := send(t, "GET", s.URL+"/api/ai/books/b1", "", ai); !strings.Contains(got, `"text":"一"`) {
		t.Fatalf("the locked thing changed: %s", got)
	}
	if _, got := aiWrite(t, s.URL, renameBox(k2, k2b, "AI")); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("ai update of another thing = %s", got)
	}
	user := strings.TrimSuffix(renameBox(k1, k1b, "人"), "}") + `,"lang":"ja","client":"c1","seq":1}`
	if _, got := postPerform(t, s.URL, user); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("user update of a locked thing = %s", got)
	}
	// 古い番号の知らせでは編集ロックは変わらない。新しい番号で外せば通る
	send(t, "POST", s.URL+"/api/view", `{"client":"c2","view":`+window+`,"seq":1}`, nil)
	if _, got := aiWrite(t, s.URL, renameBox(k1, k1b, "AI")); got != `{"ok":false,"reason":"being-edited"}` {
		t.Fatalf("ai update after a stale view = %s", got)
	}
	send(t, "POST", s.URL+"/api/view", `{"client":"c2","view":`+window+`,"seq":2}`, nil)
	if _, got := aiWrite(t, s.URL, renameBox(k1, k1b, "AI")); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("ai update after unlocking = %s", got)
	}
}

// 窓が離れたら、その窓の編集ロックは解ける
func TestEditLocksGoWithTheWindow(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	k1, _ := placeBox(t, s.URL, 10, "一")
	req, _ := http.NewRequest(http.MethodGet, s.URL+"/api/events", nil)
	req.Header.Set("Cookie", testCookie(s.URL))
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	sc := bufio.NewScanner(res.Body)
	for sc.Scan() && !strings.HasPrefix(sc.Text(), "data: ") {
	}
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":`+window+`,"editLocks":{"b1":["`+k1+`"]},"seq":1}`, nil)
	remove := `{"action":"@matomezu/paper:item-remove","args":{"items":["` + k1 + `"]},"on":{"page":"p1"}}`
	if _, got := aiWrite(t, s.URL, remove); got != `{"ok":false,"reason":"being-edited"}` {
		t.Fatalf("ai remove while locked = %s", got)
	}
	res.Body.Close()
	deadline := time.Now().Add(3 * time.Second)
	for {
		_, got := aiWrite(t, s.URL, remove)
		if strings.HasPrefix(got, `{"ok":true`) {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("ai remove after the window left = %s", got)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

// placeBox は、ブック b1 のページ p1 の (x, 10) に、AI が文字 text のブロックを 1 つ持つ箱を置き、箱とブロックの id を返す
func placeBox(t *testing.T, url string, x int, text string) (string, string) {
	t.Helper()
	box := resultField(t, url, fmt.Sprintf(`{"action":"@matomezu/paper:item-place","args":{"item":"@matomezu/box:shape-nest-box","at":{"x":%d,"y":10}},"on":{"page":"p1"}}`, x), "item")
	block := resultField(t, url, fmt.Sprintf(`{"action":"@matomezu/box:block-add","args":{"box":%q,"props":{"text":%q}},"on":{"page":"p1"}}`, box, text), "block")
	return box, block
}

// aiWrite は、参加した AI として、宛先のページを読んでから（readFirst）頼み req を行った答え
func aiWrite(t *testing.T, url, req string) (int, string) {
	t.Helper()
	header := writerAI(t, url)
	return send(t, "POST", url+"/api/ai/perform", readFirst(t, url, req, header), header)
}

// readFirst は、AI の頼み req に、宛先のページ（on.page）をエンドポイント(MCP)で読んだ版を versions で添えた頼み（AI が読んでから書くのと同じ。宛先のページが無ければ req のまま）
func readFirst(t *testing.T, url, req string, header map[string]string) string {
	t.Helper()
	var body map[string]any
	if json.Unmarshal([]byte(req), &body) != nil {
		t.Fatalf("request %s", req)
	}
	ons := []any{body["on"]}
	if list, ok := body["actions"].([]any); ok {
		for _, a := range list {
			if one, ok := a.(map[string]any); ok {
				ons = append(ons, one["on"])
			}
		}
	}
	versions := map[string]any{}
	for _, on := range ons {
		target, _ := on.(map[string]any)
		page, _ := target["page"].(string)
		if page == "" {
			continue
		}
		_, got := send(t, "GET", url+"/api/ai/pages/"+page, "", header)
		var read struct {
			Version *int64 `json:"version"`
		}
		if json.Unmarshal([]byte(got), &read) != nil || read.Version == nil {
			t.Fatalf("read %s = %s", page, got)
		}
		versions[page] = *read.Version
	}
	if len(versions) == 0 {
		return req
	}
	body["versions"] = versions
	b, _ := json.Marshal(body)
	return string(b)
}

// renameBox は、箱 box のブロック block の文字を text にするアクション（on はページ p1）
func renameBox(box, block, text string) string {
	return `{"action":"@matomezu/box:block-update","args":{"box":"` + box + `","block":"` + block + `","props":{"text":"` + text + `"}},"on":{"page":"p1"}}`
}

// 編集ロックはその物だけを見る: リストの行に編集ロックを掛けると、AI はその行を変えられないが、兄弟の行とリストのキャプションは変えられる
func TestEditLocksSeeOnlyTheLockedThing(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	place := `{"action":"@matomezu/paper:item-place","args":{"item":"@matomezu/list:shape-list","at":{"x":10,"y":10},"props":{"caption":"L"}},"on":{"page":"p1"}}`
	list := resultField(t, s.URL, place, "item")
	row := func(caption string) string {
		return resultField(t, s.URL, `{"action":"@matomezu/list:row-add","args":{"list":"`+list+`","props":{"caption":"`+caption+`"}},"on":{"page":"p1"}}`, "row")
	}
	r1 := row("一")
	r2 := row("二")
	a := listen(t, s.URL)
	next(t, a)
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":`+window+`,"editLocks":{"b1":["`+r1+`"]},"seq":1}`, nil)
	update := func(r string) string {
		return `{"action":"@matomezu/list:row-update","args":{"list":"` + list + `","row":"` + r + `","props":{"caption":"AI"}},"on":{"page":"p1"}}`
	}
	if _, got := aiWrite(t, s.URL, update(r1)); got != `{"ok":false,"reason":"being-edited"}` {
		t.Fatalf("ai update of the locked row = %s", got)
	}
	if _, got := aiWrite(t, s.URL, update(r2)); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("ai update of a sibling row = %s", got)
	}
	caption := `{"action":"@matomezu/paper:item-update","args":{"item":"` + list + `","props":{"caption":"AI"}},"on":{"page":"p1"}}`
	if _, got := aiWrite(t, s.URL, caption); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("ai update of the list's caption = %s", got)
	}
}

// 置いたときのままの書き方（読み直すと既定が足される）のブックでも、編集ロックを掛けていない物を AI が変えれば通る
func TestEditLocksIgnoreDefaultsFilledOnRead(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	book := `{"id":"b1","title":"T","lineup":[{"kind":"page","id":"p1","type":"@matomezu/drawing:drawing","title":"P","paper":"@matomezu/base:a4","orientation":"landscape","items":[` +
		`{"id":"k1","item":"@matomezu/box:shape-nest-box","x":10,"y":10,"props":{},"blocks":[{"id":"k1-b0","text":"一"}]},` +
		`{"id":"k2","item":"@matomezu/box:shape-nest-box","x":300,"y":10,"props":{},"blocks":[{"id":"k2-b0","text":"二"}]}]}]}`
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+book+`,"base":0}`, nil)
	a := listen(t, s.URL)
	next(t, a)
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":`+window+`,"editLocks":{"b1":["k1"]},"seq":1}`, nil)
	update := renameBox("k2", "k2-b0", "AI")
	if _, got := aiWrite(t, s.URL, update); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("ai update of an unlocked thing = %s", got)
	}
}

// resultField は、AI がアクション req を行い、結果のフィールド name の値を返す
func resultField(t *testing.T, url, req, name string) string {
	t.Helper()
	header := writerAI(t, url)
	_, got := send(t, "POST", url+"/api/ai/perform", readFirst(t, url, req, header), header)
	var done struct {
		Result map[string]any `json:"result"`
	}
	if json.Unmarshal([]byte(got), &done) != nil {
		t.Fatalf("%s = %s", req, got)
	}
	v, _ := done.Result[name].(string)
	if v == "" {
		t.Fatalf("%s = %s", req, got)
	}
	return v
}

func TestWriteLog(t *testing.T) {
	t.Parallel()
	var out strings.Builder
	lines := []logLine{{At: "t0", Text: "dropped"}}
	for i := 0; i < maxLogLines-1; i++ {
		lines = append(lines, logLine{At: "t1", Text: "kept"})
	}
	lines = append(lines, logLine{At: "t2", Text: "lost the\nconnection " + strings.Repeat("x", maxLogText)})
	writeLog(&out, "c1", lines)
	got := strings.Split(strings.TrimSuffix(out.String(), "\n"), "\n")
	// 多すぎる分は古い方を捨て、改行は空白にし、長い行は切る
	if len(got) != maxLogLines || strings.Contains(out.String(), "dropped") {
		t.Fatalf("lines = %d: %s", len(got), out.String())
	}
	last := got[len(got)-1]
	if !strings.Contains(last, "window c1 at t2: lost the connection x") || !strings.HasSuffix(last, "x…") {
		t.Fatalf("last = %q", last)
	}
}

func TestWindowLog(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	if code, _ := send(t, "POST", s.URL+"/api/log", `{"client":"c1","lines":[{"at":"t","text":"hi"}]}`, nil); code != 200 {
		t.Fatalf("code = %d", code)
	}
}

// 知らせが無いあいだも、窓に見える keep の知らせを送る（窓はこれが届かなければ、つながりが黙って切れたとみてつなぎ直す）
func TestEventsKeep(t *testing.T) {
	t.Parallel()
	s := newServerWith(t, Options{Keep: 10 * time.Millisecond})
	lines := listen(t, s.URL)
	if l := next(t, lines); !strings.HasPrefix(l, "hello ") {
		t.Fatalf("first = %q", l)
	}
	if l := nextAny(t, lines); l != "keep {}" {
		t.Fatalf("second = %q", l)
	}
}

// 変更提案郵便: AI が送ると AI 編集チケットができる。利用者の反映（proposal-apply）も、どこかの窓が直している物を変えるなら断る（being-edited）。
// 反映が失敗したと残すと、AI のフックが聞いたときに failed で渡る
func TestChangeProposal(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	ai := joinedAI(t, s)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	k1, k1b := placeBox(t, s.URL, 10, "一")
	a := listen(t, s.URL)
	next(t, a)
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":`+window+`,"editLocks":{"b1":["`+k1+`"]},"seq":1}`, nil)
	change := `[` + renameBox(k1, k1b, "AI") + `]`
	proposal := `{"action":"@matomezu/base:proposal-send","args":{"from":"E51","title":"名前","book":"b1","page":"p1","changes":` + change + `}}`
	_, got := send(t, "POST", s.URL+"/api/ai/perform", proposal, writerAI(t, s.URL))
	var sent struct {
		OK     bool `json:"ok"`
		Result struct {
			Mail string `json:"mail"`
		} `json:"result"`
	}
	if json.Unmarshal([]byte(got), &sent) != nil || !sent.OK {
		t.Fatalf("proposal-send = %s", got)
	}
	_, data := send(t, "GET", s.URL+"/api/data", "", nil)
	var world struct {
		Records map[string]map[string]struct {
			Props struct {
				Snapshot json.RawMessage `json:"snapshot"`
			} `json:"props"`
		} `json:"records"`
	}
	if json.Unmarshal([]byte(data), &world) != nil || len(world.Records[mailKind]) != 1 || world.Records[mailKind][sent.Result.Mail].Props.Snapshot == nil {
		t.Fatalf("mail = %s", data)
	}
	apply := `{"action":"@matomezu/base:proposal-apply","args":{"page":"p1","changes":` + change + `,"snapshot":` + string(world.Records[mailKind][sent.Result.Mail].Props.Snapshot) + `},"on":{"book":"b1"},"lang":"ja","client":"c1","seq":1}`
	if _, got := postPerform(t, s.URL, apply); got != `{"ok":false,"reason":"being-edited"}` {
		t.Fatalf("apply while the thing is being edited = %s", got)
	}
	// 編集ロックの無いアクションは、利用者なら通る
	user := strings.TrimSuffix(renameBox(k1, k1b, "人"), "}") + `,"lang":"ja","client":"c1","seq":2}`
	if _, got := postPerform(t, s.URL, user); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("user update of a locked thing = %s", got)
	}
	settle := `{"action":"@matomezu/base:proposal-settle","args":{"outcome":"failed","changed":["` + k1 + `"]},"on":{"record":"` + sent.Result.Mail + `"},"lang":"ja","client":"c1","seq":3}`
	if _, got := postPerform(t, s.URL, settle); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("proposal-settle = %s", got)
	}
	want := `"failed":[{"book":"b1","title":"T","key":"` + sent.Result.Mail + `","changed":["` + k1 + `"]}]`
	if _, got := send(t, "GET", s.URL+"/api/ai/awaiting?session=e2e-ai", "", ai); !strings.Contains(got, want) {
		t.Fatalf("awaiting = %s", got)
	}
}

func TestAIReadsABookAsAnOutlineAndAPageByItem(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	box := func(id, text string, children string) string {
		return `{"id":"` + id + `","x":10,"y":10,"item":"@matomezu/box:shape-nest-box","w":200,"h":100,"props":{},"blocks":[{"id":"` + id + `-b0","text":"` + text + `"}]` + children + `}`
	}
	nested := box("x1", "A", `,"shapes":[`+box("x2", "B", "")+`]`)
	body := `{"id":"b1","title":"T","lineup":[{"kind":"page","id":"p1","type":"@matomezu/drawing:drawing","title":"P","paper":"@matomezu/base:a4","orientation":"landscape","items":[` + nested + `,` + box("x3", "C", "") + `]}]}`
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+body+`,"base":0}`, nil)
	ai := map[string]string{"Authorization": "Bearer secret"}

	// ブックは、ページの中身を除いた目次（kind・id・題名・タイプ・大きさ）
	_, got := send(t, "GET", s.URL+"/api/ai/books/b1?outline=1", "", ai)
	var book struct {
		Book struct {
			Title string                       `json:"title"`
			Pages []map[string]json.RawMessage `json:"lineup"`
		} `json:"book"`
	}
	if err := json.Unmarshal([]byte(got), &book); err != nil || book.Book.Title != "T" || len(book.Book.Pages) != 1 ||
		string(book.Book.Pages[0]["id"]) != `"p1"` || book.Book.Pages[0]["size"] == nil || book.Book.Pages[0]["items"] != nil || strings.Contains(got, `"text"`) {
		t.Fatalf("book outline = %s", got)
	}

	// ページは、物の目次（id・種類・大きさ）
	_, got = send(t, "GET", s.URL+"/api/ai/pages/p1?outline=1", "", ai)
	if !strings.Contains(got, `"id":"x1"`) || !strings.Contains(got, `"id":"x3"`) || strings.Contains(got, `"text"`) || strings.Contains(got, `"id":"x2"`) {
		t.Fatalf("page outline = %s", got)
	}

	// 物を指すと、その物と中の物だけ（深さを問わない）。位置は中の物の分も
	_, got = send(t, "GET", s.URL+"/api/ai/pages/p1?item=x1", "", ai)
	if !strings.Contains(got, `"text":"A"`) || !strings.Contains(got, `"text":"B"`) || strings.Contains(got, `"text":"C"`) {
		t.Fatalf("item x1 = %s", got)
	}
	_, got = send(t, "GET", s.URL+"/api/ai/pages/p1?item=x2", "", ai)
	if !strings.Contains(got, `"text":"B"`) || strings.Contains(got, `"text":"A"`) {
		t.Fatalf("nested item x2 = %s", got)
	}
	if code, _ := send(t, "GET", s.URL+"/api/ai/pages/p1?item=nope", "", ai); code != 404 {
		t.Fatalf("an item that is not on the page = %d", code)
	}
	// 何も付けなければ、ブックの全部を返す
	_, got = send(t, "GET", s.URL+"/api/ai/books/b1", "", ai)
	if !strings.Contains(got, `"text":"C"`) || !strings.Contains(got, `"placed"`) {
		t.Fatalf("whole book = %s", got)
	}
}

// 追加プラグインが足した対象の種類（ex9 のカード）のレコードを、AI が作る・直す・消す。窓には changed の知らせが届き、/api/data にレコードと番号の表が載る
func TestRecordsOfAnAddedSubject(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	ai := joinedAI(t, s)
	screen := listen(t, s.URL)
	next(t, screen) // hello
	if got := installAt(t, s, "../../test/added-plugins/ex9"); got != `{"id":"ex9","ok":true}` {
		t.Fatalf("link = %s", got)
	}
	next(t, screen) // plugins (linked)
	next(t, screen) // plugins (turned on)
	perform := func(body string) string {
		_, got := send(t, "POST", s.URL+"/api/ai/perform", body, ai)
		return fullIDs(hubOf(s), got)
	}
	made := perform(`{"action":"ex9:card-add","args":{"name":"apple"}}`)
	var created struct{ Result struct{ Card string } }
	if !strings.Contains(made, `"ok":true`) || json.Unmarshal([]byte(made), &created) != nil || created.Result.Card == "" || !strings.Contains(made, `"no":1`) {
		t.Fatalf("card-add = %s", made)
	}
	if got := next(t, screen); !strings.HasPrefix(got, "changed ") || !strings.Contains(got, `"counters":{"ex9:card":{"all":2}}`) || !strings.Contains(got, `"id":"`+created.Result.Card+`"`) || !strings.Contains(got, `"subject":"ex9:card"`) {
		t.Fatalf("event = %s", got)
	}
	if got := perform(`{"action":"ex9:card-add","args":{"name":"apple"}}`); !strings.Contains(got, `"ok":false`) {
		t.Fatalf("a repeated name = %s", got)
	}
	if got := perform(`{"action":"ex9:card-rename","args":{"name":"pear"},"on":{"record":"` + created.Result.Card + `"}}`); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("card-rename = %s", got)
	}
	next(t, screen) // record
	if got := perform(`{"action":"ex9:card-rename","args":{"name":"pear"},"on":{"record":"nothing"}}`); !strings.Contains(got, `"reason":"no-record"`) {
		t.Fatalf("rename of a record that is not there = %s", got)
	}
	_, data := send(t, "GET", s.URL+"/api/data", "", nil)
	if !strings.Contains(data, `"ex9:card":{"`+created.Result.Card+`":{"id":"`+created.Result.Card+`","name":"pear","no":1}}`) || !strings.Contains(data, `"ex9:card":{"all":2}`) {
		t.Fatalf("data = %s", data)
	}
	if got := perform(`{"action":"ex9:card-remove","args":{},"on":{"record":"` + created.Result.Card + `"}}`); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("card-remove = %s", got)
	}
	if got := next(t, screen); !strings.Contains(got, `"record":"removed"`) {
		t.Fatalf("event = %s", got)
	}
	// 消しても、次の番号は戻らない
	if got := perform(`{"action":"ex9:card-add","args":{"name":"fig"}}`); !strings.Contains(got, `"no":2`) {
		t.Fatalf("card-add after removing = %s", got)
	}
}

// 窓が直しているレコード（recordLocks）を、AI のアクションは変えも消しもせず（being-edited）、窓を離れれば行える。新しく作るアクションは断らない
func TestRecordBeingEditedStopsAIActions(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	ai := joinedAI(t, s)
	screen := listen(t, s.URL)
	next(t, screen) // hello
	if got := installAt(t, s, "../../test/added-plugins/ex9"); got != `{"id":"ex9","ok":true}` {
		t.Fatalf("link = %s", got)
	}
	next(t, screen) // plugins (linked)
	next(t, screen) // plugins (turned on)
	perform := func(body string) string {
		_, got := send(t, "POST", s.URL+"/api/ai/perform", body, ai)
		return fullIDs(hubOf(s), got)
	}
	made := perform(`{"action":"ex9:card-add","args":{"name":"apple"}}`)
	var created struct{ Result struct{ Card string } }
	if json.Unmarshal([]byte(made), &created) != nil || created.Result.Card == "" {
		t.Fatalf("card-add = %s", made)
	}
	next(t, screen) // record
	code, _ := send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":{},"editLocks":{},"recordLocks":{"ex9:card":["`+created.Result.Card+`"]},"focused":true,"seq":1}`, nil)
	if code != 200 {
		t.Fatalf("view = %d", code)
	}
	rename := `{"action":"ex9:card-rename","args":{"name":"pear"},"on":{"record":"` + created.Result.Card + `"}}`
	if got := perform(rename); !strings.Contains(got, `"reason":"being-edited"`) {
		t.Fatalf("rename while editing = %s", got)
	}
	if got := perform(`{"action":"ex9:card-add","args":{"name":"fig"}}`); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("a new card while editing = %s", got)
	}
}

// joinedAI は、参加が確定した AI（受け入れ済みで、join でセッション id を運んだので準備中でない）の合言葉と参加の id のヘッダ。
// AI はアクションを、参加が確定してワークルームに入るまで使えない
// writerAI は、ブック・ページ・アノテーションを書ける（参加が確定してワークルームに入っている）AI のヘッダ。
// テストの用意の口で参加者を 1 人置く（郵便も参加の頼みも通さない。同じ常駐で何度呼んでも同じ参加者）
func writerAI(t *testing.T, url string) map[string]string {
	t.Helper()
	_, got := send(t, "POST", url+"/api/joined-ai-for-test", `{}`, nil)
	var joined struct{ Participant string }
	if json.Unmarshal([]byte(got), &joined) != nil || joined.Participant == "" {
		t.Fatalf("joined-ai-for-test = %s", got)
	}
	header := map[string]string{"Authorization": "Bearer secret", aiwire.ParticipantHeader: joined.Participant}
	send(t, "GET", url+"/api/ai/books", "", header) // 最初の呼び出しの知らせ（participant-calls）を、窓をつなぐ前に済ませておく
	return header
}

// showingAI は、writerAI の AI のヘッダ。利用者がワークフローの守り「AI に画面を開かせず、郵便で場所を知らせる」を Off にし、AI の show が通る
func showingAI(t *testing.T, url string) map[string]string {
	t.Helper()
	if code, got := postPerform(t, url, `{"action":"@matomezu/workflow:workflow-save","args":{"project":"`+projectOf(t, url)+`","change":{"kind":"guard","guard":"showByMail","on":false}}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
		t.Fatalf("workflow save = %d %s", code, got)
	}
	return writerAI(t, url)
}

func joinedAI(t *testing.T, s *httptest.Server) map[string]string {
	t.Helper()
	_, got := send(t, "POST", s.URL+"/api/ai/join", `{"ai":"claude","model":"opus","env":"wsl-linux","link":"JL","sessionId":"JS"}`, ai)
	var joined struct{ Participant string }
	if json.Unmarshal([]byte(got), &joined) != nil || joined.Participant == "" {
		t.Fatalf("join = %s", got)
	}
	if body := acceptRoom(t, s.URL, joined.Participant, "w"); !strings.Contains(body, `"ok":true`) {
		t.Fatalf("accept = %s", body)
	}
	header := map[string]string{"Authorization": "Bearer secret", aiwire.ParticipantHeader: joined.Participant}
	send(t, "GET", s.URL+"/api/ai/books", "", header) // 最初の呼び出しの知らせ（participant-calls）を、窓をつなぐ前に済ませておく
	return header
}

// AI がアクション（郵便を送る・ブックを変えるなど）を使えるのは、参加が確定してから: 参加の id が無い・要求中・準備中（受け入れ済みでも、フックが参加を伝えるまで）は断り、確定すれば行える
func TestAIActionsOfTheControlCenterNeedAConfirmedParticipation(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	mail := `{"action":"@matomezu/base:mail-send","args":{"from":"x","title":"t"}}`
	refused := func(header map[string]string) bool {
		_, got := send(t, "POST", s.URL+"/api/ai/perform", mail, header)
		return strings.Contains(got, `"reason":"not-allowed"`) && strings.Contains(got, "not joined")
	}
	if !refused(ai) {
		t.Fatal("without a participant id, the action was not refused")
	}
	_, got := send(t, "POST", s.URL+"/api/ai/join", `{"ai":"claude","model":"opus","env":"wsl-linux","link":"L"}`, ai)
	var joined struct{ Participant string }
	if json.Unmarshal([]byte(got), &joined) != nil || joined.Participant == "" {
		t.Fatalf("join = %s", got)
	}
	header := map[string]string{"Authorization": "Bearer secret", aiwire.ParticipantHeader: joined.Participant}
	if !refused(header) {
		t.Fatal("while requested, the action was not refused")
	}
	acceptRoom(t, s.URL, joined.Participant, "prep")
	if !refused(header) {
		t.Fatal("while preparing (accepted, the hook has not told), the action was not refused")
	}
	// ブックのアクションも、参加が確定するまで断る
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:page-add","args":{"type":"@matomezu/drawing:drawing","title":"P"},"on":{"book":"b1"}}`, header); !strings.Contains(got, "not-joined") {
		t.Fatalf("a book action was not stopped for the participation: %s", got)
	}
	// 参加が確定した AI は行える
	joinedHeader := joinedAI(t, s)
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", mail, joinedHeader); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("a confirmed participant = %s", got)
	}
}

// 常駐は、初めて起動してもプロジェクトを作らない（最初のプロジェクトは利用者が作る）
func TestFirstStartMakesNoProject(t *testing.T) {
	t.Parallel()
	store, err := storage.OpenSQLite(filepath.Join(t.TempDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { store.Close() })
	eng := testEngine(t)
	hub, err := NewHub(store, eng)
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, hub.CloseAll)
	recs, err := store.Records()
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range recs {
		if r.Subject == "@matomezu/taskboard:project" {
			t.Fatalf("a project was made: %v", r)
		}
	}
}

// 追加プラグインは、足したときは無効で（画面は名乗りと文言だけで組み、エンジンはアクション・種類を AI にも出さない）、利用者が設定で有効にすると有効になる。
// 設定を変えると、ホストはエンジンを組み直し、窓に plugins を知らせる（窓は読み直す）
func TestAddedPluginsAreOffUntilEnabled(t *testing.T) {
	t.Parallel()
	web := fstest.MapFS{"index.html": {Data: []byte("<!doctype html>top")}}
	store, err := storage.OpenSQLite(filepath.Join(t.TempDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { store.Close() })
	eng := testEngine(t)
	hub, err := NewHub(store, eng)
	if err != nil {
		t.Fatal(err)
	}
	o := Options{Web: web, Token: "secret", Version: "v1", Hub: hub, Cookies: NewScreenCookies(nil, nil)}
	s := httptest.NewUnstartedServer(withRoutesForTest(Handler(o), o))
	s.Config.RegisterOnShutdown(hub.CloseAll)
	s.Start()
	cookieTestBrowser(t, s, o.Cookies)
	cleanup(t, hub.CloseAll)
	cleanup(t, s.Close)
	hub.SetPluginsDir(filepath.Join(t.TempDir(), "plugins"))
	screen := listen(t, s.URL)
	next(t, screen) // hello
	catalog := func() string { _, c := get(t, s.URL+"/api/ai/catalog", "secret"); return c }
	if got := installAt(t, s, "../../test/added-plugins/ex2"); got != `{"id":"ex2","ok":true}` {
		t.Fatalf("link = %s", got)
	}
	if got := next(t, screen); got != `plugins {"version":1}` {
		t.Fatalf("event = %s", got)
	}
	if _, body := send(t, "GET", s.URL+"/api/data", "", nil); !strings.Contains(body, `"id":"ex2","version":"1.0.0","title":"Example 2","disabled":true`) {
		t.Fatalf("a plugin that was just added is not marked off: %s", body)
	}
	// 無効の物のコードは画面に配らない（画面と同じ権限で動くので、無効の間に動けば自分を有効にできる）
	if code, _ := send(t, "GET", s.URL+"/api/plugins/ex2/ui.js", "", nil); code != http.StatusNotFound {
		t.Fatalf("the ui of an off plugin = %d", code)
	}
	if c := catalog(); strings.Contains(c, `ex2:diamond`) {
		t.Fatalf("an off plugin shows up in the AI catalog: %s", c)
	}
	// 有効にすると、組み直して窓に知らせる
	set := func(ids string) {
		postPerform(t, s.URL, `{"action":"@matomezu/base:settings-set","args":{"values":{"`+enabledPluginsSetting+`":`+ids+`}},"lang":"ja","client":"c1","seq":1}`)
	}
	set(`["ex2"]`)
	next(t, screen) // settings
	if got := next(t, screen); got != `plugins {"version":2}` {
		t.Fatalf("event after enabling = %s", got)
	}
	next(t, screen) // ack
	if c := catalog(); !strings.Contains(c, `ex2:diamond`) {
		t.Fatalf("the enabled plugin is not in the AI catalog")
	}
	if _, body := send(t, "GET", s.URL+"/api/data", "", nil); strings.Contains(body, `"disabled":true`) || !strings.Contains(body, `"ui":"api/plugins/ex2/ui.js?v=2"`) {
		t.Fatalf("an enabled plugin is marked off: %s", body)
	}
	if code, _ := send(t, "GET", s.URL+"/api/plugins/ex2/ui.js", "", nil); code != http.StatusOK {
		t.Fatalf("the ui of an enabled plugin = %d", code)
	}
	// 設定がほかの項目だけ変わっても、組み直さない
	postPerform(t, s.URL, `{"action":"@matomezu/base:settings-set","args":{"values":{"@matomezu/base:skin":"@matomezu/base:dark"}},"lang":"ja","client":"c1","seq":2}`)
	next(t, screen) // settings
	next(t, screen) // ack
	// 無効に戻すと、また組み直す
	set(`[]`)
	next(t, screen) // settings
	if got := next(t, screen); got != `plugins {"version":3}` {
		t.Fatalf("event after disabling = %s", got)
	}
}

// AI がワーカーブックにページを足すと、まだブックが無ければ作ってバックヤードに置く（書庫の全部を渡す頼みは、バックヤードの行も渡す）。2 つ目は同じブックに足す
func TestTheAIAddsAPageToANewWorkerBookInTheBackyard(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	ai := writerAI(t, s.URL)
	add := `{"action":"@matomezu/base:worker-page-add","args":{"type":"@matomezu/drawing:drawing","title":"memo"}}`
	_, first := send(t, "POST", s.URL+"/api/ai/perform", add, ai)
	var done struct {
		Ok     bool
		Result struct{ Book string }
	}
	if json.Unmarshal([]byte(first), &done) != nil || !done.Ok || done.Result.Book == "" {
		t.Fatalf("first worker-page-add = %s", first)
	}
	_, second := send(t, "POST", s.URL+"/api/ai/perform", strings.Replace(add, "memo", "memo 2", 1), ai)
	if !strings.Contains(second, `"book":"`+done.Result.Book+`"`) {
		t.Fatalf("second worker-page-add = %s, want the book %s", second, done.Result.Book)
	}
}

// GET /api/data に窓の id を添えると、その窓が中身を持たないページはページメタだけの行、名乗った物のページは中身ごと。id が無ければ全部を中身ごと
func TestDataForAWindowGivesPageMetaOutsideWhatItHolds(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	a := listen(t, s.URL)
	next(t, a)
	p1 := func(query string) string {
		t.Helper()
		_, data := send(t, "GET", s.URL+"/api/data"+query, "", nil)
		var got struct {
			Pages []struct {
				ID   string          `json:"id"`
				Page json.RawMessage `json:"page"`
			} `json:"pages"`
		}
		if err := json.Unmarshal([]byte(data), &got); err != nil {
			t.Fatal(err)
		}
		for _, p := range got.Pages {
			if p.ID == "p1" {
				return string(p.Page)
			}
		}
		t.Fatalf("no p1 in %s", data)
		return ""
	}
	if got := p1("?client=c1"); !strings.Contains(got, `"unheld":true`) {
		t.Fatalf("p1 before holding = %s", got)
	}
	send(t, "POST", s.URL+"/api/hold", `{"client":"c1","entries":["b1"]}`, nil)
	if got := p1("?client=c1"); strings.Contains(got, `"unheld"`) {
		t.Fatalf("p1 after holding b1 = %s", got)
	}
	if got := p1(""); strings.Contains(got, `"unheld"`) {
		t.Fatalf("p1 without a window = %s", got)
	}
}
