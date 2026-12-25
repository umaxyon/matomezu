package server

// プロジェクトアーカイブを読む: 画面が上げた zip を、中のファイルの名前・大きさ・形・画像の中身で確かめ、組んだアーカイブ（archived）にする。
// 中身の物（レコード・ページ・フォルダ）が今の定義に合うかと、今の物とのぶつかりは、エンジンが確かめる

import (
	"archive/zip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"strings"

	"github.com/umaxyon/matomezu/internal/storage"
)

// archiveJSONMax は、アーカイブの中の json 1 つ（開いた後）の大きさの上限。json は一度に読んで確かめるので限る
// （画像は 1 枚ずつ読むので、1 枚の上限 maxAsset だけで、合計は限らない）
const archiveJSONMax = 256 << 20

// アーカイブを受けない訳（画面に返す。画面が訳を言葉にする）
const (
	archiveTooLarge      = "too-large"      // 開いた中身が上限を超える
	archiveNotArchive    = "not-archive"    // プロジェクトアーカイブの zip でない（壊れている・知らないファイルがある・形が違う・画像の中身が名前と違う）
	archiveNewer         = "newer"          // この常駐より新しい常駐が書き出した（形の番号かデータの形の番号が新しい）
	archiveNotImportable = "not-importable" // 書く前に確かめ直して入れられない（下見のあとで今の物が変わった）
	archiveBeingEdited   = "being-edited"   // 入れる物か入れ替える物を、どこかの窓で利用者が直している
)

// refusedArchive は、アーカイブを受けなかった訳
type refusedArchive struct{ reason string }

func (r refusedArchive) Error() string { return r.reason }

// readArchive は、z の zip（大きさ size）を読んで、組んだアーカイブにする（画像の種類・幅・高さは中身から決め直す）。受けなければ refusedArchive。
// 画像は 1 枚ずつ確かめて手放し、入れるときに z から読み直す（z は、返したアーカイブを使い終えるまで開いておく）
func readArchive(z io.ReaderAt, size int64) (*archived, error) {
	notArchive := refusedArchive{archiveNotArchive}
	r, err := zip.NewReader(z, size)
	if err != nil {
		return nil, notArchive
	}
	files := map[string]*zip.File{}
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
	}
	a := &archived{}
	for name, into := range map[string]any{"manifest.json": &a.manifest, "archive.json": &a.body} {
		if files[name] == nil {
			return nil, notArchive
		}
		b, err := readZipFile(files[name], archiveJSONMax)
		if err != nil {
			return nil, err
		}
		if json.Unmarshal(b, into) != nil {
			return nil, notArchive
		}
	}
	if a.manifest.Format > ArchiveFormat {
		return nil, refusedArchive{archiveNewer}
	}
	if a.manifest.Format != ArchiveFormat || a.manifest.Root.Subject == "" || a.manifest.Root.ID == "" {
		return nil, notArchive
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
		if sum := sha256.Sum256(img.Bytes); !ok || hex.EncodeToString(sum[:]) != id {
			return storage.Asset{}, notArchive
		}
		img.ID = id
		return img, nil
	}
	// 画像の並びと、zip の中の画像は同じ物（並びの種類・幅・高さは中身から決め直す）
	listed := map[string]bool{}
	for i, asset := range a.body.Assets {
		if listed[asset.ID] {
			return nil, notArchive
		}
		listed[asset.ID] = true
		img, err := a.image(asset.ID)
		if err != nil {
			return nil, err
		}
		a.body.Assets[i] = ArchiveAsset{ID: img.ID, Mime: img.Mime, Width: img.Width, Height: img.Height}
	}
	for name := range files {
		if id, ok := strings.CutPrefix(name, "assets/"); ok && !listed[id] {
			return nil, notArchive
		}
	}
	return a, nil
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
	if err != nil {
		return nil, refusedArchive{archiveNotArchive}
	}
	if int64(len(got)) > limit {
		return nil, refusedArchive{archiveTooLarge}
	}
	return got, nil
}
