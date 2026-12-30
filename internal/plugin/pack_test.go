package plugin

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"testing"
)

// packProject は、npm のライブラリ（ES モジュールのものと、react を require する CommonJS のもの）を使う開発者プロジェクトを書く
func packProject(t *testing.T, extra map[string]string) string {
	t.Helper()
	dir := t.TempDir()
	files := map[string]string{
		ManifestFile:                        `{ "id": "@you/hello", "version": "1.2.0", "title": "Hello", "engine": "index.ts", "ui": "ui.tsx", "pluginApi": "0.1.0", "dependencies": { "@you/other": "^1.0.0" } }`,
		"index.ts":                          "import { definePlugin } from \"matomezu\"\nimport { shout } from \"esm-lib\"\nexport default definePlugin({ id: shout(\"hello\") })\n",
		"ui.tsx":                            "import { definePluginUi } from \"matomezu/ui\"\nimport { badge } from \"cjs-lib\"\nimport \"./ui.css\"\nimport PLUGIN from \".\"\nexport const B = () => <b>{badge()}</b>\nexport default definePluginUi(PLUGIN, {})\n",
		"ui.css":                            ".hello { color: red }\n",
		"README.md":                         "# hello\n",
		"LICENSE":                           "MIT\n",
		"files/a.png":                       "png",
		"test/plugin.test.ts":               "// not shipped\n",
		"node_modules/esm-lib/package.json": `{ "name": "esm-lib", "module": "index.mjs" }`,
		"node_modules/esm-lib/index.mjs":    "export const shout = s => s.toUpperCase() + \"_FROM_ESM_LIB\"\n",
		"node_modules/cjs-lib/package.json": `{ "name": "cjs-lib", "main": "index.js" }`,
		"node_modules/cjs-lib/index.js":     "const React = require(\"react\")\nconst ReactDom = require(\"react-dom\")\nexports.badge = () => React.useState(\"FROM_CJS_LIB\")[0]\nexports.portal = ReactDom.createPortal\n",
	}
	for name, text := range extra {
		files[name] = text
	}
	for name, text := range files {
		path := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func readZip(t *testing.T, path string) map[string]string {
	t.Helper()
	r, err := zip.OpenReader(path)
	if err != nil {
		t.Fatal(err)
	}
	defer r.Close()
	got := map[string]string{}
	for _, f := range r.File {
		rc, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		var b bytes.Buffer
		if _, err := b.ReadFrom(rc); err != nil {
			t.Fatal(err)
		}
		rc.Close()
		got[f.Name] = b.String()
	}
	return got
}

func TestPacksTheLibrariesAndLeavesTheBorrowedNames(t *testing.T) {
	dir := packProject(t, nil)
	out := filepath.Join(t.TempDir(), "hello.zip")
	if _, err := Pack(dir, out, modules); err != nil {
		t.Fatal(err)
	}
	got := readZip(t, out)
	var names []string
	for n := range got {
		names = append(names, n)
	}
	sort.Strings(names)
	// ソース・テスト・node_modules は入れない
	if want := []string{"LICENSE", "README.md", "engine.js", "files/a.png", ManifestFile, "ui.css", "ui.js"}; !reflect.DeepEqual(names, want) {
		t.Fatalf("the zip has %v, want %v", names, want)
	}
	engine, ui := got["engine.js"], got["ui.js"]
	if !strings.Contains(engine, "_FROM_ESM_LIB") || !strings.Contains(ui, "FROM_CJS_LIB") {
		t.Fatalf("the libraries are not bundled in:\nengine:\n%s\nui:\n%s", engine, ui)
	}
	// ES モジュールの import は、名前ごと import のまま（入れる側が、出していない名前を断れる）
	if !strings.Contains(engine, `import { definePlugin } from "matomezu"`) || !strings.Contains(ui, `import { definePluginUi } from "matomezu/ui"`) {
		t.Fatalf("the imports of borrowed names are not kept:\nengine:\n%s\nui:\n%s", engine, ui)
	}
	if !strings.Contains(engine, `from "matomezu"`) || !strings.Contains(ui, `from "react"`) || !strings.Contains(ui, `from "react-dom"`) || !strings.Contains(ui, `from "react/jsx-runtime"`) {
		t.Fatalf("the borrowed names are not left as imports:\nengine:\n%s\nui:\n%s", engine, ui)
	}
	// ライブラリの require("react") も import に直る（require のままだと画面で動かしたときに落ちる）
	if strings.Contains(ui, `require("`) {
		t.Fatalf("ui still requires a borrowed name:\n%s", ui)
	}
	if !strings.HasPrefix(ui, `import "./ui.css";`) || !strings.Contains(got["ui.css"], "color: red") {
		t.Fatalf("the CSS is not split into ui.css:\n%s", ui)
	}
	var m Manifest
	if err := json.Unmarshal([]byte(got[ManifestFile]), &m); err != nil {
		t.Fatal(err)
	}
	want := Manifest{ID: "@you/hello", Version: "1.2.0", Title: "Hello", Engine: "engine.js", UI: "ui.js", PluginAPI: "0.1.0", Dependencies: map[string]string{"@you/other": "^1.0.0"}}
	if !reflect.DeepEqual(m, want) {
		t.Fatalf("matomezu.json is %+v, want %+v", m, want)
	}
}

func TestThePackedZipInstallsAsItIs(t *testing.T) {
	out := filepath.Join(t.TempDir(), "hello.zip")
	if _, err := Pack(packProject(t, nil), out, modules); err != nil {
		t.Fatal(err)
	}
	dst := t.TempDir()
	for name, text := range readZip(t, out) {
		path := filepath.Join(dst, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	b, err := Build(dst, modules)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(b.Engine, `globalThis.__matomezuModules["matomezu"]`) || len(b.CSS) == 0 {
		t.Fatalf("the packed plugin is not built as installed:\n%s", b.Engine)
	}
}

func TestPacksTheSameZipFromTheSameProject(t *testing.T) {
	dir := packProject(t, nil)
	a, b := filepath.Join(t.TempDir(), "a.zip"), filepath.Join(t.TempDir(), "b.zip")
	for _, out := range []string{a, b} {
		if _, err := Pack(dir, out, modules); err != nil {
			t.Fatal(err)
		}
	}
	x, _ := os.ReadFile(a)
	y, _ := os.ReadFile(b)
	if !bytes.Equal(x, y) {
		t.Fatal("two packs of the same project differ")
	}
}

func TestRefusesToPackWhatWouldBeTwoCopies(t *testing.T) {
	ui, engine := "node_modules/cjs-lib/index.js", "node_modules/esm-lib/index.mjs"
	for _, c := range []struct{ name, file, lib, want string }{
		{"react-dom in the engine", engine, "import \"react-dom\"\nexport const shout = s => s", `reads "react-dom"`}, // エンジン用の表は react-dom を借りない
		{"a path of a borrowed package", ui, "require(\"react/jsx-dev-runtime\")\nexports.badge = () => 1", `reads "react/jsx-dev-runtime"`},
		{"matomezu/testing", ui, "require(\"matomezu/testing\")\nexports.badge = () => 1", `reads "matomezu/testing"`},
		{"zod", ui, "require(\"zod\")\nexports.badge = () => 1", "reads zod"},
	} {
		t.Run(c.name, func(t *testing.T) {
			dir := packProject(t, map[string]string{c.file: c.lib + "\n"})
			out := filepath.Join(t.TempDir(), "hello.zip")
			_, err := Pack(dir, out, modules)
			if err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("got %v, want an error with %q", err, c.want)
			}
			if _, err := os.Stat(out); !os.IsNotExist(err) {
				t.Fatal("a zip was written")
			}
		})
	}
}

func TestPacksTheScaffold(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "hello")
	if _, err := Scaffold(dir, "@you/hello"); err != nil {
		t.Fatal(err)
	}
	out := filepath.Join(t.TempDir(), "x.zip")
	if _, err := Pack(dir, out, modules); err != nil {
		t.Fatal(err)
	}
}

func TestNamesThePackAfterTheIDAndVersion(t *testing.T) {
	for id, want := range map[string]string{"@you/hello": "you-hello-0.1.0.zip", "hello": "hello-0.1.0.zip"} {
		if got := PackFile(Manifest{ID: id, Version: "0.1.0"}); got != want {
			t.Fatalf("PackFile(%s) = %s, want %s", id, got, want)
		}
	}
}

func TestRefusesToPackANameTheBorrowedModuleDoesNotHave(t *testing.T) {
	dir := packProject(t, map[string]string{"index.ts": "import { definePlugin, nope } from \"matomezu\"\nexport default definePlugin({ id: nope })\n"})
	_, err := Pack(dir, filepath.Join(t.TempDir(), "x.zip"), modules)
	if err == nil || !strings.Contains(err.Error(), `"matomezu" has no "nope"`) {
		t.Fatalf("got %v", err)
	}
}

func TestPacksAFolderToPublishToNpm(t *testing.T) {
	out := filepath.Join(t.TempDir(), "npm")
	if err := PackDir(packProject(t, nil), out, modules); err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(filepath.Join(out, "package.json"))
	if err != nil {
		t.Fatal(err)
	}
	var pkg struct {
		Name     string            `json:"name"`
		Version  string            `json:"version"`
		Keywords []string          `json:"keywords"`
		Engines  map[string]string `json:"engines"`
		Files    []string          `json:"files"`
	}
	if err := json.Unmarshal(b, &pkg); err != nil {
		t.Fatal(err)
	}
	if pkg.Name != "@you/hello" || pkg.Version != "1.2.0" || !reflect.DeepEqual(pkg.Files, []string{"engine.js", "files", ManifestFile, "ui.css", "ui.js"}) {
		t.Fatalf("package.json is %s", b)
	}
	// 版の範囲は、ホストの版でなく、プラグインが matomezu.json に書いた版から
	if !reflect.DeepEqual(pkg.Keywords, []string{"matomezu-plugin"}) || !reflect.DeepEqual(pkg.Engines, map[string]string{"matomezu-plugin-api": "^0.1.0"}) {
		t.Fatalf("package.json is %s", b)
	}
	if _, err := Build(out, modules); err != nil {
		t.Fatal(err)
	}
	// 空でないフォルダには書かない
	if err := PackDir(packProject(t, nil), out, modules); err == nil || !strings.Contains(err.Error(), "not empty") {
		t.Fatalf("got %v", err)
	}
}
