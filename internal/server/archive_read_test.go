package server

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"image"
	"image/png"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
)

// archiveZip は、名前 → 中身の zip
func archiveZip(t *testing.T, files map[string][]byte) []byte {
	t.Helper()
	var buf bytes.Buffer
	w := zip.NewWriter(&buf)
	for name, body := range files {
		f, err := w.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		_, _ = f.Write(body)
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

// 書き出した形の zip は読め、画像の種類と大きさは中身から決め直す。知らないファイル・並びに無い画像・中身が名前と違う画像・壊れた json は not-archive、
// 新しい形の番号は newer、開くと上限を超える物は too-large
func TestReadArchiveChecksTheFilesInIt(t *testing.T) {
	t.Parallel()
	var img bytes.Buffer
	_ = png.Encode(&img, image.NewRGBA(image.Rect(0, 0, 3, 2)))
	sum := sha256.Sum256(img.Bytes())
	asset := hex.EncodeToString(sum[:])
	manifest := func(format int) []byte {
		b, _ := json.Marshal(ArchiveManifest{Format: format, Root: engine.WorkKey{Subject: "s", ID: "r"}})
		return b
	}
	body := func(assets ...ArchiveAsset) []byte {
		b, _ := json.Marshal(ArchiveBody{Records: []ArchiveRecord{{Subject: "s", ID: "r", Body: json.RawMessage(`{"id":"r"}`)}}, Assets: assets})
		return b
	}
	claimed := ArchiveAsset{ID: asset, Mime: "image/gif", Width: 99, Height: 99}
	good := map[string][]byte{"manifest.json": manifest(ArchiveFormat), "archive.json": body(claimed), "assets/" + asset: img.Bytes()}
	a, err := readArchive(archiveZip(t, good))
	if err != nil {
		t.Fatal(err)
	}
	if got := a.body.Assets[0]; got.Mime != "image/png" || got.Width != 3 || got.Height != 2 || len(a.assets[asset]) == 0 {
		t.Fatalf("asset = %+v", got)
	}
	if len(a.body.Records) != 1 || a.manifest.Root.ID != "r" {
		t.Fatalf("archive = %+v", a)
	}
	with := func(name string, b []byte) map[string][]byte {
		out := map[string][]byte{}
		for k, v := range good {
			out[k] = v
		}
		if b == nil {
			delete(out, name)
		} else {
			out[name] = b
		}
		return out
	}
	other := hex.EncodeToString(make([]byte, 32))
	for name, c := range map[string]struct {
		files  map[string][]byte
		reason string
	}{
		"a file it does not know":  {with("notes.txt", []byte("x")), archiveNotArchive},
		"an image not listed":      {with("assets/"+other, img.Bytes()), archiveNotArchive},
		"a listed image not there": {with("assets/"+asset, nil), archiveNotArchive},
		"an image of other bytes": {
			map[string][]byte{"manifest.json": manifest(ArchiveFormat), "archive.json": body(ArchiveAsset{ID: other}), "assets/" + other: img.Bytes()},
			archiveNotArchive,
		},
		"broken json":           {with("archive.json", []byte("{")), archiveNotArchive},
		"no manifest":           {with("manifest.json", nil), archiveNotArchive},
		"a newer format":        {with("manifest.json", manifest(ArchiveFormat+1)), archiveNewer},
		"too large when opened": {with("archive.json", bytes.Repeat([]byte(" "), archiveJSONMax+1)), archiveTooLarge},
	} {
		_, err := readArchive(archiveZip(t, c.files))
		var refused refusedArchive
		if !errors.As(err, &refused) || refused.reason != c.reason {
			t.Errorf("%s: err = %v, want %s", name, err, c.reason)
		}
	}
	if _, err := readArchive([]byte("not a zip")); err == nil {
		t.Error("not a zip: no error")
	}
}
