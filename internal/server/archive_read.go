package server

// プロジェクトアーカイブを読む: 画面が上げた zip を、中のファイルの名前・大きさ・形・画像の中身で確かめ、組んだアーカイブ（archived）にする。
// 中身の物（レコード・ページ・フォルダ）が今の定義に合うかと、今の物とのぶつかりは、エンジンが確かめる

import (
	"archive/zip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"slices"
	"strings"

	"github.com/umaxyon/matomezu/internal/storage"
)

// manifestMax は、manifest.json の大きさの上限（追加プラグインの id と版が並ぶだけの物。archive.json は 1 件ずつ読むので限らない）
const manifestMax = 16 << 20

// アーカイブを受けない訳（画面に返す。画面が訳を言葉にする）
const (
	archiveNotArchive    = "not-archive"    // プロジェクトアーカイブの zip でない（壊れている・知らないファイルがある・形が違う・画像の中身が名前と違う）
	archiveNewer         = "newer"          // この常駐より新しい常駐が書き出した（形の番号かデータの形の番号が新しい）
	archiveNotImportable = "not-importable" // 書く前に確かめ直して入れられない（下見のあとで今の物が変わった）
	archiveCancelled     = "cancelled"      // 利用者がやめた（書き込みを始める前。何も変わっていない）
	archiveBeingEdited   = "being-edited"   // 入れる物か入れ替える物を、どこかの窓で利用者が直している
)

// refusedArchive は、アーカイブを受けなかった訳
type refusedArchive struct{ reason string }

func (r refusedArchive) Error() string { return r.reason }

// errImageNotTaken は、zip の中の画像が、書き出したときのまま（中身が名前と合う）なのに、この常駐が受けない物であること
// （前の版が受けて置いた SVG を、今の確かめが受けないなど）。その画像だけを抜いて、ほかは入れる
var errImageNotTaken = errors.New("this matomezu does not take the image")

// sha256Hex は、b の sha256 の 16 進（アセットの id の形）
func sha256Hex(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

// readArchive は、z の zip（大きさ size）を読んで、組んだアーカイブにする（画像の種類・幅・高さは中身から決め直し、この常駐が受けない画像は並びから抜いて notTaken に入れる）。受けなければ refusedArchive。
// archive.json は 1 件ずつ読み、画像は 1 枚ずつ確かめて手放し、入れるときに z から読み直す（z は、返したアーカイブを使い終えるまで開いておく）
func readArchive(z io.ReaderAt, size int64, steps *archiveSteps) (*archived, error) {
	notArchive := refusedArchive{archiveNotArchive}
	r, err := zip.NewReader(z, size)
	if err != nil {
		return nil, notArchive
	}
	files := map[string]*zip.File{}
	var total int64
	for _, f := range r.File {
		if id, ok := strings.CutPrefix(f.Name, "assets/"); ok {
			if !assetIDPattern.MatchString(id) {
				return nil, notArchive
			}
		} else if f.Name != "manifest.json" && f.Name != "archive.json" {
			return nil, notArchive
		}
		if files[f.Name] != nil {
			return nil, notArchive
		}
		files[f.Name] = f
		total += int64(f.UncompressedSize64)
	}
	if files["manifest.json"] == nil || files["archive.json"] == nil {
		return nil, notArchive
	}
	a := &archived{}
	b, err := readZipFile(files["manifest.json"], manifestMax)
	if err != nil {
		return nil, err
	}
	if json.Unmarshal(b, &a.manifest) != nil {
		return nil, notArchive
	}
	if a.manifest.Format > ArchiveFormat || a.manifest.DataVersion > storage.DataVersion() {
		return nil, refusedArchive{archiveNewer}
	}
	if a.manifest.Format != ArchiveFormat || a.manifest.Root.Subject == "" || a.manifest.Root.ID == "" {
		return nil, notArchive
	}
	done := steps.adder(workRead, total)
	if err := readZipBody(files["archive.json"], &a.body, done); err != nil {
		return nil, err
	}
	a.image = func(id string) (storage.Asset, error) {
		f := files["assets/"+id]
		if f == nil {
			return storage.Asset{}, notArchive
		}
		b, err := readZipFile(f, maxAsset)
		if err != nil {
			return storage.Asset{}, err
		}
		img, ok := readImage(b)
		if ok && sha256Hex(img.Bytes) == id {
			img.ID = id
			return img, nil
		}
		if sha256Hex(b) == id {
			return storage.Asset{}, errImageNotTaken
		}
		return storage.Asset{}, notArchive
	}
	// 画像の並びと、zip の中の画像は同じ物（並びの種類・幅・高さは中身から決め直す）
	listed := map[string]bool{}
	taken := make([]ArchiveAsset, 0, len(a.body.Assets))
	for _, asset := range a.body.Assets {
		if listed[asset.ID] {
			return nil, notArchive
		}
		listed[asset.ID] = true
		img, err := a.image(asset.ID)
		switch {
		case errors.Is(err, errImageNotTaken):
			a.notTaken = append(a.notTaken, asset.ID)
		case err != nil:
			return nil, err
		default:
			taken = append(taken, ArchiveAsset{ID: img.ID, Mime: img.Mime, Width: img.Width, Height: img.Height})
		}
		if err := done(int(files["assets/"+asset.ID].UncompressedSize64)); err != nil {
			return nil, err
		}
	}
	a.body.Assets = taken
	for name := range files {
		if id, ok := strings.CutPrefix(name, "assets/"); ok && !listed[id] {
			return nil, notArchive
		}
	}
	return a, nil
}

// readZipBody は、zip の中の archive.json の f を 1 件ずつ読んで body に入れる。読んだ大きさを done に足し、done が error を返せばそこでやめる
func readZipBody(f *zip.File, body *ArchiveBody, done func(n int) error) error {
	notArchive := refusedArchive{archiveNotArchive}
	r, err := f.Open()
	if err != nil {
		return notArchive
	}
	defer r.Close()
	counted := &countedReader{r: r, done: done}
	err = readBody(json.NewDecoder(counted), body)
	if counted.stopped != nil {
		return counted.stopped
	}
	if err != nil {
		return notArchive
	}
	return nil
}

// countedReader は、読んだ大きさを done に足しながら r を読む。done が error を返したら、それを stopped に残して読むのをやめる
type countedReader struct {
	r       io.Reader
	done    func(n int) error
	stopped error
}

func (c *countedReader) Read(p []byte) (int, error) {
	n, err := c.r.Read(p)
	if stop := c.done(n); stop != nil {
		c.stopped = stop
		return 0, stop
	}
	return n, err
}

// errArchiveBody は、archive.json が ArchiveBody の形でないこと
var errArchiveBody = errors.New("not the body of an archive")

// readBody は、dec の ArchiveBody 1 つを、並びの物を 1 件ずつ読んで body に入れる（同じ名前の並びが 2 つ・同じ id の物が 2 つ・後ろに続きが在れば error）
func readBody(dec *json.Decoder, body *ArchiveBody) error {
	if t, err := dec.Token(); err != nil || t != json.Delim('{') {
		return errArchiveBody
	}
	lists := map[string]func() error{
		"records":  func() error { return readList(dec, &body.Records) },
		"books":    func() error { return readList(dec, &body.Books) },
		"pages":    func() error { return readList(dec, &body.Pages) },
		"folders":  func() error { return readList(dec, &body.Folders) },
		"counters": func() error { return readList(dec, &body.Counters) },
		"assets":   func() error { return readList(dec, &body.Assets) },
	}
	read := map[string]bool{}
	for dec.More() {
		t, err := dec.Token()
		name, ok := t.(string)
		if err != nil || !ok || read[name] {
			return errArchiveBody
		}
		read[name] = true
		list := lists[name]
		if list == nil {
			var unknown json.RawMessage
			list = func() error { return dec.Decode(&unknown) }
		}
		if err := list(); err != nil {
			return err
		}
	}
	if _, err := dec.Token(); err != nil {
		return err
	}
	if _, err := dec.Token(); !errors.Is(err, io.EOF) {
		return errArchiveBody
	}
	records, rows := map[string]bool{}, map[string]bool{}
	for _, r := range body.Records {
		if records[r.key()] {
			return errArchiveBody
		}
		records[r.key()] = true
	}
	for _, r := range slices.Concat(body.Pages, body.Folders) {
		if rows[r.ID] {
			return errArchiveBody
		}
		rows[r.ID] = true
	}
	return nil
}

// readList は、dec の並び 1 つ（null は空の並び）を 1 件ずつ読んで into に足す
func readList[T any](dec *json.Decoder, into *[]T) error {
	t, err := dec.Token()
	if err != nil || t == nil {
		return err
	}
	if t != json.Delim('[') {
		return errArchiveBody
	}
	for dec.More() {
		var v T
		if err := dec.Decode(&v); err != nil {
			return err
		}
		*into = append(*into, v)
	}
	_, err = dec.Token()
	return err
}

// readZipFile は、zip の中のファイル f を開いた中身（limit を超えれば refusedArchive。zip の頭に書いた大きさは信じない）
func readZipFile(f *zip.File, limit int64) ([]byte, error) {
	if f.FileInfo().IsDir() {
		return nil, refusedArchive{archiveNotArchive}
	}
	r, err := f.Open()
	if err != nil {
		return nil, refusedArchive{archiveNotArchive}
	}
	defer r.Close()
	got, err := io.ReadAll(io.LimitReader(r, limit+1))
	if err != nil || int64(len(got)) > limit {
		return nil, refusedArchive{archiveNotArchive}
	}
	return got, nil
}
