package server

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"image"
	"image/png"
	"io"
	"reflect"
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
func readZip(b []byte) (*archived, error) {
	return readArchive(bytes.NewReader(b), int64(len(b)), quietSteps())
}

// quietSteps は、誰にも知らせない進み具合
func quietSteps() *archiveSteps {
	return newArchiveSteps(context.Background(), importSpans, &archiveStop{}, func(archiveStep) {})
}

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
		"broken json":     {with("archive.json", []byte("{")), archiveNotArchive},
		"two of one list": {with("archive.json", []byte(`{"records":[],"records":[]}`)), archiveNotArchive},
		"more after it":   {with("archive.json", []byte(`{"records":[]} {}`)), archiveNotArchive},
		"one id twice":    {with("archive.json", []byte(`{"pages":[{"id":"p","body":{}}],"folders":[{"id":"p","body":{}}]}`)), archiveNotArchive},
		"no manifest":     {with("manifest.json", nil), archiveNotArchive},
		"a newer format":  {with("manifest.json", manifest(ArchiveFormat+1)), archiveNewer},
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

// 書き出したときのまま（中身が名前と合う）なのに、この常駐が受けない画像は、並びから抜いて notTaken に入れ、ほかは読む。
// 読めない所がほかにもあれば、not-archive で断る
func TestReadArchiveLeavesOutTheImagesItDoesNotTake(t *testing.T) {
	t.Parallel()
	var img bytes.Buffer
	_ = png.Encode(&img, image.NewRGBA(image.Rect(0, 0, 3, 2)))
	good := sha256Hex(img.Bytes())
	outside := []byte(`<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><style>a{fill:u\72l(http://x/a)}</style></svg>`)
	script := []byte(`<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><script>1</script></svg>`)
	manifest, _ := json.Marshal(ArchiveManifest{Format: ArchiveFormat, Root: engine.WorkKey{Subject: "s", ID: "r"}})
	body, _ := json.Marshal(ArchiveBody{Assets: []ArchiveAsset{{ID: sha256Hex(outside)}, {ID: good}, {ID: sha256Hex(script)}}})
	files := map[string][]byte{
		"manifest.json": manifest, "archive.json": body, "assets/" + good: img.Bytes(),
		"assets/" + sha256Hex(outside): outside, "assets/" + sha256Hex(script): script,
	}
	a, err := readZip(archiveZip(t, files))
	if err != nil {
		t.Fatal(err)
	}
	if len(a.body.Assets) != 1 || a.body.Assets[0].ID != good {
		t.Errorf("assets = %+v", a.body.Assets)
	}
	if want := []string{sha256Hex(outside), sha256Hex(script)}; !reflect.DeepEqual(a.notTaken, want) {
		t.Errorf("notTaken = %v, want %v", a.notTaken, want)
	}
	files["assets/"+good] = []byte("broken")
	var refused refusedArchive
	if _, err := readZip(archiveZip(t, files)); !errors.As(err, &refused) || refused.reason != archiveNotArchive {
		t.Errorf("with a broken image too: %v", err)
	}
}

// zip の中のファイルは、開いた中身が上限ちょうどまで読め、超えれば not-archive（zip の大きさでは断らない）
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
	if _, err := readZipFile(z.File[0], 999); !errors.As(err, &refused) || refused.reason != archiveNotArchive {
		t.Errorf("over the limit: %v", err)
	}
}

// 画像の合計は限らない: 画像だけで 64MB を超えるアーカイブも、書き出した物をそのまま読める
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
	if err := out.zip(&z, quietSteps()); err != nil {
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

// archive.json は 1 件ずつ書いても、全部を一度に書いた JSON と同じ中身で、読めば元の物になる。空の並びは null でも読める
func TestTheBodyOfAnArchiveIsWrittenAndReadOneByOne(t *testing.T) {
	t.Parallel()
	want := ArchiveBody{
		Records:  []ArchiveRecord{{Subject: "s", ID: "r", Body: json.RawMessage(`{"id":"r","text":"\u003cb\u003e"}`)}, {Subject: "s", ID: "q", Body: json.RawMessage(`1`), DefVersion: 2}},
		Books:    []engine.ArchiveBook{{Backyard: "b", WorkKey: engine.WorkKey{Subject: "s", ID: "r"}, Book: "f"}},
		Pages:    []ArchiveRow{{ID: "p", Body: json.RawMessage(`{"kind":"page"}`)}},
		Folders:  []ArchiveRow{{ID: "f", Body: json.RawMessage(`{}`)}},
		Counters: []storage.Counter{{Subject: "s", Scope: "r", Next: 3}},
		Assets:   []ArchiveAsset{{ID: "a", Mime: "image/png", Width: 1, Height: 2}},
	}
	var written bytes.Buffer
	if err := want.write(&written, func(float64) error { return nil }); err != nil {
		t.Fatal(err)
	}
	if whole, _ := json.Marshal(want); !bytes.Equal(written.Bytes(), whole) {
		t.Fatalf("written = %s\nwhole = %s", written.Bytes(), whole)
	}
	var got ArchiveBody
	if err := readBody(json.NewDecoder(&written), &got); err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("read = %+v, %v", got, err)
	}
	var empty ArchiveBody
	if err := readBody(json.NewDecoder(strings.NewReader(`{"records":null,"later":{"x":[1]},"pages":[]}`)), &empty); err != nil || len(empty.Records) != 0 {
		t.Fatalf("read = %+v, %v", empty, err)
	}
}

// やめると、読むのも書き出すのも途中で止まる
func TestArchiveStepsStopWhenCancelled(t *testing.T) {
	t.Parallel()
	cancelled := func(err error) bool {
		var refused refusedArchive
		return errors.As(err, &refused) && refused.reason == archiveCancelled
	}
	a := &archived{manifest: ArchiveManifest{Format: ArchiveFormat, Root: engine.WorkKey{Subject: "s", ID: "r"}}}
	a.body.Pages = []ArchiveRow{{ID: "p", Body: json.RawMessage(`{}`)}}
	var z bytes.Buffer
	if err := a.zip(&z, quietSteps()); err != nil {
		t.Fatal(err)
	}
	steps := quietSteps()
	steps.stop.cancel()
	if err := a.zip(io.Discard, steps); !cancelled(err) {
		t.Errorf("zip = %v", err)
	}
	if _, err := readArchive(bytes.NewReader(z.Bytes()), int64(z.Len()), steps); !cancelled(err) {
		t.Errorf("read = %v", err)
	}
}
