package plugin

// ほかの人に渡す zip にまとめる（matomezu pack-plugin）: 開発者プロジェクトの engine と ui の入口を、npm のライブラリを取り込んでバンドルし、
// 入れる側がそのまま読める zip（根に matomezu.json・engine.js・ui.js・ui.css・files/・README・LICENSE）にする。npm に出すフォルダ（同じ中身と package.json）にもできる。
// 借りる名前（plugin-modules の表の名前）は取り込まず import のまま残す。取り込むと 2 つになって動かない物（表の名前のパッケージのほかの所・エンジンの側の react-dom・zod）は断る。
// まとめた物は Build（入れるときの変換）で確かめ、通らなければ zip を作らない

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/evanw/esbuild/pkg/api"
)

// packedEngine・packedUI・packedCSS は、まとめた入口のファイルの名前（zip の根）
const (
	packedEngine = "engine.js"
	packedUI     = "ui.js"
	packedCSS    = "ui.css"
)

// zipTime は、zip の中のファイルの時刻（同じ中身から同じ zip を作るため、いつも同じにする）
var zipTime = time.Date(1980, 1, 1, 0, 0, 0, 0, time.UTC)

// PackFile は、ほかの人に渡す zip の既定の名前: <スコープ>-<名前>-<版>.zip（@you/hello の 0.1.0 なら you-hello-0.1.0.zip）
func PackFile(m Manifest) string {
	name := strings.ReplaceAll(strings.TrimPrefix(m.ID, "@"), "/", "-")
	return name + "-" + m.Version + ".zip"
}

// Pack は、dir の開発者プロジェクトをほかの人に渡す zip にまとめ、out に zip を書く（在れば置き換える）。out が空なら今のディレクトリの PackFile。書いた zip の道を返す
func Pack(dir, out string, modules Modules) (string, error) {
	m, packed, err := packChecked(dir, modules)
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(packed)
	if out == "" {
		out = PackFile(m)
	}
	if err := writeZip(packed, out); err != nil {
		return "", err
	}
	return out, nil
}

// PackDir は、zip と同じ中身に npm の package.json（name は id、version は版）を足して、out のフォルダ（空か、まだ無いフォルダ）に書く。そのフォルダで npm publish する
func PackDir(dir, out string, modules Modules) error {
	if entries, err := os.ReadDir(out); err == nil && len(entries) > 0 {
		return fmt.Errorf("%s is not empty", out)
	} else if err != nil && !os.IsNotExist(err) {
		return err
	}
	m, packed, err := packChecked(dir, modules)
	if err != nil {
		return err
	}
	defer os.RemoveAll(packed)
	if err := writePackageJSON(packed, m); err != nil {
		return err
	}
	if err := os.MkdirAll(out, 0o755); err != nil {
		return err
	}
	return CopyProject(packed, out)
}

// packChecked は、dir の入口をまとめて作業用のフォルダに書き、入れるときの変換（Build）で確かめる。返すフォルダは呼ぶ側が消す
func packChecked(dir string, modules Modules) (Manifest, string, error) {
	abs, err := filepath.Abs(dir)
	if err != nil {
		return Manifest{}, "", err
	}
	m, err := readManifest(abs, abs)
	if err != nil {
		return Manifest{}, "", err
	}
	tmp, err := os.MkdirTemp("", "matomezu-pack-")
	if err != nil {
		return Manifest{}, "", err
	}
	if err := packInto(abs, m, tmp, modules); err != nil {
		os.RemoveAll(tmp)
		return Manifest{}, "", err
	}
	if _, err := Build(tmp, modules); err != nil {
		os.RemoveAll(tmp)
		return Manifest{}, "", fmt.Errorf("the packed plugin cannot be installed: %w", err)
	}
	return m, tmp, nil
}

// npm に出した追加プラグインを、レジストリで探して、合う版を中身を取らずに選ぶための印。公開した物に残るので、変えると前の物が見つからなくなる
const (
	npmKeyword   = "matomezu-plugin"     // keywords に入れる語
	npmAPIEngine = "matomezu-plugin-api" // engines の、使えるプラグイン API の版の範囲の名前
)

// writePackageJSON は、dir（まとめた中身）に npm の package.json を書く。files は dir の中の物（README・LICENSE は npm が足すので書かない）
func writePackageJSON(dir string, m Manifest) error {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	files := []string{}
	for _, e := range entries {
		lower := strings.ToLower(e.Name())
		if !strings.HasPrefix(lower, "readme") && !strings.HasPrefix(lower, "license") && !strings.HasPrefix(lower, "licence") {
			files = append(files, e.Name())
		}
	}
	pkg := struct {
		Name        string            `json:"name"`
		Version     string            `json:"version"`
		Description string            `json:"description,omitempty"`
		Keywords    []string          `json:"keywords"`
		Engines     map[string]string `json:"engines"`
		Files       []string          `json:"files"`
	}{m.ID, m.Version, m.Description, []string{npmKeyword}, map[string]string{npmAPIEngine: apiRange(m.PluginAPI)}, files}
	b, err := json.MarshalIndent(pkg, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, "package.json"), append(b, '\n'), 0o644)
}

// packInto は、src の入口をまとめ、matomezu.json と zip に入れるファイルと一緒に dst に書く
func packInto(src string, m Manifest, dst string, modules Modules) error {
	engine, err := pack(src, m.Engine, api.PlatformNeutral, modules.Engine)
	if err != nil {
		return err
	}
	ui, err := pack(src, m.UI, api.PlatformBrowser, modules.UI)
	if err != nil {
		return err
	}
	if len(engine[".css"]) > 0 {
		return fmt.Errorf("plugin %s: %s imports CSS: only the ui entry can", src, m.Engine)
	}
	uiJS := ui[".js"]
	files := map[string][]byte{packedEngine: engine[".js"]}
	if css := ui[".css"]; len(css) > 0 {
		files[packedCSS] = css
		uiJS = append([]byte(fmt.Sprintf("import %q;\n", "./"+packedCSS)), uiJS...)
	}
	files[packedUI] = uiJS
	m.Engine, m.UI = packedEngine, packedUI
	manifest, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return err
	}
	files[ManifestFile] = append(manifest, '\n')
	for name, b := range files {
		if err := os.WriteFile(filepath.Join(dst, name), b, 0o644); err != nil {
			return err
		}
	}
	if err := copyShipped(src, dst); err != nil {
		return err
	}
	return nil
}

// copyShipped は、src の zip に入れるファイル（files/ と、根の README・LICENSE）を dst に写す
func copyShipped(src, dst string) error {
	if fi, err := os.Stat(filepath.Join(src, "files")); err == nil && fi.IsDir() {
		if err := CopyProject(filepath.Join(src, "files"), filepath.Join(dst, "files")); err != nil {
			return err
		}
	}
	entries, err := os.ReadDir(src)
	if err != nil {
		return err
	}
	for _, e := range entries {
		lower := strings.ToLower(e.Name())
		if !e.Type().IsRegular() || !(strings.HasPrefix(lower, "readme") || strings.HasPrefix(lower, "license") || strings.HasPrefix(lower, "licence")) {
			continue
		}
		if err := copyFile(filepath.Join(src, e.Name()), filepath.Join(dst, e.Name())); err != nil {
			return err
		}
	}
	return nil
}

// pack は入口 1 つを、npm のライブラリを取り込んでまとめる（借りる名前は import のまま。ES モジュールで、読める形のまま）
func pack(dir, entry string, platform api.Platform, borrow map[string][]string) (map[string][]byte, error) {
	path := filepath.Join(dir, entry)
	if _, err := os.Stat(path); err != nil {
		return nil, fmt.Errorf("plugin %s: no %s", dir, entry)
	}
	o := buildOptions(dir, path, api.FormatESModule)
	o.Platform = platform
	o.MainFields = []string{"module", "main"}
	if platform == api.PlatformBrowser {
		o.MainFields = []string{"browser", "module", "main"}
	}
	// フォルダの外も読む（node_modules はフォルダの外にも在りうる）。流すのは開発者で、まとめた物は Build で確かめる
	o.Plugins = []api.Plugin{leaving(borrow)}
	return run(dir, o)
}

// leaving は、借りる名前を取り込まずに import のまま残し、取り込むと 2 つになる物を断る。ほかのパッケージは node_modules から取り込む。
// require で読んだ借りる名前は、その名前を外から読み直すだけの中継のモジュールに向ける（ライブラリの require("react") が import に直る。直接外に出すと require のまま残り、画面で動かすまで気づけない）
func leaving(modules map[string][]string) api.Plugin {
	names := make([]string, 0, len(modules))
	packages := map[string]bool{"react-dom": true, "zod": true} // 画面の側は react-dom を借りるので、表の名前として先に残る
	for n := range modules {
		names = append(names, n)
		packages[packageOf(n)] = true
	}
	sort.Strings(names)
	return api.Plugin{
		Name: "matomezu-pack",
		Setup: func(pb api.PluginBuild) {
			pb.OnResolve(api.OnResolveOptions{Filter: `^[^./]`}, func(a api.OnResolveArgs) (api.OnResolveResult, error) {
				if filepath.IsAbs(a.Path) {
					return api.OnResolveResult{}, nil
				}
				if a.Namespace == "matomezu-pack" {
					return api.OnResolveResult{Path: a.Path, External: true}, nil
				}
				if _, ok := modules[a.Path]; ok {
					if a.Kind == api.ResolveJSRequireCall {
						return api.OnResolveResult{Path: a.Path, Namespace: "matomezu-pack"}, nil
					}
					// import のまま残す（入れる側の変換が、借りる物の出していない名前を断れるように）
					return api.OnResolveResult{Path: a.Path, External: true}, nil
				}
				if packages[packageOf(a.Path)] {
					return api.OnResolveResult{}, errors.New(notPackable(a.Path, a.Importer, names))
				}
				return api.OnResolveResult{}, nil
			})
			pb.OnLoad(api.OnLoadOptions{Filter: `.*`, Namespace: "matomezu-pack"}, func(a api.OnLoadArgs) (api.OnLoadResult, error) {
				name, _ := json.Marshal(a.Path)
				// 入れる側の変換（borrowing）は、どの名前にも default を出す
				js := fmt.Sprintf("export * from %s\nexport { default } from %s\n", name, name)
				return api.OnLoadResult{Contents: &js, Loader: api.LoaderJS}, nil
			})
		},
	}
}

// packageOf は、import の名前のパッケージの名前（react/jsx-runtime なら react、@scope/name/x なら @scope/name）
func packageOf(path string) string {
	parts := strings.SplitN(path, "/", 3)
	if strings.HasPrefix(path, "@") && len(parts) > 1 {
		return parts[0] + "/" + parts[1]
	}
	return parts[0]
}

// notPackable は、取り込めない名前を読んだときの文。ライブラリの中から読んだときは、そのライブラリが使えない事を言う
func notPackable(path, importer string, names []string) string {
	inLibrary := strings.Contains(filepath.ToSlash(importer), "/node_modules/")
	switch {
	case packageOf(path) == "zod" && inLibrary:
		return fmt.Sprintf("%s reads zod: a library that reads zod cannot be packed (a plugin uses the zod of matomezu, and two of them do not work together)", importer)
	case packageOf(path) == "zod":
		return unknownImport(path, names)
	case inLibrary:
		return fmt.Sprintf("%s reads %q: a library that reads it cannot be packed (matomezu gives a plugin only %s, and a second copy does not work)", importer, path, strings.Join(names, ", "))
	}
	return unknownImport(path, names)
}

// writeZip は、dir の中を out の zip に書く（名前の順、同じ時刻で。out の隣に書いてから置き換える）
func writeZip(dir, out string) error {
	var paths []string
	err := filepath.WalkDir(dir, func(path string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.Type().IsRegular() {
			paths = append(paths, path)
		}
		return nil
	})
	if err != nil {
		return err
	}
	sort.Strings(paths)
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for _, path := range paths {
		rel, err := filepath.Rel(dir, path)
		if err != nil {
			return err
		}
		w, err := zw.CreateHeader(&zip.FileHeader{Name: filepath.ToSlash(rel), Method: zip.Deflate, Modified: zipTime})
		if err != nil {
			return err
		}
		f, err := os.Open(path)
		if err != nil {
			return err
		}
		_, err = io.Copy(w, f)
		f.Close()
		if err != nil {
			return err
		}
	}
	if err := zw.Close(); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(out), "."+filepath.Base(out)+"-")
	if err != nil {
		return err
	}
	if _, err := tmp.Write(buf.Bytes()); err != nil {
		tmp.Close()
		os.Remove(tmp.Name())
		return err
	}
	if err := tmp.Close(); err != nil {
		os.Remove(tmp.Name())
		return err
	}
	if err := os.Rename(tmp.Name(), out); err != nil {
		os.Remove(tmp.Name())
		return err
	}
	return nil
}
