package server

import (
	"archive/zip"
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"image"
	"image/png"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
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

// readZip は、zip のバイト列 b を readArchive で読んだ物
func readZip(b []byte) (*archived, error) { return readArchive(bytes.NewReader(b), int64(len(b))) }

// 書き出した形の zip は読め、画像の種類と大きさは中身から決め直す。知らないファイル・並びに無い画像・中身が名前と違う画像・壊れた json は not-archive、
// 新しい形の番号は newer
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
	a, err := readZip(archiveZip(t, good))
	if err != nil {
		t.Fatal(err)
	}
	if got := a.body.Assets[0]; got.Mime != "image/png" || got.Width != 3 || got.Height != 2 {
		t.Fatalf("asset = %+v", got)
	}
	if got, err := a.image(asset); err != nil || !bytes.Equal(got.Bytes, img.Bytes()) {
		t.Fatalf("image = %+v, %v", got, err)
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
		"broken json":    {with("archive.json", []byte("{")), archiveNotArchive},
		"no manifest":    {with("manifest.json", nil), archiveNotArchive},
		"a newer format": {with("manifest.json", manifest(ArchiveFormat+1)), archiveNewer},
	} {
		_, err := readZip(archiveZip(t, c.files))
		var refused refusedArchive
		if !errors.As(err, &refused) || refused.reason != c.reason {
			t.Errorf("%s: err = %v, want %s", name, err, c.reason)
		}
	}
	if _, err := readZip([]byte("not a zip")); err == nil {
		t.Error("not a zip: no error")
	}
}

// zip の中のファイルは、開いた中身が上限ちょうどまで読め、超えれば too-large（zip の大きさでは断らない）
func TestReadZipFileStopsAtTheLimit(t *testing.T) {
	t.Parallel()
	b := archiveZip(t, map[string][]byte{"archive.json": bytes.Repeat([]byte(" "), 1000)})
	z, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil {
		t.Fatal(err)
	}
	if got, err := readZipFile(z.File[0], 1000); err != nil || len(got) != 1000 {
		t.Errorf("at the limit: %d bytes, %v", len(got), err)
	}
	var refused refusedArchive
	if _, err := readZipFile(z.File[0], 999); !errors.As(err, &refused) || refused.reason != archiveTooLarge {
		t.Errorf("over the limit: %v", err)
	}
}

// 画像の合計は限らない: 前の zip の上限（64MB）を超えるアーカイブも、書き出した物をそのまま読める
func TestAnArchiveOfManyImagesIsReadBack(t *testing.T) {
	t.Parallel()
	bodies := map[string][]byte{}
	out := &archived{manifest: ArchiveManifest{Format: ArchiveFormat, Root: engine.WorkKey{Subject: "s", ID: "r"}}}
	out.image = func(id string) (storage.Asset, error) { return storage.Asset{ID: id, Bytes: bodies[id]}, nil }
	noise := make([]byte, 23<<20)
	_, _ = rand.Read(noise)
	for i := range 3 {
		var img bytes.Buffer
		_ = png.Encode(&img, image.NewRGBA(image.Rect(0, 0, i+1, 1)))
		img.Write(noise)
		sum := sha256.Sum256(img.Bytes())
		id := hex.EncodeToString(sum[:])
		bodies[id] = img.Bytes()
		out.body.Assets = append(out.body.Assets, ArchiveAsset{ID: id})
	}
	var z bytes.Buffer
	if err := out.zip(&z, archiveJSONMax); err != nil {
		t.Fatal(err)
	}
	if z.Len() <= 64<<20 {
		t.Fatalf("the zip is only %d bytes", z.Len())
	}
	in, err := readZip(z.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	for id, want := range bodies {
		if got, err := in.image(id); err != nil || !bytes.Equal(got.Bytes, want) {
			t.Errorf("image %s: %d bytes, %v", id, len(got.Bytes), err)
		}
	}
}

// 読む側が受けない大きさの json になるなら、書き出しも too-large で断り、口は 413 で答える（ちょうどなら書ける）
func TestAnArchiveTooLargeToReadIsNotWritten(t *testing.T) {
	t.Parallel()
	a := &archived{manifest: ArchiveManifest{Format: ArchiveFormat, Root: engine.WorkKey{Subject: "s", ID: "r"}}}
	a.body.Pages = []ArchiveRow{{ID: "p", Body: json.RawMessage(`"` + strings.Repeat("x", 1000) + `"`)}}
	b, _ := json.Marshal(a.body)
	if err := a.zip(io.Discard, len(b)); err != nil {
		t.Errorf("at the limit: %v", err)
	}
	err := a.zip(io.Discard, len(b)-1)
	var refused refusedArchive
	if !errors.As(err, &refused) || refused.reason != archiveTooLarge || exportStatus(err) != http.StatusRequestEntityTooLarge {
		t.Errorf("over the limit: %v, status %d", err, exportStatus(err))
	}
}
