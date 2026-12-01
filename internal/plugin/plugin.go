// Package plugin は、開発者プロジェクトのフォルダを追加プラグインとして読む: TypeScript を、ホストのエンジンで動かす JS と、画面で読む JS（と CSS）に変換する。
//
// フォルダには matomezu.json（Manifest）を置き、入口を 2 つ指す: engine（React なし。プラグインを default で出す）と ui（見た目を結んだプラグインを default で出す）。
// 追加プラグインが借りる名前（plugin-modules の表の名前。matomezu・react など）は取り込まず、
// 動いている matomezu が globalThis.__matomezuModules に置いた実物から取り出す形にする。表に無い名前の import と、借りる物が出していない名前の import は error。
// 変換は Go に組み込んだ esbuild で行うので、利用者が esbuild を別に入れる必要は無い。
package plugin

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"unicode"

	"github.com/evanw/esbuild/pkg/api"
)

// versionPattern は、プラグインの版の形: semver 2.0.0（https://semver.org の正規表現。頭に v を付けない）
var versionPattern = regexp.MustCompile(`^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$`)

// ManifestFile は、フォルダに置くプラグインの説明のファイルの名前
const ManifestFile = "matomezu.json"

// Manifest は、コードを動かす前に読むプラグインの説明
type Manifest struct {
	ID      string `json:"id"`      // プラグインの id（engine の default の id と同じ）
	Version string `json:"version"` // プラグインの版（semver の形。versionPattern）
	Engine  string `json:"engine"`  // ホストのエンジンで動かす入口（フォルダからのパス）
	UI      string `json:"ui"`      // 画面で読む入口（フォルダからのパス）
	// 【ユーザー指示】作ったときのプラグイン API の版。プラグインを配ったあと、本体の版と合うかを確かめるためのフィールドで、外の作り手が書く約束（matomezu.json の形）の一部。
	// 比べる相手のプラグイン API の版と、合わないときの扱いは決めていないので、ホストは読むだけで比べない。使う所が無くても、要らない物として消さない
	PluginAPI string `json:"pluginApi,omitempty"`
	// Dependencies は依存先プラグイン: 使うほかの追加プラグインの id と版の範囲（npm と同じ書き方。^1.2.0 など）
	Dependencies map[string]string `json:"dependencies,omitempty"`
}

// Bundle は変換した追加プラグイン 1 つ
type Bundle struct {
	Dir      string // 読んだフォルダ
	Manifest Manifest
	Engine   string // ホストのエンジンで動かす JS（CommonJS。index.ts から）
	UI       []byte // 画面で import() する JS（ES モジュール。ui.tsx から）
	CSS      []byte // 画面で読む CSS（無ければ nil）
}

// Modules は借りる名前と、それぞれが出している名前。Engine はホストのエンジンの表、UI は画面の表
type Modules struct {
	Engine map[string][]string `json:"engine"`
	UI     map[string][]string `json:"ui"`
}

// Build は dir の追加プラグインを変換する
func Build(dir string, modules Modules) (*Bundle, error) {
	abs, err := filepath.Abs(dir)
	if err != nil {
		return nil, err
	}
	m, err := readManifest(abs)
	if err != nil {
		return nil, err
	}
	b := &Bundle{Dir: abs, Manifest: m}
	engine, err := build(abs, m.Engine, api.FormatCommonJS, modules.Engine)
	if err != nil {
		return nil, err
	}
	b.Engine = string(engine[".js"])
	ui, err := build(abs, m.UI, api.FormatESModule, modules.UI)
	if err != nil {
		return nil, err
	}
	b.UI, b.CSS = ui[".js"], ui[".css"]
	return b, nil
}

// ManifestID は dir の matomezu.json が名乗る id（読めないか、示すのに使えない id なら空）。ほかのフィールドは確かめない（足せなかった追加プラグインを、名乗った id で示すのに使う）
func ManifestID(dir string) string {
	b, err := os.ReadFile(filepath.Join(dir, ManifestFile))
	if err != nil {
		return ""
	}
	var m struct {
		ID string `json:"id"`
	}
	if json.Unmarshal(b, &m) != nil || !plausibleID(m.ID) {
		return ""
	}
	return m.ID
}

// plausibleID は、名乗った id を、外した物を示すのに使えるか: 空でなく、プラグインの id の長さの上限（core/names.ts の PLUGIN_ID_MAX）以下で、
// 本当の id の区切り（:）と空白・制御文字を含まない（形の確かめは台帳アセンブルがするので、ここは示すのに困らないかだけ）
func plausibleID(id string) bool {
	return id != "" && len(id) <= 214 && !strings.ContainsFunc(id, func(r rune) bool { return r == ':' || unicode.IsSpace(r) || unicode.IsControl(r) })
}

// readManifest は dir の matomezu.json を読む。フィールドが足りない・知らないフィールドがある・入口がフォルダの外を指すなら error
func readManifest(dir string) (Manifest, error) {
	var m Manifest
	f, err := os.Open(filepath.Join(dir, ManifestFile))
	if err != nil {
		return m, fmt.Errorf("plugin %s: no %s", dir, ManifestFile)
	}
	defer f.Close()
	dec := json.NewDecoder(f)
	dec.DisallowUnknownFields()
	if err := dec.Decode(&m); err != nil {
		return m, fmt.Errorf("plugin %s: %s: %w", dir, ManifestFile, err)
	}
	for name, v := range map[string]string{"id": m.ID, "version": m.Version, "engine": m.Engine, "ui": m.UI} {
		if v == "" {
			return m, fmt.Errorf("plugin %s: %s needs %q", dir, ManifestFile, name)
		}
	}
	if !versionPattern.MatchString(m.Version) {
		return m, fmt.Errorf("plugin %s: %s: version %q is not a semver version (such as 1.2.0)", dir, ManifestFile, m.Version)
	}
	if err := checkDependencies(m); err != nil {
		return m, fmt.Errorf("plugin %s: %s: %w", dir, ManifestFile, err)
	}
	for _, entry := range []string{m.Engine, m.UI} {
		if filepath.IsAbs(entry) || !filepath.IsLocal(entry) {
			return m, fmt.Errorf("plugin %s: %s: %q is not a path inside the folder", dir, ManifestFile, entry)
		}
	}
	return m, nil
}

// build は入口 1 つを変換し、出したファイルを拡張子ごとに返す
func build(dir, entry string, format api.Format, borrow map[string][]string) (map[string][]byte, error) {
	path := filepath.Join(dir, entry)
	if _, err := os.Stat(path); err != nil {
		return nil, fmt.Errorf("plugin %s: no %s", dir, entry)
	}
	r := api.Build(api.BuildOptions{
		EntryPoints:   []string{path},
		Bundle:        true,
		Format:        format,
		Platform:      api.PlatformNeutral,
		Target:        api.ES2020,
		JSX:           api.JSXAutomatic,
		Outdir:        "out", // 書き出さない（Write が false）。CSS を別のファイルに分けるのに要る
		Write:         false,
		LogLevel:      api.LogLevelSilent,
		Plugins:       []api.Plugin{borrowing(borrow)},
		AbsWorkingDir: dir,
	})
	if len(r.Errors) > 0 {
		for i, m := range r.Errors {
			if g := noExport.FindStringSubmatch(m.Text); g != nil {
				r.Errors[i].Text = fmt.Sprintf("%q has no %q in this matomezu", g[1], g[2])
			}
		}
		msgs := api.FormatMessages(r.Errors, api.FormatMessagesOptions{Kind: api.ErrorMessage})
		return nil, fmt.Errorf("plugin %s: %s", dir, strings.TrimSpace(strings.Join(msgs, "")))
	}
	out := map[string][]byte{}
	for _, f := range r.OutputFiles {
		out[filepath.Ext(f.Path)] = f.Contents
	}
	return out, nil
}

// noExport は、借りる物が出していない名前を import したときの esbuild の文。esbuild の約束でない文を読むので、
// esbuild を上げて文が変わると、断る理由が esbuild の文のままになる（plugin_test.go の無い名前のテストが見張る）
var noExport = regexp.MustCompile(`^No matching export in "matomezu-modules:([^"]+)" for import "([^"]+)"$`)

// identifier は、export const { … } に書ける名前
var identifier = regexp.MustCompile(`^[A-Za-z_$][A-Za-z0-9_$]*$`)

// borrowing は、借りる名前の import を globalThis.__matomezuModules から取り出す形にし、ほかのパッケージの import を error にする。
// 借りる物は出している名前だけを export する ES モジュールにするので、出していない名前の import は esbuild が変換のときに断る
func borrowing(modules map[string][]string) api.Plugin {
	names := make([]string, 0, len(modules))
	for n := range modules {
		names = append(names, n)
	}
	sort.Strings(names)
	return api.Plugin{
		Name: "matomezu-modules",
		Setup: func(pb api.PluginBuild) {
			pb.OnResolve(api.OnResolveOptions{Filter: `^[^./]`}, func(a api.OnResolveArgs) (api.OnResolveResult, error) {
				if filepath.IsAbs(a.Path) {
					return api.OnResolveResult{}, nil
				}
				if _, ok := modules[a.Path]; !ok {
					return api.OnResolveResult{}, errors.New(unknownImport(a.Path, names))
				}
				return api.OnResolveResult{Path: a.Path, Namespace: "matomezu-modules"}, nil
			})
			pb.OnLoad(api.OnLoadOptions{Filter: `.*`, Namespace: "matomezu-modules"}, func(a api.OnLoadArgs) (api.OnLoadResult, error) {
				name, _ := json.Marshal(a.Path)
				var exports []string
				for _, e := range modules[a.Path] {
					if e != "default" && identifier.MatchString(e) {
						exports = append(exports, e)
					}
				}
				js := fmt.Sprintf("const m = globalThis.__matomezuModules[%s]\nexport default m\n", name)
				if len(exports) > 0 {
					js += fmt.Sprintf("export const { %s } = m\n", strings.Join(exports, ", "))
				}
				return api.OnLoadResult{Contents: &js, Loader: api.LoaderJS}, nil
			})
		},
	}
}

// unknownImport は、借りられない名前を読んだときの文。zod は matomezu から読む
func unknownImport(path string, names []string) string {
	if path == "zod" || strings.HasPrefix(path, "zod/") {
		return `import zod from "matomezu" (import { z } from "matomezu"), not from "zod"`
	}
	return fmt.Sprintf("%q cannot be imported here: a plugin imports only %s and its own files", path, strings.Join(names, ", "))
}
