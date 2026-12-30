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
	"net/http"
	"os"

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
	// notTaken は、zip に在るが、この常駐が受けないので body.Assets から抜いた画像の id（読んだアーカイブだけ）
	notTaken []string
}

// ExportArchive は、種類 subject の id のレコードのアーカイブの zip を w に書く。元のレコードが無ければ ErrNoArchiveRoot、途中でやめられれば refusedArchive
func (h *Hub) ExportArchive(w io.Writer, subject, id string, steps *archiveSteps) error {
	defer LeanMemory()()
	a, err := h.archive(subject, id, steps)
	if err != nil {
		return err
	}
	return a.zip(w, steps)
}

// archive は、今の物からアーカイブを組む。h.mu を持つのは、範囲を決めて本文を指す間だけ（本文は書き換わらず、置き換わる）
func (h *Hub) archive(subject, id string, steps *archiveSteps) (*archived, error) {
	if err := steps.at(workGather, 0); err != nil {
		return nil, err
	}
	a, err := h.archiveBody(subject, id)
	if err != nil {
		return nil, err
	}
	records, size := map[string]map[string]json.RawMessage{}, 0
	for _, r := range a.body.Records {
		if records[r.Subject] == nil {
			records[r.Subject] = map[string]json.RawMessage{}
		}
		records[r.Subject][r.ID] = r.Body
		size += len(r.Body)
	}
	pages := make([]json.RawMessage, 0, len(a.body.Pages))
	for _, p := range a.body.Pages {
		pages = append(pages, p.Body)
		size += len(p.Body)
	}
	done := func(bytes int) error {
		return steps.at(workImagesInUse, float64(bytes)/float64(max(size, 1)))
	}
	used, err := h.engine.EachAssetsInUse(pages, nil, records, nil, done)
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

// archiveBody は、アーカイブの、画像の並びのほかの全部
func (h *Hub) archiveBody(subject, id string) (*archived, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	scope, found, err := h.engine.ArchiveScope(h.folderBodies(), subject, id, hubSource{h})
	if err != nil {
		return nil, err
	}
	if !found {
		return nil, ErrNoArchiveRoot
	}
	a := &archived{
		manifest: ArchiveManifest{Format: ArchiveFormat, Root: engine.WorkKey{Subject: subject, ID: id}, Plugins: map[string]string{}},
		body:     ArchiveBody{Books: scope.Books},
		image:    h.storedImage,
	}
	if h.build != nil {
		a.manifest.Version, a.manifest.DataVersion = h.build.Version, h.build.DataVersion
	}
	for _, b := range h.plugins {
		a.manifest.Plugins[b.Manifest.ID] = b.Manifest.Version
	}
	ids := map[string]bool{}
	for _, k := range scope.Records {
		held, ok := h.recordTables[k.Subject][k.ID]
		if !ok {
			return nil, fmt.Errorf("the record %s %s is not there", k.Subject, k.ID)
		}
		written := ArchiveRecord{Subject: k.Subject, ID: k.ID, Body: held.body}
		if v := h.kinds[k.Subject].Version; v > 1 {
			written.DefVersion = v
		}
		a.body.Records = append(a.body.Records, written)
		ids[k.ID] = true
	}
	for _, p := range scope.Pages {
		if r, ok := h.pages[p]; ok {
			a.body.Pages = append(a.body.Pages, ArchiveRow{ID: p, Body: r.body})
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

// zip は、組んだアーカイブを zip にして out に書く（archive.json は、並びの物を 1 件ずつ書く）
func (a *archived) zip(out io.Writer, steps *archiveSteps) error {
	w := zip.NewWriter(out)
	manifest, err := json.Marshal(a.manifest)
	if err != nil {
		return err
	}
	f, err := w.Create("manifest.json")
	if err != nil {
		return err
	}
	if _, err := f.Write(manifest); err != nil {
		return err
	}
	if f, err = w.Create("archive.json"); err != nil {
		return err
	}
	if err := a.body.write(f, func(part float64) error { return steps.at(workZipBody, part) }); err != nil {
		return err
	}
	for i, asset := range a.body.Assets {
		img, err := a.image(asset.ID)
		if err != nil {
			return err
		}
		if f, err = w.Create("assets/" + asset.ID); err != nil {
			return err
		}
		if _, err := f.Write(img.Bytes); err != nil {
			return err
		}
		if err := steps.at(workZipImages, float64(i+1)/float64(len(a.body.Assets))); err != nil {
			return err
		}
	}
	return w.Close()
}

// write は、b の JSON を、並びの物を 1 件ずつ w に書く。1 件ごとに、済んだ割合（0〜1）で done を呼ぶ（done が error を返せば、そこでやめる）
func (b ArchiveBody) write(w io.Writer, done func(part float64) error) error {
	total := len(b.Records) + len(b.Books) + len(b.Pages) + len(b.Folders) + len(b.Counters) + len(b.Assets)
	written := 0
	open := `{"`
	for _, list := range []struct {
		name string
		n    int
		at   func(i int) any
	}{
		{"records", len(b.Records), func(i int) any { return b.Records[i] }},
		{"books", len(b.Books), func(i int) any { return b.Books[i] }},
		{"pages", len(b.Pages), func(i int) any { return b.Pages[i] }},
		{"folders", len(b.Folders), func(i int) any { return b.Folders[i] }},
		{"counters", len(b.Counters), func(i int) any { return b.Counters[i] }},
		{"assets", len(b.Assets), func(i int) any { return b.Assets[i] }},
	} {
		if _, err := io.WriteString(w, open+list.name+`":[`); err != nil {
			return err
		}
		open = `],"`
		for i := range list.n {
			item, err := json.Marshal(list.at(i))
			if err != nil {
				return err
			}
			if i > 0 {
				item = append([]byte{','}, item...)
			}
			if _, err := w.Write(item); err != nil {
				return err
			}
			written++
			if err := done(float64(written) / float64(total)); err != nil {
				return err
			}
		}
	}
	_, err := io.WriteString(w, "]}")
	return err
}

// errNoTempDir は、作業のあいだだけ使う一時ファイルのフォルダが無いこと
var errNoTempDir = errors.New("this server has no folder for temp files")

// SetTempDir は、作業のあいだだけ使う一時ファイルを置くフォルダを覚える（cmd が NewHub のあとに呼ぶ）
func (h *Hub) SetTempDir(dir string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.tempDir = dir
}

func (h *Hub) tempRoot() (string, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.tempDir == "" {
		return "", errNoTempDir
	}
	return h.tempDir, nil
}

// archiveFile は、アーカイブの zip を dir に置く一時ファイルと、それを閉じて消す関数。dir が空なら誤り（OS の一時フォルダへは置かない）
func archiveFile(dir string) (*os.File, func(), error) {
	if dir == "" {
		return nil, nil, errNoTempDir
	}
	f, err := os.CreateTemp(dir, "matomezu-archive-*.zip")
	if err != nil {
		return nil, nil, err
	}
	return f, func() { f.Close(); os.Remove(f.Name()) }, nil
}

// exportArchive は、画面が頼んだ、種類 subject の id のレコードのアーカイブの zip を返す（利用者の画面から。名前は画面が付ける）。
// HTTP レスポンスの本文は、進み具合の行（archiveStep）と、答えの行（ok。できなければ、わけ error を添える）と、ok なら zip の中身
func (o Options) exportArchive(w http.ResponseWriter, r *http.Request) {
	subject, id := r.URL.Query().Get("subject"), r.URL.Query().Get("id")
	if subject == "" || id == "" {
		http.Error(w, "give subject and id", http.StatusBadRequest)
		return
	}
	dir, err := o.Hub.tempRoot()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	z, drop, err := archiveFile(dir)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	defer drop()
	lines := newArchiveLines(w)
	steps := newArchiveSteps(r.Context(), exportSpans, &archiveStop{}, lines.tell)
	err = o.Hub.ExportArchive(z, subject, id, steps) // 途中で書けなくなっても断れるように、書き終えてから答える
	if err == nil {
		_, err = z.Seek(0, io.SeekStart)
	}
	if err != nil {
		lines.end(map[string]any{"ok": false, "error": err.Error()})
		return
	}
	lines.end(map[string]any{"ok": true})
	if _, err := io.Copy(w, z); err != nil {
		panic(http.ErrAbortHandler) // 途中までの zip を、終わりまで届いた物に見せない
	}
}
