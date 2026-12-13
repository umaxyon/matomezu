package plugin

// 同梱プラグイン: 実行ファイルに埋め込んだ、pack でまとめた zip（ほかの人に渡す zip と同じ形）。
// 埋め込んだ fs の根の *.zip を 1 つずつ同梱プラグインとし、名乗りは zip の根の matomezu.json から読む

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io/fs"
	"maps"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"

	"github.com/evanw/esbuild/pkg/api"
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

// PackMark は、dir の開発者プロジェクトのうち、pack が zip に入れる物の元（入口からたどるファイル・matomezu.json・files/・根の README と LICENSE）の、
// 名前と中身の印。テストのファイルや設定だけを直しても変わらない（同梱プラグインの版の上げ忘れの見張りが比べる）
func PackMark(dir string, modules Modules) (string, error) {
	abs, err := filepath.Abs(dir)
	if err != nil {
		return "", err
	}
	m, err := readManifest(abs)
	if err != nil {
		return "", err
	}
	names := map[string]bool{ManifestFile: true}
	for _, e := range []struct {
		entry    string
		platform api.Platform
		borrow   map[string][]string
	}{{m.Engine, api.PlatformNeutral, modules.Engine}, {m.UI, api.PlatformBrowser, modules.UI}} {
		inputs, err := packInputs(abs, e.entry, e.platform, e.borrow)
		if err != nil {
			return "", err
		}
		for _, name := range inputs {
			names[name] = true
		}
	}
	shipped := filepath.Join(abs, "files")
	if fi, err := os.Stat(shipped); err == nil && fi.IsDir() {
		files, err := projectFiles(shipped)
		if err != nil {
			return "", err
		}
		for name, p := range files {
			if p != "" {
				names[path.Join("files", filepath.ToSlash(name))] = true
			}
		}
	}
	entries, err := os.ReadDir(abs)
	if err != nil {
		return "", err
	}
	for _, e := range entries {
		lower := strings.ToLower(e.Name())
		if e.Type().IsRegular() && (strings.HasPrefix(lower, "readme") || strings.HasPrefix(lower, "license") || strings.HasPrefix(lower, "licence")) {
			names[e.Name()] = true
		}
	}
	h := sha256.New()
	for _, name := range slices.Sorted(maps.Keys(names)) {
		b, err := os.ReadFile(filepath.Join(abs, filepath.FromSlash(name)))
		if err != nil {
			return "", err
		}
		fmt.Fprintf(h, "%q\n%d\n", name, len(b))
		h.Write(b)
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// packInputs は、入口 entry を pack でまとめるときに esbuild が読むファイルの、dir からの道（/ 区切り。借りる名前などファイルでない物は除く）
func packInputs(dir, entry string, platform api.Platform, borrow map[string][]string) ([]string, error) {
	o := buildOptions(dir, filepath.Join(dir, entry), api.FormatESModule)
	o.Platform = platform
	o.MainFields = []string{"module", "main"}
	if platform == api.PlatformBrowser {
		o.MainFields = []string{"browser", "module", "main"}
	}
	o.Plugins = []api.Plugin{leaving(borrow)}
	o.Metafile = true
	r := api.Build(o)
	if len(r.Errors) > 0 {
		msgs := api.FormatMessages(r.Errors, api.FormatMessagesOptions{Kind: api.ErrorMessage})
		return nil, fmt.Errorf("plugin %s: %s", dir, strings.TrimSpace(strings.Join(msgs, "")))
	}
	var meta struct {
		Inputs map[string]json.RawMessage `json:"inputs"`
	}
	if err := json.Unmarshal([]byte(r.Metafile), &meta); err != nil {
		return nil, err
	}
	var out []string
	for name := range meta.Inputs {
		if strings.Contains(name, ":") {
			continue // 借りる名前の中継など、ファイルでない物（<namespace>:<道>）
		}
		out = append(out, name)
	}
	return out, nil
}
