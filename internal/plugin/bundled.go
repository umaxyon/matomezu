package plugin

// 同梱プラグイン: 実行ファイルに埋め込んだ、pack でまとめた zip（ほかの人に渡す zip と同じ形）。
// 埋め込んだ fs の根の *.zip を 1 つずつ同梱プラグインとし、名乗りは zip の根の matomezu.json から読む

import (
	"archive/zip"
	"bytes"
	"fmt"
	"io/fs"
	"path"
	"slices"
	"strings"
)

// Bundled は、同梱プラグインの 1 つ: 名乗りと、埋め込んだ fs の中の zip の名前
type Bundled struct {
	Manifest Manifest
	File     string
}

// ReadBundled は、fsys の根の *.zip を同梱プラグインとして読む（id の順）。読めない zip・同じ id の zip が 2 つあれば error（ビルドの誤り）
func ReadBundled(fsys fs.FS) ([]Bundled, error) {
	entries, err := fs.ReadDir(fsys, ".")
	if err != nil {
		return nil, err
	}
	var out []Bundled
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".zip") {
			continue
		}
		body, err := fs.ReadFile(fsys, e.Name())
		if err != nil {
			return nil, err
		}
		m, err := zipManifest(body, e.Name())
		if err != nil {
			return nil, err
		}
		if i := slices.IndexFunc(out, func(b Bundled) bool { return b.Manifest.ID == m.ID }); i >= 0 {
			return nil, fmt.Errorf("bundled plugins %s and %s are both %s", out[i].File, e.Name(), m.ID)
		}
		out = append(out, Bundled{Manifest: m, File: e.Name()})
	}
	slices.SortFunc(out, func(a, b Bundled) int { return strings.Compare(a.Manifest.ID, b.Manifest.ID) })
	return out, nil
}

// zipManifest は、pack でまとめた zip（name は error の文に出す名前）の根の matomezu.json を読んで確かめる
func zipManifest(body []byte, name string) (Manifest, error) {
	zr, err := zip.NewReader(bytes.NewReader(body), int64(len(body)))
	if err != nil {
		return Manifest{}, fmt.Errorf("bundled plugin %s: %w", name, err)
	}
	for _, f := range zr.File {
		if path.Clean(f.Name) != ManifestFile {
			continue
		}
		r, err := f.Open()
		if err != nil {
			return Manifest{}, fmt.Errorf("bundled plugin %s: %w", name, err)
		}
		defer r.Close()
		return decodeManifest(r, name)
	}
	return Manifest{}, fmt.Errorf("bundled plugin %s: no %s", name, ManifestFile)
}
