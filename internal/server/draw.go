package server

// AI に頼まれて、ページを描いた画像を渡す（MCP 公開ツール read_image）。
// 常駐が見えない形でブラウザを起こし（Options.Shoot）、裏窓の役の画面 cookie で画面を裏窓として開かせて撮る。
// 画面は、描き終えたら描いた矩形を知らせる。それまで画面の読み込み（hold の口）を終えさせないので、ブラウザは描き終えてから撮る。
// 知らせが来なければ、絵を返さずに断る

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/png"
	"math"
	"net/http"
	"os"
	"sync"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	xdraw "golang.org/x/image/draw"
)

const (
	// drawWindow は、ページ全体を描くときの窓の 1 辺（px）。画面はページ全体をこの中に縮めて描く
	drawWindow = aiImageEdge
	// drawTimeout は、1 枚を描いて撮るのを待つ長さ
	drawTimeout = 30 * time.Second
	// drawMaxScale は、切り抜いた所を大きくする倍率の上限
	drawMaxScale = aiwire.DrawMaxScale
)

// DrawArea は、ページの中の切り抜く所（read_page の placed と同じ、ページの紙の左上からの px）
type DrawArea struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
	W float64 `json:"w"`
	H float64 `json:"h"`
}

// drawSpec は、裏窓に渡す描く物
type drawSpec struct {
	Page   string    `json:"page"`
	Area   *DrawArea `json:"area,omitempty"`
	Scale  float64   `json:"scale"`
	Width  int       `json:"width"` // 窓の大きさ
	Height int       `json:"height"`
	Lang   string    `json:"lang,omitempty"` // 利用者の今の言語（Hub.UserLang。知らなければ無し。設定で選んだ言語はこれより先）
}

// drawReport は、画面が知らせる描き終えた結果（描いた矩形か、描けない理由）
type drawReport struct {
	X     float64 `json:"x"`
	Y     float64 `json:"y"`
	W     float64 `json:"w"`
	H     float64 `json:"h"`
	Error string  `json:"error,omitempty"`
}

// pageShot は、描いている 1 枚
type pageShot struct {
	spec   drawSpec
	once   sync.Once
	done   chan struct{} // 描き終えたと知らせたら閉じる
	report drawReport
}

// Drawings は、描いている物（1 枚ずつ描く）
type Drawings struct {
	one   chan struct{} // 描いている間だけ入っている（1 枚ずつ描く。見えないブラウザをいくつも起こさない）
	mu    sync.Mutex
	shots map[string]*pageShot
}

// NewDrawings は、描いている物の空の表
func NewDrawings() *Drawings { return &Drawings{one: make(chan struct{}, 1)} }

func (d *Drawings) add(spec drawSpec) (string, *pageShot) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.shots == nil {
		d.shots = map[string]*pageShot{}
	}
	id := randomHex()
	g := &pageShot{spec: spec, done: make(chan struct{})}
	d.shots[id] = g
	return id, g
}

func (d *Drawings) of(id string) *pageShot {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.shots[id]
}

func (d *Drawings) drop(id string) {
	d.mu.Lock()
	defer d.mu.Unlock()
	delete(d.shots, id)
}

// drawPage は、ページ page を描いた画像を AI に渡す形で返す（area を渡せばそこだけを scale 倍で。断るときは Reason）
func (o Options) drawPage(ctx context.Context, page string, area *DrawArea, scale float64) aiImage {
	if o.Shoot == nil {
		return aiImage{Reason: aiwire.ImageNoBrowser}
	}
	spec := drawSpec{Page: page, Scale: scale, Width: drawWindow, Height: drawWindow, Lang: o.Hub.UserLang()}
	if area != nil {
		spec.Area = area
		spec.Width, spec.Height = int(math.Ceil(area.W*scale)), int(math.Ceil(area.H*scale))
	}
	// 前の物を描き終えるまで待つ（頼んだ側が諦めたら描かない）
	select {
	case o.Drawings.one <- struct{}{}:
		defer func() { <-o.Drawings.one }()
	case <-ctx.Done():
		return aiImage{Reason: aiwire.ImageNotDrawn}
	}
	id, g := o.Drawings.add(spec)
	defer o.Drawings.drop(id)
	defer o.Cookies.DropDraw(id)
	code := o.Cookies.NewDrawCode(id)
	ctx, cancel := context.WithTimeout(ctx, drawTimeout)
	defer cancel()
	shot, err := o.Shoot(ctx, o.URL+"draw?code="+code, spec.Width, spec.Height)
	switch {
	case errors.Is(err, ErrNoBrowser):
		return aiImage{Reason: aiwire.ImageNoBrowser}
	case err != nil:
		fmt.Fprintln(os.Stderr, stamp(), "draw page", page+":", err)
		return aiImage{Reason: aiwire.ImageNotDrawn}
	}
	select {
	case <-g.done:
	default:
		return aiImage{Reason: aiwire.ImageNotDrawn}
	}
	if g.report.Error != "" {
		return aiImage{Reason: aiwire.ImageCannotDraw}
	}
	cut, err := cropPNG(shot, g.report)
	if err != nil {
		fmt.Fprintln(os.Stderr, stamp(), "draw page", page+":", err)
		return aiImage{Reason: aiwire.ImageNotDrawn}
	}
	b := cut.Bounds()
	var buf bytes.Buffer
	if err := png.Encode(&buf, cut); err != nil {
		return aiImage{Reason: aiwire.ImageNotDrawn}
	}
	return imageForAI("image/png", b.Dx(), b.Dy(), buf.Bytes())
}

// ErrNoBrowser は、Shoot が見えない形で起こせるブラウザを見つけられないときに返す（cmd/matomezu が browser.ErrNoHeadless を包む）
var ErrNoBrowser = errors.New("no browser to draw with")

// cropPNG は、撮った PNG から描いた矩形を切り抜く（窓の外にはみ出す分は捨てる）
func cropPNG(shot []byte, r drawReport) (image.Image, error) {
	img, err := png.Decode(bytes.NewReader(shot))
	if err != nil {
		return nil, err
	}
	rect := image.Rect(int(math.Floor(r.X)), int(math.Floor(r.Y)), int(math.Ceil(r.X+r.W)), int(math.Ceil(r.Y+r.H))).Intersect(img.Bounds())
	if rect.Empty() {
		return nil, errors.New("the drawn area is empty")
	}
	out := image.NewRGBA(image.Rect(0, 0, rect.Dx(), rect.Dy()))
	xdraw.Copy(out, image.Point{}, img, rect, xdraw.Src, nil)
	return out, nil
}

// giveDrawCookie は GET /draw?code=…。裏窓の役のコードを受け付けて鍵を cookie に置き、裏窓の画面へ移す
func (o Options) giveDrawCookie(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	secret, shot, ok := o.Cookies.RedeemDraw(r.URL.Query().Get("code"))
	if !ok {
		http.Error(w, "the draw code is not valid", http.StatusForbidden)
		return
	}
	setScreenCookie(w, r, secret)
	http.Redirect(w, r, "/?draw="+shot, http.StatusSeeOther)
}

// drawingOf は、裏窓の役の鍵が名指す描く物（口の道の shot と合わなければ 404 で答えて nil）
func (o Options) drawingOf(w http.ResponseWriter, r *http.Request) *pageShot {
	id := r.PathValue("shot")
	if o.Cookies.drawShotOf(cookieSecret(r)) != id {
		http.Error(w, "no such drawing", http.StatusNotFound)
		return nil
	}
	g := o.Drawings.of(id)
	if g == nil {
		http.Error(w, "no such drawing", http.StatusNotFound)
	}
	return g
}

// drawSpecAPI は GET /api/draw/{shot}: 描く物
func (o Options) drawSpecAPI(w http.ResponseWriter, r *http.Request) {
	if g := o.drawingOf(w, r); g != nil {
		writeJSON(w, g.spec)
	}
}

// drawHold は GET /api/draw/{shot}/hold: 描き終えたと知らせるまで答えない（画面はこれを読み込みに入れ、ブラウザが撮るのを待たせる）
func (o Options) drawHold(w http.ResponseWriter, r *http.Request) {
	g := o.drawingOf(w, r)
	if g == nil {
		return
	}
	select {
	case <-g.done:
	case <-r.Context().Done():
		return
	}
	w.Header().Set("Content-Type", "image/svg+xml")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write([]byte(`<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>`))
}

// drawDone は POST /api/draw/{shot}/drawn（本文 drawReport）: 描き終えた
func (o Options) drawDone(w http.ResponseWriter, r *http.Request) {
	g := o.drawingOf(w, r)
	if g == nil {
		return
	}
	var rep drawReport
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&rep); err != nil {
		http.Error(w, "bad report", http.StatusBadRequest)
		return
	}
	g.once.Do(func() {
		g.report = rep
		close(g.done)
	})
	writeJSON(w, map[string]bool{"ok": true})
}
