package server

// プロジェクトアーカイブを読む: 画面が上げた zip を、中のファイルの名前・大きさ・形・画像の中身で確かめ、組んだアーカイブ（archived）にする。
// 中身の物（レコード・ページ・フォルダ）が今の定義に合うかと、今の物とのぶつかりは、エンジンが確かめる

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"maps"
	"slices"
	"strings"
)

// アーカイブの大きさの上限: 上げる zip・中の json 1 つ（開いた後）・開いた後の全部
const (
	archiveUploadMax = 64 << 20
	archiveJSONMax   = 64 << 20
	archiveOpenMax   = 256 << 20
)

// アーカイブを受けない訳（画面に返す。画面が訳を言葉にする）
const (
	archiveTooLarge      = "too-large"      // 上げた zip か、開いた中身が上限を超える
	archiveNotArchive    = "not-archive"    // プロジェクトアーカイブの zip でない（壊れている・知らないファイルがある・形が違う・画像の中身が名前と違う）
	archiveNewer         = "newer"          // この常駐より新しい常駐が書き出した（形の番号かデータの形の番号が新しい）
	archiveNotImportable = "not-importable" // 書く前に確かめ直して入れられない（下見のあとで今の物が変わった）
	archiveBeingEdited   = "being-edited"   // 入れる物か入れ替える物を、どこかの窓で利用者が直している
)

// refusedArchive は、アーカイブを受けなかった訳
type refusedArchive struct{ reason string }

func (r refusedArchive) Error() string { return r.reason }

// readArchive は、zip のバイト列 b を読んで、組んだアーカイブにする（画像の種類・幅・高さは中身から決め直す）。受けなければ refusedArchive
func readArchive(b []byte) (*archived, error) {
	notArchive := refusedArchive{archiveNotArchive}
	if len(b) > archiveUploadMax {
		return nil, refusedArchive{archiveTooLarge}
	}
	z, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil {
		return nil, notArchive
	}
	files := map[string][]byte{}
	var opened int64
	for _, f := range z.File {
		name := f.Name
		limit := int64(archiveJSONMax)
		if id, ok := strings.CutPrefix(name, "assets/"); ok {
			if !assetIDPattern.MatchString(id) {
				return nil, notArchive
			}
			limit = maxAsset
		} else if name != "manifest.json" && name != "archive.json" {
			return nil, notArchive
		}
		if _, dup := files[name]; dup {
			return nil, notArchive
		}
		got, err := readZipFile(f, limit)
		if err != nil {
			return nil, err
		}
		if opened += int64(len(got)); opened > archiveOpenMax {
			return nil, refusedArchive{archiveTooLarge}
		}
		files[name] = got
	}
	a := &archived{assets: map[string][]byte{}}
	if json.Unmarshal(files["manifest.json"], &a.manifest) != nil || json.Unmarshal(files["archive.json"], &a.body) != nil {
		return nil, notArchive
	}
	if a.manifest.Format > ArchiveFormat {
		return nil, refusedArchive{archiveNewer}
	}
	if a.manifest.Format != ArchiveFormat || a.manifest.Root.Subject == "" || a.manifest.Root.ID == "" {
		return nil, notArchive
	}
	// 画像の並びと、zip の中の画像は同じ物（並びの種類・幅・高さは中身から決め直す）
	listed := map[string]bool{}
	for i, asset := range a.body.Assets {
		body, ok := files["assets/"+asset.ID]
		if !ok || listed[asset.ID] {
			return nil, notArchive
		}
		listed[asset.ID] = true
		img, ok := readImage(body)
		sum := sha256.Sum256(img.Bytes)
		if !ok || hex.EncodeToString(sum[:]) != asset.ID {
			return nil, notArchive
		}
		a.body.Assets[i] = ArchiveAsset{ID: asset.ID, Mime: img.Mime, Width: img.Width, Height: img.Height}
		a.assets[asset.ID] = img.Bytes
	}
	for _, name := range slices.Sorted(maps.Keys(files)) {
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
