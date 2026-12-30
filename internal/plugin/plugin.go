// Package plugin は、開発者プロジェクトのフォルダを追加プラグインとして読む: TypeScript を、ホストのエンジンで動かす JS と、画面で読む JS（と CSS）に変換する。
//
// フォルダには matomezu.json（Manifest）を置き、入口を 2 つ指す: engine（React なし。プラグインを default で出す）と ui（見た目を結んだプラグインを default で出す）。
// 追加プラグインが借りる名前（plugin-modules の表の名前。matomezu・react など）は取り込まず、
// 動いている matomezu が globalThis.__matomezuModules に置いた実物から取り出す形にする。表に無い名前の import と、借りる物が出していない名前の import は error。
// 変換は Go に組み込んだ esbuild で行うので、利用者が esbuild を別に入れる必要は無い。
package plugin

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"unicode"

	"github.com/Masterminds/semver/v3"
	"github.com/evanw/esbuild/pkg/api"
)

// ManifestFile は、フォルダに置くプラグインの説明のファイルの名前
const ManifestFile = "matomezu.json"

// Manifest は、コードを動かす前に読むプラグインの説明
type Manifest struct {
	ID          string `json:"id"`                    // プラグインの id（npm のパッケージ名の形。engine の default の id と同じ）
	Version     string `json:"version"`               // プラグインの版（semver 2.0.0 の形。頭に v を付けない）
	Title       string `json:"title"`                 // プラグインの名前（固有名なので言語ごとに持たない。無効の間もコードを動かさずに出せるよう、ここだけに書く）
	Description string `json:"description,omitempty"` // プラグインの概要（名前と同じく、ここだけに書く）
	Engine      string `json:"engine"`                // ホストのエンジンで動かす入口（フォルダからのパス）
	UI          string `json:"ui"`                    // 画面で読む入口（フォルダからのパス）
	// 作ったときのプラグイン API の版。ホストのプラグイン API の版が ^pluginApi を満たさなければ読まない（APIFits）
	PluginAPI string `json:"pluginApi"`
	// Dependencies は依存先プラグイン: 使うほかの追加プラグインの id と版の範囲（npm と同じ書き方。^1.2.0 など）
	Dependencies map[string]string `json:"dependencies,omitempty"`
}

// Bundle は変換した追加プラグイン 1 つ
type Bundle struct {
	Dir      string // 読んだフォルダ
	Manifest Manifest
	Engine   string // ホストのエンジンで動かす JS（CommonJS。index.ts から）
	UI       []byte // 画面で import() する JS（ES モジュール。matomezu.json の ui から）
	CSS      []byte // 画面で読む CSS（無ければ nil）
}

// Modules は借りる名前と、それぞれが出している名前。Engine はホストのエンジンの表、UI は画面の表
type Modules struct {
	Engine map[string][]string `json:"engine"`
	UI     map[string][]string `json:"ui"`
}

// Build は dir の追加プラグインを変換する
func Build(dir string, modules Modules) (*Bundle, error) {
	return BuildFrom(dir, Origin{}, modules)
}

// BuildFrom は、インストール元 origin から作業用のフォルダ dir に写した追加プラグインを変換する。error の文には、このマシンの場所から来た物なら、dir でなく元の場所を出す
func BuildFrom(dir string, origin Origin, modules Modules) (*Bundle, error) {
	abs, err := filepath.Abs(dir)
	if err != nil {
		return nil, err
	}
	shown := abs
	if origin.Kind == OriginPath {
		shown = origin.Path
	}
	m, err := readManifest(abs, shown)
	if err != nil {
		return nil, err
	}
	b := &Bundle{Dir: abs, Manifest: m}
	engine, err := build(abs, shown, m.Engine, api.FormatCommonJS, modules.Engine)
	if err != nil {
		return nil, err
	}
	b.Engine = string(engine[".js"])
	ui, err := build(abs, shown, m.UI, api.FormatESModule, modules.UI)
	if err != nil {
		return nil, err
	}
	b.UI, b.CSS = ui[".js"], ui[".css"]
	return b, nil
}

// ManifestID は dir の matomezu.json が名乗る id（読めないか、示すのに使えない id なら空）。ほかのフィールドは確かめない（足せなかった追加プラグインを、名乗った id で示すのに使う）
func ManifestID(dir string) string {
	if checkManifestFile(dir) != nil {
		return ""
	}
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

// packageName は npm のパッケージ名の形（小文字・数字と - . _ ~。@<スコープ>/<名前> も）。小文字だけなので、大文字と小文字だけが違う 2 つの id は無い
var packageName = regexp.MustCompile(`^(?:@[a-z0-9-~][a-z0-9-._~]*/)?[a-z0-9-~][a-z0-9-._~]*$`)

// builtinScope は、ビルトインプラグインの id の頭（追加プラグインは名乗れない。AI はこの頭で matomezu の物と追加プラグインの物を見分ける）
const builtinScope = "@matomezu/"

// CheckID は、追加プラグインの id が npm のパッケージ名の形で、プラグインの id の長さの上限（core/names.ts の PLUGIN_ID_MAX）以下で、ビルトインの頭でないかを確かめる
func CheckID(id string) error {
	if len(id) > 214 || !packageName.MatchString(id) {
		return fmt.Errorf("id %q is not an npm package name (lowercase letters, digits and - . _ ~, such as my-plugin or @me/my-plugin)", id)
	}
	if strings.HasPrefix(id, builtinScope) {
		return fmt.Errorf("id %q starts with %s, which only built-in plugins use", id, builtinScope)
	}
	return nil
}

// ErrAPIVersion は、プラグインが作ったときのプラグイン API の版と、ホストの版が合わない
var ErrAPIVersion = errors.New("does not fit the plugin API")

// apiRange は、プラグイン API の版 made で作ったプラグインを使えるホストの、プラグイン API の版の範囲（npm の書き方）
func apiRange(made string) string {
	return "^" + made
}

// APIFits は、プラグインが作ったときのプラグイン API の版 made で、ホストのプラグイン API の版 host を使えるか（host が apiRange を満たすか。npm の caret と同じく、0.x の間は小さな版も同じでなければ合わない）。合わなければ ErrAPIVersion
func APIFits(made, host string) error {
	if _, err := semver.StrictNewVersion(made); err != nil {
		return fmt.Errorf("pluginApi %q is not a semver version (such as 0.1.2)", made)
	}
	c, err := semver.NewConstraint(apiRange(made))
	if err != nil {
		return err
	}
	v, err := semver.StrictNewVersion(host)
	if err != nil {
		return err
	}
	if !c.Check(v) {
		return fmt.Errorf("pluginApi %s %w %s of this matomezu (update the one that is older)", made, ErrAPIVersion, host)
	}
	return nil
}

// checkManifestFile は、dir の matomezu.json がふつうのファイルかを、中身を読まずに確かめる（シンボリックリンクは、フォルダの外を指せるので断る）
func checkManifestFile(dir string) error {
	info, err := os.Lstat(filepath.Join(dir, ManifestFile))
	if err != nil {
		return fmt.Errorf("plugin %s: no %s", dir, ManifestFile)
	}
	if !info.Mode().IsRegular() {
		return fmt.Errorf("plugin %s: %s is not a regular file", dir, ManifestFile)
	}
	return nil
}

// readManifest は dir の matomezu.json を読む。フィールドが足りない・知らないフィールドがある・入口がフォルダの外を指すなら error。shown は error の文に出すフォルダ
func readManifest(dir, shown string) (Manifest, error) {
	f, err := os.Open(filepath.Join(dir, ManifestFile))
	if err != nil {
		return Manifest{}, fmt.Errorf("plugin %s: no %s", shown, ManifestFile)
	}
	defer f.Close()
	return decodeManifest(f, shown)
}

// decodeManifest は、dir（error の文に出す在りか）の matomezu.json の中身 r を読んで確かめる（readManifest）。
// プラグイン API の版を先に比べる: 後の版で足したフィールドや型の変わったフィールドを持つ物を、知らないフィールドでなく、版が合わないと断るため
func decodeManifest(r io.Reader, dir string) (Manifest, error) {
	var m Manifest
	body, err := io.ReadAll(r)
	if err != nil {
		return m, fmt.Errorf("plugin %s: %s: %w", dir, ManifestFile, err)
	}
	var made struct {
		PluginAPI string `json:"pluginApi"`
	}
	// pluginApi が読めない・無いときは、下の厳しい読み方が断る
	if json.NewDecoder(bytes.NewReader(body)).Decode(&made) == nil && made.PluginAPI != "" {
		if err := APIFits(made.PluginAPI, APIVersion); err != nil {
			return m, fmt.Errorf("plugin %s: %s: %w", dir, ManifestFile, err)
		}
	}
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&m); err != nil {
		return m, fmt.Errorf("plugin %s: %s: %w", dir, ManifestFile, err)
	}
	for _, f := range []struct{ name, v string }{{"id", m.ID}, {"version", m.Version}, {"title", m.Title}, {"engine", m.Engine}, {"ui", m.UI}, {"pluginApi", m.PluginAPI}} {
		if f.v == "" {
			return m, fmt.Errorf("plugin %s: %s needs %q", dir, ManifestFile, f.name)
		}
	}
	if err := CheckID(m.ID); err != nil {
		return m, fmt.Errorf("plugin %s: %s: %w", dir, ManifestFile, err)
	}
	if _, err := semver.StrictNewVersion(m.Version); err != nil {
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

// build は dir の入口 1 つを変換し、出したファイルを拡張子ごとに返す。shown は error の文に出すフォルダ
func build(dir, shown, entry string, format api.Format, borrow map[string][]string) (map[string][]byte, error) {
	path := filepath.Join(dir, entry)
	if _, err := os.Stat(path); err != nil {
		return nil, fmt.Errorf("plugin %s: no %s", shown, entry)
	}
	o := buildOptions(dir, path, format)
	o.Platform = api.PlatformNeutral
	// tsconfig.json は読まない（extends でフォルダの外を読め、入れた先の親のフォルダの物も効く）
	o.TsconfigRaw = "{}"
	o.Plugins = []api.Plugin{inside(dir), borrowing(borrow)}
	return run(shown, o)
}

// buildOptions は、変換（Build）とほかの人に渡す zip にまとめる（Pack）とで同じ esbuild の設定。Platform と Plugins と、tsconfig.json を読むかは呼ぶ側が決める
func buildOptions(dir, path string, format api.Format) api.BuildOptions {
	return api.BuildOptions{
		EntryPoints:   []string{path},
		Bundle:        true,
		Format:        format,
		Target:        api.ES2020,
		JSX:           api.JSXAutomatic,
		Outdir:        "out", // 書き出さない（Write が false）。CSS を別のファイルに分けるのに要る
		Write:         false,
		LogLevel:      api.LogLevelSilent,
		AbsWorkingDir: dir,
	}
}

// maxErrors は、文に出す error の数（全部出すと、間違いの多いコードで文が長くなりすぎる）
const maxErrors = 10

// run は esbuild を流し、出したファイルを拡張子ごとに返す。shown は error の文に出すフォルダ
func run(shown string, o api.BuildOptions) (map[string][]byte, error) {
	r := api.Build(o)
	if len(r.Errors) > 0 {
		for i, m := range r.Errors {
			if g := noExport.FindStringSubmatch(m.Text); g != nil {
				r.Errors[i].Text = fmt.Sprintf("%q has no %q in this matomezu", g[1], g[2])
			}
		}
		msgs := api.FormatMessages(r.Errors[:min(len(r.Errors), maxErrors)], api.FormatMessagesOptions{Kind: api.ErrorMessage})
		return nil, fmt.Errorf("plugin %s: %s", shown, strings.TrimSpace(strings.Join(msgs, "")))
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
				if a.Kind == api.ResolveEntryPoint {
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
