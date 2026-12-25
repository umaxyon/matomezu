package server

// プロジェクトアーカイブ: 元のレコードと、それを完全に消すと一緒に消える物（core/archive.ts の archiveScope）を、1 つの zip に書き出す。
// zip の中は、manifest.json（形の番号・常駐の版・元のレコード・追加プラグインの版）・archive.json（レコード・バックヤードのブック・ページとフォルダの行・番号・画像の並び）・
// assets/<id>（画像の中身）。アノテーションは入れない

import (
	"archive/zip"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"os"
	"slices"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// ArchiveFormat は、zip の中の形の番号（形を変えたら進める。読む側は、知らない番号の物を断る）
const ArchiveFormat = 1

// ErrNoArchiveRoot は、アーカイブの元のレコードが無いこと
var ErrNoArchiveRoot = errors.New("the record is not there")

// ErrArchiveAssetsUnsure は、アーカイブに入る物が指す画像を全部は答えられないこと（画像の欠けたアーカイブを出さない）
var ErrArchiveAssetsUnsure = errors.New("could not tell all the images the archive uses")

// ArchiveManifest は、zip の manifest.json
type ArchiveManifest struct {
	Format      int               `json:"format"`
	Version     string            `json:"version"`     // 書き出した常駐の版
	DataVersion int               `json:"dataVersion"` // 書き出した常駐のデータの形の番号
	Root        engine.WorkKey    `json:"root"`
	Plugins     map[string]string `json:"plugins"` // 追加プラグインの id → 版（入れていた物の全部）
}

// ArchiveRow は、ページかフォルダの行 1 つ
type ArchiveRow struct {
	ID   string          `json:"id"`
	Body json.RawMessage `json:"body"`
}

// ArchiveAsset は、画像 1 つの、中身のほかの事（中身は assets/<id>）
type ArchiveAsset struct {
	ID     string `json:"id"`
	Mime   string `json:"mime"`
	Width  int    `json:"width"`
	Height int    `json:"height"`
}

// ArchiveBody は、zip の archive.json
type ArchiveBody struct {
	Records  []ArchiveRecord      `json:"records"`
	Books    []engine.ArchiveBook `json:"books"`
	Pages    []ArchiveRow         `json:"pages"`
	Folders  []ArchiveRow         `json:"folders"`
	Counters []storage.Counter    `json:"counters"`
	Assets   []ArchiveAsset       `json:"assets"`
}

// ArchiveRecord は、レコード 1 つ
type ArchiveRecord struct {
	Subject string          `json:"subject"`
	ID      string          `json:"id"`
	Body    json.RawMessage `json:"body"`
	// DefVersion は、レコードを書いた対象の定義の版（版 1 は書かない。入れるときに今の版へ移し替える）
	DefVersion int `json:"defVersion,omitempty"`
}

// archived は、組んだアーカイブ（zip にする前）
type archived struct {
	manifest ArchiveManifest
	body     ArchiveBody
	// image は、body.Assets に並ぶ画像 1 つの中身を読む（全部を一度にメモリに置かない）
	image func(id string) (storage.Asset, error)
}

// ExportArchive は、種類 subject の id のレコードのアーカイブの zip を w に書く。元のレコードが無ければ ErrNoArchiveRoot、大きすぎてインポートできない物になるなら refusedArchive
func (h *Hub) ExportArchive(w io.Writer, subject, id string) error {
	a, err := h.archive(subject, id)
	if err != nil {
		return err
	}
	return a.zip(w, archiveJSONMax)
}

// archive は、今の物からアーカイブを組む（読む間だけ h.mu を持つ）
func (h *Hub) archive(subject, id string) (*archived, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	folders := make([]json.RawMessage, 0, len(h.folders))
	for _, f := range slices.Sorted(maps.Keys(h.folders)) {
		folders = append(folders, h.folders[f].body)
	}
	scope, found, err := h.engine.ArchiveScope(folders, subject, id, hubSource{h})
	if err != nil {
		return nil, err
	}
	if !found {
		return nil, ErrNoArchiveRoot
	}
	a := &archived{
		manifest: ArchiveManifest{Format: ArchiveFormat, Root: engine.WorkKey{Subject: subject, ID: id}, Plugins: map[string]string{}},
		body:     ArchiveBody{Books: scope.Books, Records: []ArchiveRecord{}, Counters: []storage.Counter{}, Assets: []ArchiveAsset{}},
		image:    h.storedImage,
	}
	if h.build != nil {
		a.manifest.Version, a.manifest.DataVersion = h.build.Version, h.build.DataVersion
	}
	for _, b := range h.plugins {
		a.manifest.Plugins[b.Manifest.ID] = b.Manifest.Version
	}
	ids := map[string]bool{}
	records := map[string]map[string]json.RawMessage{}
	for _, k := range scope.Records {
		r, err := h.store.Record(k.Subject, k.ID)
		if err != nil {
			return nil, err
		}
		if r == nil {
			return nil, fmt.Errorf("the record %s %s is not there", k.Subject, k.ID)
		}
		written := ArchiveRecord{Subject: k.Subject, ID: k.ID, Body: r.Body}
		if v := h.kinds[k.Subject].Version; v > 1 {
			written.DefVersion = v
		}
		a.body.Records = append(a.body.Records, written)
		if records[k.Subject] == nil {
			records[k.Subject] = map[string]json.RawMessage{}
		}
		records[k.Subject][k.ID] = r.Body
		ids[k.ID] = true
	}
	pages := make([]json.RawMessage, 0, len(scope.Pages))
	for _, p := range scope.Pages {
		if r, ok := h.pages[p]; ok {
			a.body.Pages = append(a.body.Pages, ArchiveRow{ID: p, Body: r.body})
			pages = append(pages, r.body)
		}
	}
	for _, f := range scope.Folders {
		if r, ok := h.folders[f]; ok {
			a.body.Folders = append(a.body.Folders, ArchiveRow{ID: f, Body: r.body})
		}
	}
	counters, err := h.store.Counters()
	if err != nil {
		return nil, err
	}
	for _, c := range counters {
		if ids[c.Scope] {
			a.body.Counters = append(a.body.Counters, c)
		}
	}
	used, err := h.engine.AssetsInUse(pages, nil, records, nil)
	if err != nil {
		return nil, err
	}
	if !used.Sure {
		return nil, ErrArchiveAssetsUnsure
	}
	for _, asset := range used.IDs {
		got, err := h.store.Asset(asset)
		if err != nil {
			return nil, err
		}
		if got == nil {
			continue // 指しているのに無い画像は、ここでも無いまま
		}
		a.body.Assets = append(a.body.Assets, ArchiveAsset{ID: got.ID, Mime: got.Mime, Width: got.Width, Height: got.Height})
	}
	return a, nil
}

// storedImage は、置いてある画像 id（指されない画像を消すのは常駐が立ち上がるときだけなので、h.mu の外で読める）
func (h *Hub) storedImage(id string) (storage.Asset, error) {
	got, err := h.store.Asset(id)
	if err != nil {
		return storage.Asset{}, err
	}
	if got == nil {
		return storage.Asset{}, fmt.Errorf("the image %s is not there", id)
	}
	return *got, nil
}

// zip は、組んだアーカイブを zip にして out に書く。json 1 つが jsonMax を超えれば refusedArchive（読む側が受けない物を作らない）
func (a *archived) zip(out io.Writer, jsonMax int) error {
	w := zip.NewWriter(out)
	put := func(name string, body []byte) error {
		f, err := w.Create(name)
		if err != nil {
			return err
		}
		_, err = f.Write(body)
		return err
	}
	for _, file := range []struct {
		name string
		v    any
	}{{"manifest.json", a.manifest}, {"archive.json", a.body}} {
		b, err := json.Marshal(file.v)
		if err != nil {
			return err
		}
		if len(b) > jsonMax {
			return refusedArchive{archiveTooLarge}
		}
		if err := put(file.name, b); err != nil {
			return err
		}
	}
	for _, asset := range a.body.Assets {
		img, err := a.image(asset.ID)
		if err != nil {
			return err
		}
		if err := put("assets/"+asset.ID, img.Bytes); err != nil {
			return err
		}
	}
	return w.Close()
}

// archiveFile は、アーカイブの zip を置く一時ファイル（本人だけが読める）と、それを閉じて消す関数
func archiveFile() (*os.File, func(), error) {
	f, err := os.CreateTemp("", "matomezu-archive-*.zip")
	if err != nil {
		return nil, nil, err
	}
	return f, func() { f.Close(); os.Remove(f.Name()) }, nil
}

// exportStatus は、エクスポートできなかった訳 err の、返事の番号（大きすぎる 413 は、画面が見分けて文を出す）
func exportStatus(err error) int {
	var refused refusedArchive
	switch {
	case errors.Is(err, ErrNoArchiveRoot):
		return http.StatusNotFound
	case errors.Is(err, engine.ErrNotArchived):
		return http.StatusBadRequest
	case errors.As(err, &refused):
		return http.StatusRequestEntityTooLarge
	}
	return http.StatusConflict
}

// exportArchive は、画面が頼んだ、種類 subject の id のレコードのアーカイブの zip を返す（利用者の画面から。名前は画面が付ける）
func (o Options) exportArchive(w http.ResponseWriter, r *http.Request) {
	subject, id := r.URL.Query().Get("subject"), r.URL.Query().Get("id")
	if subject == "" || id == "" {
		http.Error(w, "give subject and id", http.StatusBadRequest)
		return
	}
	z, drop, err := archiveFile()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	defer drop()
	err = o.Hub.ExportArchive(z, subject, id) // 途中で書けなくなっても断れるように、書き終えてから答える
	if err == nil {
		_, err = z.Seek(0, io.SeekStart)
	}
	if err != nil {
		http.Error(w, err.Error(), exportStatus(err))
		return
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = io.Copy(w, z)
}
