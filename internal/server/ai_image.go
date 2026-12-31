package server

// AI に画像のページの画像と、AI が読める物が指す画像を見せる口（MCP 公開ツール read_image）。AI が頼んだときだけ渡す（重いので read_page には付けない）。
// どのアセットを見せるかはページのタイプが答える（assetsOf。core/assets.ts）。PNG・JPEG・GIF・WebP は、AI の読める大きさ（長い辺と画素の数）に縮めて渡し、
// 縮めずに済む物はそのまま渡す。SVG は文字のまま渡す（長すぎる物は MCP の側で断る）

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"math"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/imageasset"
	xdraw "golang.org/x/image/draw"
	_ "golang.org/x/image/webp"
)

const (
	// aiImageEdge・aiImagePixels は、AI に渡す画像の長い辺（px）と画素の数の上限（どの AI にも同じ、matomezu の決まった上限。細かな字が読め、1 枚が重くなりすぎない大きさ）
	aiImageEdge   = aiwire.AIImageEdge
	aiImagePixels = 1568 * 28 * 28
	// aiImageBytes は、そのまま渡す画像のバイト数の上限（base64 にして 5MB に収まる）
	aiImageBytes = 3_750_000
	// aiImageDecodePixels は、縮めるために開く画像の画素の数の上限（開くと 1 画素あたり数バイトの場所を取る）
	aiImageDecodePixels = 50_000_000
	// aiImageQuality は、縮めて JPEG にするときの質
	aiImageQuality = 85
)

// aiImage は AI に渡す画像（width・height は元の大きさ、sentWidth・sentHeight は渡す大きさ。SVG は svg に文字で）
type aiImage struct {
	OK         bool   `json:"ok"`
	Reason     string `json:"reason,omitempty"`
	Mime       string `json:"mime,omitempty"`
	Width      int    `json:"width,omitempty"`
	Height     int    `json:"height,omitempty"`
	SentWidth  int    `json:"sentWidth,omitempty"`
	SentHeight int    `json:"sentHeight,omitempty"`
	Data       string `json:"data,omitempty"`
	SVG        string `json:"svg,omitempty"`
}

// aiPageImage は、AI に見せるページ（見せない所のページは無い物とする）の画像を AI に渡す形で答える口
func (o Options) aiPageImage(w http.ResponseWriter, r *http.Request) {
	_, page := o.Hub.AIPageOf(r.PathValue("page"))
	if page == nil {
		http.Error(w, "no such page", http.StatusNotFound)
		return
	}
	area, scale, ok := drawArgsOf(r)
	if !ok {
		http.Error(w, "bad area or scale", http.StatusBadRequest)
		return
	}
	if area != nil && (area.W*scale > aiImageEdge || area.H*scale > aiImageEdge) {
		writeJSON(w, aiImage{Reason: aiwire.ImageTooLarge})
		return
	}
	used, err := o.Hub.engine.AssetsInUse([]json.RawMessage{page}, nil, nil, nil)
	switch {
	case err != nil:
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	// 範囲を名指さず、画像を 1 つ見せるページ（画像のページ）は、その画像を渡す。ほかは描いて渡す
	case area != nil || !used.Sure || len(used.IDs) != 1:
		var head struct {
			ID string `json:"id"`
		}
		_ = json.Unmarshal(page, &head)
		writeJSON(w, o.drawPage(r.Context(), head.ID, area, scale))
		return
	}
	a, err := o.Hub.Asset(used.IDs[0])
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if a == nil {
		writeJSON(w, aiImage{Reason: aiwire.ImageMissing})
		return
	}
	writeJSON(w, imageForAI(a.Mime, a.Width, a.Height, a.Bytes))
}

// drawArgsOf は、頼みの area（x,y,w,h。px）と scale（無ければ 1）。どちらも数で、area の幅と高さと scale は正、scale は上限まで
func drawArgsOf(r *http.Request) (*DrawArea, float64, bool) {
	q := r.URL.Query()
	scale := 1.0
	if s := q.Get("scale"); s != "" {
		v, err := strconv.ParseFloat(s, 64)
		if err != nil || !(v > 0) || v > drawMaxScale {
			return nil, 0, false
		}
		scale = v
	}
	a := q.Get("area")
	if a == "" {
		return nil, scale, q.Get("scale") == ""
	}
	parts := strings.Split(a, ",")
	if len(parts) != 4 {
		return nil, 0, false
	}
	var n [4]float64
	for i, p := range parts {
		v, err := strconv.ParseFloat(p, 64)
		if err != nil || math.IsNaN(v) || math.IsInf(v, 0) {
			return nil, 0, false
		}
		n[i] = v
	}
	if !(n[2] > 0) || !(n[3] > 0) {
		return nil, 0, false
	}
	return &DrawArea{X: n[0], Y: n[1], W: n[2], H: n[3]}, scale, true
}

// aiAssetImage は、AI が読めるページかレコードが指すアセット（画像の id）の画像を AI に渡す形で答える口。どれからも指されない物は無い物とする（404）
func (o Options) aiAssetImage(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("asset")
	seen, err := o.Hub.aiSeesAsset(id)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if !seen {
		http.Error(w, "no such image", http.StatusNotFound)
		return
	}
	a, err := o.Hub.Asset(id)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if a == nil {
		writeJSON(w, aiImage{Reason: aiwire.ImageMissing})
		return
	}
	writeJSON(w, imageForAI(a.Mime, a.Width, a.Height, a.Bytes))
}

// aiSeesAsset は、アセット id を、AI が読めるページ（aiSeesPage）か、AI に見せる種類のレコードか、それらのアノテーションが指すか
// （指す物はページのタイプ・レコードの種類・アノテーションの種類が答える。答えられない物が在っても、答えた物の中に在れば指すとする）
func (h *Hub) aiSeesAsset(id string) (bool, error) {
	// 数えるのはエンジンに通すので重い。集めるのだけ鍵を持ち、数える間はほかを止めない
	h.mu.Lock()
	p := h.pointingBodies(h.aiSeesPage, func(id string) bool { return !h.outOfSight(id) }, func(subject, _ string) bool { return h.kinds[subject].AI }, allAnnotations)
	h.mu.Unlock()
	used, err := h.assetsInUse(p, nil)
	if err != nil {
		return false, err
	}
	return slices.Contains(used.IDs, id), nil
}

// imageForAI は、置き場の画像（種類 mime・幅 width・高さ height・中身 b）を AI に渡す形にする。JPEG は EXIF の向きを当てて渡す（向きの付いた物は、そのままでなく作り直す）
func imageForAI(mime string, width, height int, b []byte) aiImage {
	if mime == "image/svg+xml" {
		return aiImage{OK: true, Mime: mime, Width: width, Height: height, SVG: string(b)}
	}
	o := 1
	if mime == "image/jpeg" {
		o = imageasset.EXIFOrientation(b)
	}
	sw, sh := fitForAI(width, height)
	if o == 1 && sw == width && sh == height && len(b) <= aiImageBytes {
		return aiImage{OK: true, Mime: mime, Width: width, Height: height, SentWidth: sw, SentHeight: sh, Data: base64.StdEncoding.EncodeToString(b)}
	}
	if width*height > aiImageDecodePixels {
		return aiImage{Reason: aiwire.ImageTooLarge}
	}
	src, _, err := image.Decode(bytes.NewReader(b))
	if err != nil {
		return aiImage{Reason: aiwire.ImageUnread}
	}
	// 幅と高さは画素から引き直す（置き場の幅と高さを当てにしない）。向きを当てた見える大きさで収め、縮めてから向きを当てる（縮めた後の方が画素が少ない）
	width, height = src.Bounds().Dx(), src.Bounds().Dy()
	if imageasset.SwapsDimensions(o) {
		width, height = height, width
	}
	sw, sh = fitForAI(width, height)
	pw, ph := sw, sh
	if imageasset.SwapsDimensions(o) {
		pw, ph = sh, sw
	}
	small := image.NewRGBA(image.Rect(0, 0, pw, ph))
	xdraw.CatmullRom.Scale(small, small.Bounds(), src, src.Bounds(), xdraw.Src, nil)
	dst, _ := imageasset.Oriented(small, o).(*image.RGBA)
	if dst == nil {
		dst = small
	}
	out, sentMime, err := encodeForAI(dst, mime == "image/jpeg")
	if err != nil {
		return aiImage{Reason: aiwire.ImageUnread}
	}
	return aiImage{OK: true, Mime: sentMime, Width: width, Height: height, SentWidth: sw, SentHeight: sh, Data: base64.StdEncoding.EncodeToString(out)}
}

// fitForAI は、幅 w・高さ h の画像を、比を保って AI に渡す大きさの上限に収めた大きさ（収まっていれば同じ。大きくはしない）
func fitForAI(w, h int) (int, int) {
	scale := 1.0
	if long := max(w, h); long > aiImageEdge {
		scale = float64(aiImageEdge) / float64(long)
	}
	if px := float64(w) * float64(h) * scale * scale; px > aiImagePixels {
		scale *= math.Sqrt(aiImagePixels / px)
	}
	if scale >= 1 {
		return w, h
	}
	return max(1, int(float64(w)*scale)), max(1, int(float64(h)*scale))
}

// encodeForAI は、縮めた画像 img を渡す形にする。写真（元が JPEG）は JPEG、ほかは PNG で、PNG がそのまま渡す上限を超えれば JPEG（透ける所は白に）
func encodeForAI(img *image.RGBA, photo bool) ([]byte, string, error) {
	var buf bytes.Buffer
	if !photo {
		if err := png.Encode(&buf, img); err != nil {
			return nil, "", err
		}
		if buf.Len() <= aiImageBytes {
			return buf.Bytes(), "image/png", nil
		}
		buf.Reset()
	}
	flat := image.NewRGBA(img.Bounds())
	xdraw.Draw(flat, flat.Bounds(), image.NewUniform(color.White), image.Point{}, xdraw.Src)
	xdraw.Draw(flat, flat.Bounds(), img, image.Point{}, xdraw.Over)
	if err := jpeg.Encode(&buf, flat, &jpeg.Options{Quality: aiImageQuality}); err != nil {
		return nil, "", err
	}
	return buf.Bytes(), "image/jpeg", nil
}
