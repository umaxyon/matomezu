package plugin

import (
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

// 例のプラグインが借りる名前（本物の一覧は engine.js が持つ。internal/engine と internal/server のテストが本物で変換する）
var matomezuExports = []string{"addPageIn", "createBookIn", "defineArt", "defineMessages", "definePlugin", "NO_ITEM", "NO_PAGE", "pagesOf", "pluginKit", "settingOr", "WRITTEN", "z"}

var modules = Modules{
	Engine: map[string][]string{"matomezu": matomezuExports},
	UI: map[string][]string{
		"matomezu":          matomezuExports,
		"matomezu/ui":       {"AddArtDialog", "artIcon", "artUiOf", "artView", "usePerform", "usePageById", "useItem", "definePluginUi", "defineWidget", "Dialog", "useCommand", "useMessages", "useUserSetting", "TextField"},
		"react":             {"useState"},
		"react/jsx-runtime": {"Fragment", "jsx", "jsxs"},
		"react-dom":         {"createPortal"},
	},
}

func TestBuildsAnExamplePluginBorrowingTheModules(t *testing.T) {
	b, err := Build("../../test/added-plugins/ex2", modules)
	if err != nil {
		t.Fatal(err)
	}
	for name, js := range map[string]string{"engine": b.Engine, "ui": string(b.UI)} {
		if !strings.Contains(js, `globalThis.__matomezuModules["matomezu"]`) || !strings.Contains(js, `id: "diamond"`) {
			t.Fatalf("%s does not borrow matomezu or lacks the plugin:\n%s", name, js)
		}
		// 借りた物（zod・React）を取り込んでいない
		if strings.Contains(js, "ZodError") || strings.Contains(js, "useState") && name == "engine" {
			t.Fatalf("%s bundles a borrowed module", name)
		}
	}
	if !strings.Contains(string(b.UI), `globalThis.__matomezuModules["react/jsx-runtime"]`) || !strings.Contains(string(b.UI), "export {") {
		t.Fatalf("ui is not an ES module borrowing react/jsx-runtime:\n%s", b.UI)
	}
	if b.CSS != nil {
		t.Fatalf("ex2 has no CSS, got %s", b.CSS)
	}
}

func TestBuildsTheCSSOfAPlugin(t *testing.T) {
	b, err := Build("../../test/added-plugins/ex1", modules)
	if err != nil {
		t.Fatal(err)
	}
	if len(b.CSS) == 0 {
		t.Fatal("ex1 imports a CSS module, but no CSS was built")
	}
}

func write(t *testing.T, files map[string]string) string {
	t.Helper()
	dir := t.TempDir()
	for name, text := range files {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

const manifest = `{ "id": "x", "version": "1.0.0", "title": "X", "engine": "index.ts", "ui": "ui.tsx", "pluginApi": "0.1.0" }`

func TestRefusesImportsThatAreNotBorrowed(t *testing.T) {
	// 借りる物が出していない名前は、見た目の側でも変換のときに断る
	dir := write(t, map[string]string{
		"matomezu.json": manifest,
		"index.ts":      "export default { id: \"x\" }\n",
		"ui.tsx":        "import { useNothing } from \"matomezu/ui\"\nexport default { v: useNothing }\n",
	})
	if _, err := Build(dir, modules); err == nil || !strings.Contains(err.Error(), `"matomezu/ui" has no "useNothing" in this matomezu`) {
		t.Fatalf("err = %v", err)
	}

	cases := map[string]string{
		`import { z } from "zod"`:            `import { z } from "matomezu"`,
		`import { x } from "left-pad"`:       `"left-pad" cannot be imported`,
		`import { useT } from "matomezu/ui"`: `"matomezu/ui" cannot be imported`,             // index.ts は見た目を読まない
		`import { nothing } from "matomezu"`: `"matomezu" has no "nothing" in this matomezu`, // 動いている matomezu が出していない名前
	}
	for line, want := range cases {
		dir := write(t, map[string]string{
			"matomezu.json": manifest,
			"index.ts":      line + "\nexport default { id: \"x\", v: [" + strings.Fields(line)[2] + "] }\n",
			"ui.tsx":        "export default {}\n",
		})
		_, err := Build(dir, modules)
		if err == nil || !strings.Contains(err.Error(), want) {
			t.Fatalf("%s: err = %v, want %q", line, err, want)
		}
	}
}

func TestAcceptsImportsTheBorrowedModulesHave(t *testing.T) {
	// 名前を指さない取り込み（default・* as）・型だけの取り込み・出し直しは、出している名前の一覧で断らない
	dir := write(t, map[string]string{
		"matomezu.json": manifest,
		"index.ts": "import type { Nothing } from \"matomezu\"\nimport { type Other } from \"matomezu\"\n" +
			"export { definePlugin } from \"matomezu\"\nconst n: Nothing | Other | undefined = undefined\nexport default { id: \"x\", n }\n",
		"ui.tsx": "import React from \"react\"\nimport { createPortal } from \"react-dom\"\nimport * as ui from \"matomezu/ui\"\nimport { Unknown } from \"matomezu/ui\"\n" +
			"const u: Unknown | undefined = undefined\nexport default { r: React.useState, p: createPortal, d: ui.defineWidget, u }\n",
	})
	if _, err := Build(dir, modules); err != nil {
		t.Fatal(err)
	}
}

func TestNeedsBothEntries(t *testing.T) {
	dir := write(t, map[string]string{"matomezu.json": manifest, "index.ts": "export default {}\n"})
	if _, err := Build(dir, modules); err == nil || !strings.Contains(err.Error(), "no ui.tsx") {
		t.Fatalf("err = %v", err)
	}
}

func TestReadsTheEntriesFromTheManifest(t *testing.T) {
	dir := write(t, map[string]string{
		"matomezu.json": `{ "id": "x", "version": "1.0.0", "title": "X", "description": "Does x", "engine": "e.ts", "ui": "v.tsx", "pluginApi": "0.1.0", "dependencies": { "@a/parts": "^1.2.0" } }`,
		"e.ts":          "export default { id: \"x\" }\n",
		"v.tsx":         "export default { id: \"x\" }\n",
	})
	b, err := Build(dir, modules)
	if err != nil {
		t.Fatal(err)
	}
	want := Manifest{ID: "x", Version: "1.0.0", Title: "X", Description: "Does x", Engine: "e.ts", UI: "v.tsx", PluginAPI: "0.1.0", Dependencies: map[string]string{"@a/parts": "^1.2.0"}}
	if !reflect.DeepEqual(b.Manifest, want) || !strings.Contains(b.Engine, `id: "x"`) {
		t.Fatalf("bundle = %+v", b)
	}
}

// 版は semver の形なら、プレリリースとビルドの印が付いていても読む
func TestReadsASemverVersion(t *testing.T) {
	for _, v := range []string{"0.1.0", "1.2.3-beta.1", "1.0.0+build.5", "2.0.0-rc.1+sha.abc"} {
		files := map[string]string{
			"matomezu.json": `{ "id": "x", "version": "` + v + `", "title": "X", "engine": "index.ts", "ui": "ui.tsx", "pluginApi": "0.1.0" }`,
			"index.ts":      "export default {}\n",
			"ui.tsx":        "export default {}\n",
		}
		if b, err := Build(write(t, files), modules); err != nil || b.Manifest.Version != v {
			t.Fatalf("%s: err = %v", v, err)
		}
	}
}

func TestRefusesAManifestThatDoesNotSayEnough(t *testing.T) {
	const tail = `"engine": "index.ts", "ui": "ui.tsx", "pluginApi": "0.1.0"`
	cases := map[string]string{
		"": "no matomezu.json",
		`{ "id": "x", "version": "1.0.0", "title": "X", "engine": "index.ts", "pluginApi": "0.1.0" }`:                    `needs "ui"`,
		`{ "id": "x", "title": "X", ` + tail + ` }`:                                                                      `needs "version"`,
		`{ "id": "x", "version": "1.0.0", ` + tail + ` }`:                                                                `needs "title"`,
		`{ "id": "x", "version": "1.0.0", "title": "X", "engine": "index.ts", "ui": "ui.tsx" }`:                          `needs "pluginApi"`,
		`{ "id": "x", "version": "1.0.0", "title": "X", "engine": "index.ts", "ui": "ui.tsx", "pluginApi": "0.2.0" }`:    "does not fit the plugin API",
		`{ "id": "x", "version": "1.0.0", "title": "X", "engine": "index.ts", "ui": "ui.tsx", "pluginApi": "1.0" }`:      `pluginApi "1.0" is not a semver version`,
		`{ "id": "My-Plugin", "version": "1.0.0", "title": "X", ` + tail + ` }`:                                          "is not an npm package name",
		`{ "id": "@matomezu/x", "version": "1.0.0", "title": "X", ` + tail + ` }`:                                        "only built-in plugins use",
		`{ "id": "x", "version": "v1.0.0", "title": "X", ` + tail + ` }`:                                                 "not a semver version",
		`{ "id": "x", "version": "1.0", "title": "X", ` + tail + ` }`:                                                    "not a semver version",
		`{ "id": "x", "version": "1.0.0", "title": "X", ` + tail + `, "name": "X" }`:                                     `unknown field "name"`,
		`{ "id": "x", "version": "1.0.0", "title": "X", "engine": "../index.ts", "ui": "ui.tsx", "pluginApi": "0.1.0" }`: "not a path inside the folder",
		`{ "id": "x", "version": "1.0.0", "title": "X", ` + tail + `, "dependencies": { "x": "^1.0.0" } }`:               "depends on itself",
		`{ "id": "x", "version": "1.0.0", "title": "X", ` + tail + `, "dependencies": { "a:b": "^1.0.0" } }`:             "is not a plugin id",
		`{ "id": "x", "version": "1.0.0", "title": "X", ` + tail + `, "dependencies": { "y": "hello" } }`:                "is not a version range",
		`{ "id": "x", "version": "1.0.0", "title": "X", ` + tail + `, "dependencies": { "y": 1 } }`:                      "cannot unmarshal",
	}
	for text, want := range cases {
		files := map[string]string{"index.ts": "export default {}\n", "ui.tsx": "export default {}\n"}
		if text != "" {
			files["matomezu.json"] = text
		}
		if _, err := Build(write(t, files), modules); err == nil || !strings.Contains(err.Error(), want) {
			t.Fatalf("%s: err = %v, want %q", text, err, want)
		}
	}
}

// 版の合わない物は、知らないフィールドや型の変わったフィールドがあっても、版が合わないと断る（どちらを更新するかを伝えるため）
func TestComparesTheAPIVersionBeforeTheOtherFields(t *testing.T) {
	const head = `{ "id": "x", "version": "1.0.0", "title": "X", "engine": "index.ts", "ui": "ui.tsx", `
	for _, text := range []string{
		head + `"pluginApi": "99.0.0", "later": true }`,
		head + `"later": { "a": [1] }, "pluginApi": "99.0.0" }`,
		head + `"pluginApi": "99.0.0", "dependencies": ["y"] }`,
		`{ "id": "x", "version": 1, "title": { "en": "X" }, "pluginApi": "99.0.0" }`,
	} {
		_, err := decodeManifest(strings.NewReader(text), "x")
		if err == nil || !strings.Contains(err.Error(), "pluginApi 99.0.0 does not fit the plugin API") {
			t.Errorf("%s: err = %v", text, err)
		}
		if !errors.Is(err, ErrAPIVersion) {
			t.Errorf("%s: %v is not ErrAPIVersion", text, err)
		}
	}
	// 版の書き方の誤りと、合う版の知らないフィールドは、版が合わないとは言わない
	for _, text := range []string{head + `"pluginApi": "1.0" }`, head + `"pluginApi": "` + APIVersion + `", "later": true }`} {
		if _, err := decodeManifest(strings.NewReader(text), "x"); err == nil || errors.Is(err, ErrAPIVersion) {
			t.Errorf("%s: err = %v", text, err)
		}
	}
	// pluginApi そのものの型が違えば、版を比べずに断る
	if _, err := decodeManifest(strings.NewReader(head+`"pluginApi": 1 }`), "x"); err == nil || !strings.Contains(err.Error(), "cannot unmarshal") {
		t.Errorf("err = %v", err)
	}
}

// プラグイン API の版は、ホストの版が ^pluginApi を満たすときだけ合う（0.x の間は小さな版も同じでなければ合わない）
func TestAPIFits(t *testing.T) {
	cases := []struct {
		made, host string
		fits       bool
	}{
		{"0.1.0", "0.1.2", true},
		{"0.1.2", "0.1.2", true},
		{"0.1.3", "0.1.2", false},
		{"0.2.0", "0.1.2", false},
		{"0.1.0", "0.2.0", false},
		{"1.2.0", "1.5.0", true},
		{"1.2.0", "2.0.0", false},
	}
	for _, c := range cases {
		if err := APIFits(c.made, c.host); (err == nil) != c.fits {
			t.Errorf("APIFits(%s, %s) = %v, want fits %v", c.made, c.host, err, c.fits)
		}
	}
}
