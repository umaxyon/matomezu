package plugin

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"compress/gzip"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// packed は、包みに入れる物 1 つ（link なら中身でなくリンク先）
type packed struct {
	name, text string
	link       bool
}

func zipEntries(t *testing.T, es []packed) []byte {
	t.Helper()
	var buf bytes.Buffer
	w := zip.NewWriter(&buf)
	for _, e := range es {
		h := &zip.FileHeader{Name: e.name, Method: zip.Store}
		if e.link {
			h.SetMode(fs.ModeSymlink | 0o777)
		}
		f, err := w.CreateHeader(h)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := f.Write([]byte(e.text)); err != nil {
			t.Fatal(err)
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func tgzEntries(t *testing.T, es []packed) []byte {
	t.Helper()
	var buf bytes.Buffer
	z := gzip.NewWriter(&buf)
	w := tar.NewWriter(z)
	for _, e := range es {
		h := &tar.Header{Name: e.name, Mode: 0o644, Size: int64(len(e.text)), Typeflag: tar.TypeReg}
		if e.link {
			h = &tar.Header{Name: e.name, Linkname: e.text, Typeflag: tar.TypeSymlink}
		}
		if err := w.WriteHeader(h); err != nil {
			t.Fatal(err)
		}
		if !e.link {
			if _, err := w.Write([]byte(e.text)); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestUnpackProjectDetectsTheArchiveFormat(t *testing.T) {
	t.Parallel()
	files := []packed{{name: "project/matomezu.json", text: "{}"}}
	for name, body := range map[string][]byte{"zip": zipEntries(t, files), "tgz": tgzEntries(t, files)} {
		dst := t.TempDir()
		root, err := UnpackProject(body, dst)
		if err != nil || root != filepath.Join(dst, "project") {
			t.Fatalf("%s: root = %q, %v", name, root, err)
		}
		if got, err := os.ReadFile(filepath.Join(root, "matomezu.json")); err != nil || string(got) != "{}" {
			t.Errorf("%s: matomezu.json = %q, %v", name, got, err)
		}
	}
	if _, err := UnpackProject([]byte("unknown"), t.TempDir()); err == nil || err.Error() != "it is not a zip or a tgz" {
		t.Errorf("unknown format: %v", err)
	}
}

// zip も tgz も同じ守りを通る: 外を指す道は断り、リンクと写さない物は広げず、大きさと数の上限で断る。フォルダ 1 つを包んだ物はその中を返す
func TestZipAndTgzAreUnpackedWithTheSameGuards(t *testing.T) {
	t.Parallel()
	for _, kind := range []struct {
		name  string
		pack  func(*testing.T, []packed) []byte
		apply func(*unpacker, []byte) (string, error)
	}{
		{"zip", zipEntries, (*unpacker).zip},
		{"tgz", tgzEntries, (*unpacker).tgz},
	} {
		for _, c := range []struct {
			name     string
			entries  []packed
			maxBytes int64
			maxFiles int64
			refused  string
			root     string   // 返すフォルダ（dst から）
			absent   []string // 広げない物
		}{
			{name: "outside", entries: []packed{{name: "../evil.txt", text: "x"}}, refused: "outside"},
			{name: "absolute", entries: []packed{{name: "/evil.txt", text: "x"}}, refused: "outside"},
			{name: "one folder", entries: []packed{
				{name: "package/matomezu.json", text: "{}"},
				{name: "package/node_modules/x/index.js", text: "x"},
				{name: "package/.git/HEAD", text: "x"},
				{name: "package/link", text: "/etc/passwd", link: true},
			}, root: "package", absent: []string{"package/node_modules", "package/.git", "package/link"}},
			{name: "too large", entries: []packed{{name: "a", text: "12345"}, {name: "b", text: "678"}}, maxBytes: 7, refused: "too large"},
			{name: "too many", entries: []packed{{name: "a", text: "1"}, {name: "b", text: "2"}}, maxFiles: 1, refused: "more than"},
		} {
			dst := t.TempDir()
			u := newUnpacker(dst)
			if c.maxBytes > 0 {
				u.maxBytes = c.maxBytes
			}
			if c.maxFiles > 0 {
				u.maxFiles = c.maxFiles
			}
			root, err := kind.apply(u, kind.pack(t, c.entries))
			if c.refused != "" {
				if err == nil || !strings.Contains(err.Error(), c.refused) {
					t.Errorf("%s %s: err = %v; want %q", kind.name, c.name, err, c.refused)
				}
				continue
			}
			if err != nil || root != filepath.Join(dst, c.root) {
				t.Errorf("%s %s: root = %q, %v", kind.name, c.name, root, err)
			}
			for _, a := range c.absent {
				if _, err := os.Lstat(filepath.Join(dst, a)); !errors.Is(err, fs.ErrNotExist) {
					t.Errorf("%s %s: %s was unpacked", kind.name, c.name, a)
				}
			}
		}
	}
}
