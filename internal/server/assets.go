package server

// アセットの口: 画面と AI から画像のバイト列を受けて置き場に入れ（アクションの外。返す id をページが page-create で指すか、利用者の設定の値が指す）、画面に配る。
// 受けるのは中身で見分けた PNG・JPEG・GIF・WebP・SVG だけ。SVG は許す要素と属性の表で落としてから置く（imageasset.CleanSVG）。
// id は置く中身の sha256 なので、同じ画像は 1 つで、ほかのマシンでも同じ id。縮めない

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"os"
	"regexp"
	"slices"
	"strconv"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/imageasset"
	"github.com/umaxyon/matomezu/internal/storage"
)

// アセット 1 つの大きさの上限と、受けない理由（画面と AI に返す。名前空間を付けない土台の言葉。MCP と同じ値なので aiwire に置く）
const (
	maxAsset      = aiwire.MaxAsset
	assetTooLarge = aiwire.AssetTooLarge
	assetNotImage = aiwire.AssetNotImage
)

// assetIDPattern は、アセットの id の形（sha256 の 16 進）
var assetIDPattern = regexp.MustCompile(`^[0-9a-f]{64}$`)

// assetInfo は、置いたアセットの id・種類・幅・高さ（画面と AI に返す）
type assetInfo struct {
	Asset  string `json:"asset"`
	Mime   string `json:"mime"`
	Width  int    `json:"width"`
	Height int    `json:"height"`
}

// refusedAsset は、受けなかった訳
type refusedAsset struct{ reason string }

func (r refusedAsset) Error() string { return r.reason }

// ImportAsset は、画像のバイト列 b を見分けて置き場に入れる（在れば同じ物を返す）。受けなければ refusedAsset
func (h *Hub) ImportAsset(b []byte) (assetInfo, error) {
	a, err := readAsset(b)
	if err != nil {
		return assetInfo{}, err
	}
	if err := h.store.PutAsset(a); err != nil {
		return assetInfo{}, err
	}
	return assetInfo{a.ID, a.Mime, a.Width, a.Height}, nil
}

// readAsset は、画像のバイト列 b を見分けて、置き場に入れる形にする（まだ入れない）。受けなければ refusedAsset
func readAsset(b []byte) (storage.Asset, error) {
	if len(b) > maxAsset {
		return storage.Asset{}, refusedAsset{assetTooLarge}
	}
	a, ok := readImage(b)
	if !ok {
		return storage.Asset{}, refusedAsset{assetNotImage}
	}
	sum := sha256.Sum256(a.Bytes)
	a.ID = hex.EncodeToString(sum[:])
	a.CreatedAt = stamp()
	return a, nil
}

// Asset は id のアセット（無ければ nil）
func (h *Hub) Asset(id string) (*storage.Asset, error) {
	if !assetIDPattern.MatchString(id) {
		return nil, nil
	}
	return h.store.Asset(id)
}

// readImage は、b を中身で見分け、置く形（SVG は落とした後の物）と種類・幅・高さ（JPEG は EXIF の向きを当てた、見える大きさ）にする
func readImage(b []byte) (storage.Asset, bool) {
	switch {
	case bytes.HasPrefix(b, []byte("\x89PNG\r\n\x1a\n")):
		return rasterOf(b, "image/png")
	case bytes.HasPrefix(b, []byte("\xff\xd8\xff")):
		return rasterOf(b, "image/jpeg")
	case bytes.HasPrefix(b, []byte("GIF87a")), bytes.HasPrefix(b, []byte("GIF89a")):
		return rasterOf(b, "image/gif")
	case len(b) >= 12 && bytes.Equal(b[0:4], []byte("RIFF")) && bytes.Equal(b[8:12], []byte("WEBP")):
		w, h, ok := webpSize(b)
		return storage.Asset{Mime: "image/webp", Width: w, Height: h, Bytes: b}, ok
	}
	clean, w, h, ok := imageasset.CleanSVG(b)
	if !ok {
		return storage.Asset{}, false
	}
	return storage.Asset{Mime: "image/svg+xml", Width: w, Height: h, Bytes: clean}, true
}

func rasterOf(b []byte, mime string) (storage.Asset, bool) {
	c, _, err := image.DecodeConfig(bytes.NewReader(b))
	if err != nil || c.Width <= 0 || c.Height <= 0 {
		return storage.Asset{}, false
	}
	w, h := c.Width, c.Height
	if mime == "image/jpeg" && imageasset.SwapsDimensions(imageasset.EXIFOrientation(b)) {
		w, h = h, w
	}
	return storage.Asset{Mime: mime, Width: w, Height: h, Bytes: b}, true
}

// webpSize は、WebP の幅と高さ（VP8・VP8L・VP8X の頭から読む）
func webpSize(b []byte) (int, int, bool) {
	if len(b) < 30 {
		return 0, 0, false
	}
	chunk, data := string(b[12:16]), b[20:]
	switch chunk {
	case "VP8 ":
		if len(data) < 10 || !bytes.Equal(data[3:6], []byte{0x9d, 0x01, 0x2a}) {
			return 0, 0, false
		}
		w := int(binary.LittleEndian.Uint16(data[6:8]) & 0x3fff)
		h := int(binary.LittleEndian.Uint16(data[8:10]) & 0x3fff)
		return w, h, w > 0 && h > 0
	case "VP8L":
		if len(data) < 5 || data[0] != 0x2f {
			return 0, 0, false
		}
		bits := binary.LittleEndian.Uint32(data[1:5])
		return int(bits&0x3fff) + 1, int((bits>>14)&0x3fff) + 1, true
	case "VP8X":
		if len(data) < 10 {
			return 0, 0, false
		}
		w := int(data[4]) | int(data[5])<<8 | int(data[6])<<16
		h := int(data[7]) | int(data[8])<<8 | int(data[9])<<16
		return w + 1, h + 1, true
	}
	return 0, 0, false
}

// importAsset は、本文の画像のバイト列を置き場に入れる口（エンドポイント(画面)とエンドポイント(MCP)で同じ）。受けなければ ok false と訳を返す
func (o Options) importAsset(w http.ResponseWriter, r *http.Request) {
	b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxAsset+1))
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		writeJSON(w, map[string]any{"ok": false, "reason": assetTooLarge})
		return
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	info, err := o.Hub.ImportAsset(b)
	var refused refusedAsset
	if errors.As(err, &refused) {
		writeJSON(w, map[string]any{"ok": false, "reason": refused.reason})
		return
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{"ok": true, "asset": info.Asset, "mime": info.Mime, "width": info.Width, "height": info.Height})
}

// importAIAsset は、AI が画像を置く口（ワークルームに入った AI だけ。参加が確定していない AI は、アクションと同じ理由で断る）
func (o Options) importAIAsset(w http.ResponseWriter, r *http.Request) {
	if reason, detail := o.Hub.assetRefusal(participantOf(r)); reason != "" {
		writeJSON(w, map[string]any{"ok": false, "reason": reason, "detail": detail})
		return
	}
	o.importAsset(w, r)
}

// serveAsset は、アセットの中身を配る口（中身は id で決まり変わらないので、ずっと使い回させる。SVG はスクリプトも外への読み込みも効かせない）。
// ビジターには、見せる物が指すアセットだけを返し、ほかは無いと答える（VisitorSeesAsset）
func (o Options) serveAsset(w http.ResponseWriter, r *http.Request) {
	if roleOf(r) == CookieRoleVisitor {
		seen, err := o.Hub.VisitorSeesAsset(r.PathValue("id"))
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		if !seen {
			http.NotFound(w, r)
			return
		}
	}
	a, err := o.Hub.Asset(r.PathValue("id"))
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if a == nil {
		http.NotFound(w, r)
		return
	}
	head := w.Header()
	head.Set("Content-Type", a.Mime)
	head.Set("Content-Length", strconv.Itoa(len(a.Bytes)))
	head.Set("Cache-Control", "private, max-age=31536000, immutable")
	head.Set("X-Content-Type-Options", "nosniff")
	head.Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
	_, _ = w.Write(a.Bytes)
}

// dropUnusedAssets は、どのページ（ゴミ箱・読めない物のフォルダ・バックヤードの中も）からも、どの利用者の設定の値・レコード・アノテーションからも指されないアセットと、どのレコードからも指されない運搬ファイルを消す（指される運搬ファイルの中の物が指すアセットは残す。起動したときに 1 度。h.mu を持って呼ぶ）。
// 数えきれないとき（読めない物のフォルダに物が在る・今の定義と違う版で書いて使わないレコードが在る・書庫を整えられていない・答えられないページか値かレコードかアノテーションが在る・エンジンが答えない）は消さない
func (h *Hub) dropUnusedAssets() error {
	if h.unreadableWarning != (engine.Warning{}) || h.settleWarning != (engine.Warning{}) || len(h.hiddenRecords) > 0 {
		return nil
	}
	all := func(string) bool { return true }
	used, err := h.assetsInUse(h.pointingBodies(all, all, func(string, string) bool { return true }, allAnnotations), h.settings)
	if errors.Is(err, engine.ErrTimedOut) {
		return err
	}
	if err != nil || !used.Sure {
		return nil
	}
	ids, err := h.store.AssetIDs()
	if err != nil {
		fmt.Fprintln(os.Stderr, "the assets cannot be read:", err)
		return nil
	}
	files, err := h.store.CarryFileAssets()
	if err != nil {
		fmt.Fprintln(os.Stderr, "the carry files cannot be read:", err)
		return nil
	}
	kept := map[string]bool{}
	for _, id := range used.IDs {
		kept[id] = true
	}
	unusedFiles := []string{}
	for file, assets := range files {
		if !slices.Contains(used.CarryFiles, file) {
			unusedFiles = append(unusedFiles, file)
			continue
		}
		for _, id := range assets {
			kept[id] = true
		}
	}
	if err := h.store.RemoveCarryFiles(unusedFiles); err != nil {
		fmt.Fprintln(os.Stderr, "the unused carry files cannot be removed:", err)
		return nil
	}
	unused := slices.DeleteFunc(ids, func(id string) bool { return kept[id] })
	if len(unused) == 0 {
		return nil
	}
	if err := h.store.RemoveAssets(unused); err != nil {
		fmt.Fprintln(os.Stderr, "the unused assets cannot be removed:", err)
	}
	return nil
}

// pointing は、アセットを指す物: ページの本文・レコード（種類の id → id → 本文）・アノテーションの並び（ページかレコードかブックごと）。engine.AssetsInUse に渡す
type pointing struct {
	pages   []json.RawMessage
	records map[string]map[string]json.RawMessage
	notes   []json.RawMessage
}

// allAnnotations は、アノテーションの並びをそのまま通す（pointingBodies の notesOf）
func allAnnotations(list json.RawMessage) (json.RawMessage, bool) { return list, true }

// pointingBodies は、pageIn が通すページの本文と、recordIn が通すレコードと、それらのページ・レコードと bookIn が通すブック・ブックの外のバインダのアノテーションの並びを notesOf で絞った物
// （notesOf が ok を false で返した並びは入れない）。アセットを指す物を数えるのに渡す（engine.AssetsInUse。h.mu を持って呼ぶ）
func (h *Hub) pointingBodies(pageIn, bookIn func(id string) bool, recordIn func(subject, id string) bool, notesOf func(list json.RawMessage) (json.RawMessage, bool)) pointing {
	out := pointing{pages: make([]json.RawMessage, 0, len(h.pages)), records: map[string]map[string]json.RawMessage{}}
	for id, p := range h.pages {
		if pageIn(id) {
			out.pages = append(out.pages, p.body)
		}
	}
	for subject, table := range h.recordTables {
		for id, r := range table {
			if !recordIn(subject, id) {
				continue
			}
			if out.records[subject] == nil {
				out.records[subject] = make(map[string]json.RawMessage, len(table))
			}
			out.records[subject][id] = r.body
		}
	}
	for page, list := range h.annotations {
		if !pageIn(page) {
			continue
		}
		if shown, ok := notesOf(list); ok {
			out.notes = append(out.notes, shown)
		}
	}
	for key, list := range h.recordAnnotations {
		if !recordIn(key.Subject, key.Record) {
			continue
		}
		if shown, ok := notesOf(list); ok {
			out.notes = append(out.notes, shown)
		}
	}
	for id, list := range h.bookAnnotations {
		if !bookIn(id) {
			continue
		}
		if shown, ok := notesOf(list); ok {
			out.notes = append(out.notes, shown)
		}
	}
	return out
}

// assetsInUse は、指す物 p が指すアセット（利用者の設定 settings の値も。engine.AssetsInUse）
func (h *Hub) assetsInUse(p pointing, settings json.RawMessage) (engine.AssetsInUse, error) {
	return h.engine.AssetsInUse(p.pages, settings, p.records, p.notes)
}

// assetRefusal は、参加者 id の AI が画像を置こうとしたときの断りの理由と文（参加が確定してワークルームに入っている AI なら、どちらも空）
func (h *Hub) assetRefusal(id string) (reason, detail string) {
	return h.workroomRefusal(id,
		"only an AI whose request to join was accepted puts images in matomezu (call join first)")
}
