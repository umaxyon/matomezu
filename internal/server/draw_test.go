package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// fakeDrawer は、見えないブラウザの代わり: 裏窓の役のコードで cookie を受け、描く物を読み、hold を読み込みに入れて、report が返す結果を知らせてから撮る。
// 撮った絵は窓の大きさの PNG。base は常駐の URL（Shoot を渡すときには分からないので、あとで入れる）。seen は描くあいだに確かめる事（裏窓の役の鍵のクライアントと常駐の URL を渡す）
type fakeDrawer struct {
	base   *string
	report func(spec drawSpec) *drawReport // nil なら知らせない
	seen   func(c *http.Client, base string)
	mu     sync.Mutex
	specs  []drawSpec
}

func (f *fakeDrawer) shoot(ctx context.Context, u string, width, height int) ([]byte, error) {
	parsed, err := url.Parse(u)
	if err != nil {
		return nil, err
	}
	base := *f.base
	jar, _ := cookiejar.New(nil)
	c := &http.Client{Jar: jar, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := c.Get(base + "/draw?" + parsed.RawQuery)
	if err != nil {
		return nil, err
	}
	res.Body.Close()
	where, _ := url.Parse(res.Header.Get("Location"))
	shot := where.Query().Get("draw")
	if res.StatusCode != http.StatusSeeOther || shot == "" {
		return nil, fmt.Errorf("draw = %d %s", res.StatusCode, res.Header.Get("Location"))
	}
	res, err = c.Get(base + "/api/draw/" + shot)
	if err != nil {
		return nil, err
	}
	var spec drawSpec
	err = json.NewDecoder(res.Body).Decode(&spec)
	res.Body.Close()
	if err != nil {
		return nil, err
	}
	f.mu.Lock()
	f.specs = append(f.specs, spec)
	f.mu.Unlock()
	if spec.Width != width || spec.Height != height {
		return nil, fmt.Errorf("the window %dx%d is not the spec %+v", width, height, spec)
	}
	if f.seen != nil {
		f.seen(c, base)
	}
	held := make(chan error, 1)
	go func() {
		req, _ := http.NewRequestWithContext(ctx, "GET", base+"/api/draw/"+shot+"/hold", nil)
		res, err := c.Do(req)
		if err == nil {
			res.Body.Close()
		}
		held <- err
	}()
	if rep := f.report(spec); rep != nil {
		body, _ := json.Marshal(rep)
		req, _ := http.NewRequest("POST", base+"/api/draw/"+shot+"/drawn", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		res, err := c.Do(req)
		if err != nil {
			return nil, err
		}
		res.Body.Close()
		if err := <-held; err != nil {
			return nil, err
		}
	}
	img := image.NewRGBA(image.Rect(0, 0, width, height))
	for y := range height {
		for x := range width {
			img.Set(x, y, color.RGBA{uint8(x), uint8(y), 128, 255})
		}
	}
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes(), nil
}

// drawWorld は、ページを描ける常駐（Shoot は shoot）
func drawWorld(t *testing.T, shoot func(*string) func(context.Context, string, int, int) ([]byte, error)) (string, *Hub) {
	t.Helper()
	base := new(string)
	o := Options{}
	if shoot != nil {
		o.Shoot = shoot(base)
	}
	s, h := newServerOn(t, o, joinStore(t))
	*base = s.URL
	return s.URL, h
}

func drawer(f *fakeDrawer) func(*string) func(context.Context, string, int, int) ([]byte, error) {
	return func(base *string) func(context.Context, string, int, int) ([]byte, error) {
		f.base = base
		return f.shoot
	}
}

func drawnImage(t *testing.T, at, page, query string) (int, aiImage) {
	t.Helper()
	code, body := send(t, "GET", at+"/api/ai/pages/"+page+"/image"+query, "", map[string]string{"Authorization": "Bearer secret", "Cookie": ""})
	var got aiImage
	if code == 200 {
		if err := json.Unmarshal([]byte(body), &got); err != nil {
			t.Fatalf("image = %s", body)
		}
	}
	return code, got
}

// エンドポイント(MCP): 画像のページでないページは、見えないブラウザに描かせて撮り、画面が知らせた矩形で切り抜いて渡す。
// 範囲を渡せばそこだけを倍率で描く窓にし、渡さなければページ全体を収める窓にする
func TestAIReadsADrawnPage(t *testing.T) {
	t.Parallel()
	f := &fakeDrawer{report: func(spec drawSpec) *drawReport { return &drawReport{W: 300, H: 200} }}
	at, h := drawWorld(t, drawer(f))
	page := firstPageOfNewBook(t, h)
	code, got := drawnImage(t, at, page, "")
	if code != 200 || !got.OK || got.Mime != "image/png" || got.Width != 300 || got.Height != 200 {
		t.Fatalf("whole page = %d %+v", code, got)
	}
	code, got = drawnImage(t, at, page, "?area=10,20,100,50&scale=2")
	if code != 200 || !got.OK {
		t.Fatalf("area = %d %+v", code, got)
	}
	f.mu.Lock()
	specs := f.specs
	f.mu.Unlock()
	if len(specs) != 2 || specs[0].Page != page || specs[0].Area != nil || specs[0].Width != drawWindow || specs[0].Height != drawWindow {
		t.Fatalf("specs = %+v", specs)
	}
	if a := specs[1].Area; a == nil || *a != (DrawArea{X: 10, Y: 20, W: 100, H: 50}) || specs[1].Scale != 2 || specs[1].Width != 200 || specs[1].Height != 100 {
		t.Fatalf("the area spec = %+v", specs[1])
	}
}

// 描けないとき: ブラウザが無い・画面が描けないと知らせた・知らせずに撮れた・撮れなかった。範囲の引数が違う・大きすぎる
func TestAIDrawingRefusals(t *testing.T) {
	t.Parallel()
	at, h := drawWorld(t, nil)
	page := firstPageOfNewBook(t, h)
	if _, got := drawnImage(t, at, page, ""); got.Reason != "no-browser" {
		t.Errorf("no Shoot = %+v", got)
	}
	cases := map[string]struct {
		shoot  func(*string) func(context.Context, string, int, int) ([]byte, error)
		reason string
	}{
		"no browser": {func(*string) func(context.Context, string, int, int) ([]byte, error) {
			return func(context.Context, string, int, int) ([]byte, error) {
				return nil, fmt.Errorf("%w: none", ErrNoBrowser)
			}
		}, "no-browser"},
		"failed": {func(*string) func(context.Context, string, int, int) ([]byte, error) {
			return func(context.Context, string, int, int) ([]byte, error) { return nil, errors.New("crashed") }
		}, "not-drawn"},
		"not told":    {drawer(&fakeDrawer{report: func(drawSpec) *drawReport { return nil }}), "not-drawn"},
		"cannot draw": {drawer(&fakeDrawer{report: func(drawSpec) *drawReport { return &drawReport{Error: "cannot-draw"} }}), "cannot-draw"},
		"empty":       {drawer(&fakeDrawer{report: func(drawSpec) *drawReport { return &drawReport{X: 5000, Y: 5000, W: 1, H: 1} }}), "not-drawn"},
	}
	for name, c := range cases {
		at, h := drawWorld(t, c.shoot)
		if code, got := drawnImage(t, at, firstPageOfNewBook(t, h), ""); code != 200 || got.OK || got.Reason != c.reason {
			t.Errorf("%s = %d %+v; want %s", name, code, got, c.reason)
		}
	}
	for _, q := range []string{"?scale=2", "?area=0,0,10", "?area=0,0,0,10", "?area=a,0,10,10", "?area=0,0,10,10&scale=0", "?area=0,0,10,10&scale=5"} {
		if code, _ := drawnImage(t, at, page, q); code != 400 {
			t.Errorf("%s = %d; want 400", q, code)
		}
	}
	if code, got := drawnImage(t, at, page, "?area=0,0,1000,100&scale=2"); code != 200 || got.Reason != "too-large" {
		t.Errorf("too large = %d %+v", code, got)
	}
}

// 裏窓の役の鍵: 読む口（ブックとプラグインのファイルと画像）と描く口だけを通し、利用者の口と知らせの口は断る。
// コードは 1 度だけ使え、描き終えたら鍵も効かない。鍵は覚えず、ブラウザの一覧に出ない
func TestTheDrawKeyReadsOnly(t *testing.T) {
	t.Parallel()
	var problems []string
	var kept *http.Client
	cookies := NewScreenCookies(nil, nil)
	f := &fakeDrawer{report: func(drawSpec) *drawReport { return &drawReport{W: 10, H: 10} }}
	routes := screenRoutes(t)
	f.seen = func(c *http.Client, base string) {
		kept = c
		// 裏窓の役の鍵は、screenForDrawing と drawOnly で包んだ口だけを通す（drawOnly の口は、ほかの描く物の id なので無い物）
		for _, rt := range routes {
			req, _ := http.NewRequest(rt.method, base+rt.path, strings.NewReader(`{}`))
			req.Header.Set("Content-Type", "application/json")
			if rt.path == "/api/assets" || rt.path == "/api/screen-plugins/stage-zip" || rt.path == "/api/archive/preview" || rt.path == "/api/archive/import" {
				req.Header.Set("Content-Type", octetStream)
			}
			res, err := c.Do(req)
			if err != nil {
				problems = append(problems, rt.pattern+": "+err.Error())
				continue
			}
			body, _ := io.ReadAll(res.Body)
			res.Body.Close()
			refused := res.StatusCode == 403 && strings.TrimSpace(string(body)) == "cookie-required"
			if pass := rt.wrap == "screenForDrawing" || rt.wrap == "drawOnly"; pass == refused {
				problems = append(problems, fmt.Sprintf("%s (%s) with the draw key = %d %s", rt.pattern, rt.wrap, res.StatusCode, body))
			}
		}
		if n := len(cookies.Browsers("")); n != 1 {
			problems = append(problems, fmt.Sprintf("browsers = %d; want only the test browser", n))
		}
	}
	base := new(string)
	f.base = base
	s, h := newServerOn(t, Options{Shoot: f.shoot, Cookies: cookies}, joinStore(t))
	*base = s.URL
	if _, got := drawnImage(t, s.URL, firstPageOfNewBook(t, h), ""); !got.OK {
		t.Fatalf("draw = %+v", got)
	}
	for _, p := range problems {
		t.Error(p)
	}
	if kept == nil {
		t.Fatal("the drawer did not run")
	}
	if res, err := kept.Get(s.URL + "/api/data"); err != nil || res.StatusCode == 200 {
		t.Errorf("the draw key after drawing = %v %v", err, res)
	} else {
		res.Body.Close()
	}
	code := cookies.NewDrawCode("x")
	if _, _, ok := cookies.RedeemDraw(code); !ok {
		t.Fatal("the first redeem failed")
	}
	if _, _, ok := cookies.RedeemDraw(code); ok {
		t.Error("a draw code redeemed twice")
	}
}

// 利用者の今の言語: 窓が見ているものと一緒に知らせた言語を、裏窓の描く物と、言語を設定していないときの常駐が作る文（参加を伝える文・セッションの名前）に使う。窓を閉じても覚えている
func TestTheUserLanguageReachesTheBackWindowAndTheEngine(t *testing.T) {
	t.Parallel()
	f := &fakeDrawer{report: func(spec drawSpec) *drawReport { return &drawReport{W: 300, H: 200} }}
	at, h := drawWorld(t, drawer(f))
	page := firstPageOfNewBook(t, h)
	lastLang := func() string {
		f.mu.Lock()
		defer f.mu.Unlock()
		return f.specs[len(f.specs)-1].Lang
	}
	if code, got := drawnImage(t, at, page, ""); code != 200 || !got.OK || lastLang() != "" {
		t.Fatalf("no window = %d %+v %q", code, got, lastLang())
	}
	ctx, closeWindow := context.WithCancel(context.Background())
	defer closeWindow()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, at+"/api/events", nil)
	req.Header.Set("Cookie", testCookie(at))
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if code, body := send(t, "POST", at+"/api/view", `{"client":"c1","view":{},"focused":true,"seq":1,"lang":"ja"}`, nil); code != 200 {
		t.Fatalf("view = %d %s", code, body)
	}
	if code, got := drawnImage(t, at, page, ""); code != 200 || !got.OK || lastLang() != "ja" {
		t.Fatalf("with a window = %d %+v %q", code, got, lastLang())
	}
	if got := h.userJoinedText(aiwire.Welcome{Workroom: "ひよこ"}); got != "matomezu に参加しました。ワークルーム名: ひよこ" {
		t.Fatalf("joined = %q", got)
	}
	if got, ok, err := h.engine.LeftTitle(nil, h.UserLang(), "ひよこ", nil); err != nil || !ok || got != "ひよこ（外れた）" {
		t.Fatalf("left title = %q %v %v", got, ok, err)
	}
	closeWindow()
	deadline := time.Now().Add(10 * time.Second)
	for gone := false; !gone; {
		if time.Now().After(deadline) {
			t.Fatal("the window did not leave")
		}
		h.mu.Lock()
		gone = len(h.clients) == 0
		h.mu.Unlock()
		time.Sleep(time.Millisecond)
	}
	if code, got := drawnImage(t, at, page, ""); code != 200 || !got.OK || lastLang() != "ja" {
		t.Fatalf("after the window = %d %+v %q", code, got, lastLang())
	}
}

// 利用者の今の言語は、最後にフォーカスされた窓の言語。古い番号の知らせの言語は捨て、窓が無ければ最後に知らせた言語
func TestTheUserLanguageIsTheFocusedWindows(t *testing.T) {
	t.Parallel()
	h, err := NewHub(joinStore(t), testEngine(t))
	if err != nil {
		t.Fatal(err)
	}
	a, b := h.Join(""), h.Join("")
	<-a.ch
	<-b.ch
	h.SetView(a.id, json.RawMessage(`{}`), Locks{}, nil, "ko", true, 2)
	h.SetView(b.id, json.RawMessage(`{}`), Locks{}, nil, "zh-CN", true, 1)
	if got := h.UserLang(); got != "zh-CN" {
		t.Fatalf("focused b = %q", got)
	}
	h.SetView(a.id, json.RawMessage(`{}`), Locks{}, nil, "ja", true, 1)
	if got := h.UserLang(); got != "ko" {
		t.Fatalf("a stale view = %q", got)
	}
	h.SetView(b.id, json.RawMessage(`{}`), Locks{}, nil, "", false, 2)
	if got := h.UserLang(); got != "ko" {
		t.Fatalf("focused a = %q", got)
	}
	h.Leave(a.conn)
	h.Leave(b.conn)
	// 最後に届いたのは b の zh-CN（a の ja は古い番号で捨てた）
	if got := h.UserLang(); got != "zh-CN" {
		t.Fatalf("no window = %q", got)
	}
}
