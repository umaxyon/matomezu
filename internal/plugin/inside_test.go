package plugin

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

const outsideText = "a plugin reads only the files in its own folder"

// outsideProject は、フォルダの外に secret.json などを置いた開発者プロジェクト。files の OUTSIDE は、外のフォルダのパスになる
func outsideProject(t *testing.T, files map[string]string) (outside, dir string) {
	t.Helper()
	outside = t.TempDir()
	dir = filepath.Join(outside, "plugin")
	all := map[string]string{
		"secret.json":                  `{"k":"SECRET"}`,
		"secret.ts":                    `export default { k: "SECRET" }`,
		"secret.css":                   `a{content:"SECRET"}`,
		"tsconfig-base.json":           "SECRET{{",
		"node_modules/.pk/secret.json": `{"k":"SECRET"}`,
		"plugin/matomezu.json":         manifest,
		"plugin/index.ts":              "export default {}\n",
		"plugin/ui.tsx":                "export default {}\n",
	}
	for name, text := range files {
		all["plugin/"+name] = strings.ReplaceAll(text, "OUTSIDE", filepath.ToSlash(outside))
	}
	for name, text := range all {
		p := filepath.Join(outside, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return outside, dir
}

func refusesOutside(t *testing.T, dir string) {
	t.Helper()
	_, err := Build(dir, modules)
	if err == nil || !strings.Contains(err.Error(), outsideText) {
		t.Fatalf("err = %v, want %q", err, outsideText)
	}
	if strings.Contains(err.Error(), "SECRET") {
		t.Fatalf("the error shows the file outside: %v", err)
	}
}

func TestRefusesToReadOutsideTheFolder(t *testing.T) {
	cases := map[string]map[string]string{
		"relative":      {"index.ts": `import s from "../secret.json"; export default { s }`},
		"absolute":      {"index.ts": `import s from "OUTSIDE/secret.json"; export default { s }`},
		"from a folder": {"index.ts": `import s from "./a/b"; export default { s }`, "a/b.ts": `import s from "../../secret.json"; export default s`},
		"with a variable": {
			"index.ts": `const n = "cret"; export default { s: () => require("../se" + n + ".json") }`},
		"a package whose name starts with a dot": {"index.ts": `import s from ".pk/secret.json"; export default { s }`},
		"a Windows share":                        {"index.ts": `import s from "\\\\host\\share\\x.json"; export default { s }`},
		"a CSS import":                           {"ui.tsx": `import "./a.css"; export default {}`, "a.css": `@import "../secret.css";`},
		"a CSS url of another host":              {"ui.tsx": `import "./a.css"; export default {}`, "a.css": `a { background: url(//host/x.png) }`},
		"a CSS url":                              {"ui.tsx": `import "./a.css"; export default {}`, "a.css": `a { background: url(../secret.json) }`},
	}
	for name, files := range cases {
		t.Run(name, func(t *testing.T) {
			_, dir := outsideProject(t, files)
			refusesOutside(t, dir)
		})
	}
}

func TestRefusesALinkThatLeavesTheFolder(t *testing.T) {
	for name, link := range map[string][2]string{
		"file":   {"secret.json", "link.json"},
		"folder": {".", "link"},
		"entry":  {"secret.ts", "index.ts"},
	} {
		t.Run(name, func(t *testing.T) {
			from := map[string]string{"file": "./link.json", "folder": "./link/secret.json"}[name]
			outside, dir := outsideProject(t, map[string]string{"index.ts": `import s from "` + from + `"; export default { s }`})
			if name == "entry" {
				if err := os.Remove(filepath.Join(dir, "index.ts")); err != nil {
					t.Fatal(err)
				}
			}
			symlink(t, filepath.Join(outside, link[0]), filepath.Join(dir, link[1]))
			refusesOutside(t, dir)
		})
	}
}

// 開発者プロジェクトのフォルダがシンボリックリンクの先に在っても（macOS の /tmp など）、中の import は読める
func TestReadsInsideAFolderReachedByALink(t *testing.T) {
	outside, dir := outsideProject(t, map[string]string{
		"index.ts": `import s from "./a/b"; export default { s }`,
		"a/b.ts":   `import s from "../in.json"; export default s`,
		"in.json":  `{"k":"INSIDE"}`,
	})
	link := filepath.Join(outside, "link")
	symlink(t, dir, link)
	b, err := Build(link, modules)
	if err != nil || !strings.Contains(b.Engine, "INSIDE") {
		t.Fatalf("err = %v", err)
	}
}

func TestDoesNotReadTheTsconfig(t *testing.T) {
	_, dir := outsideProject(t, map[string]string{"tsconfig.json": `{"extends":"../tsconfig-base.json"}`})
	if _, err := Build(dir, modules); err != nil {
		t.Fatal(err)
	}
}

func TestStaysInside(t *testing.T) {
	for _, c := range []struct {
		from, path string
		want       bool
	}{
		{".", "./x", true}, {"a", "../x", true}, {"a", "..", true}, {".", ".", true}, {"a", `..\x`, true}, {".", "./..x", true},
		{".", "../x", false}, {"a", "../../x", false}, {".", "..", false}, {"a", `.\..\..\x`, false},
		{".", "/x", false}, {".", "//host/share/x", false}, {".", `\\host\share\x`, false}, {".", `\\?\C:\x`, false},
		{".", `C:\x`, false}, {".", "C:/x", false}, {".", "C:x", false}, {".", ".x/y", false},
	} {
		if got := staysInside(c.from, c.path); got != c.want {
			t.Errorf("staysInside(%q, %q) = %v", c.from, c.path, got)
		}
	}
}

func symlink(t *testing.T, to, at string) {
	t.Helper()
	if err := os.Symlink(to, at); err != nil {
		t.Skip("no symbolic links here:", err) // Windows では権限が要る
	}
}

func TestTypeOnlyImportsMayLeaveTheFolder(t *testing.T) {
	_, dir := outsideProject(t, map[string]string{"index.ts": `import type { S } from "../types"; const s: S = 1; export default { s }`})
	if _, err := Build(dir, modules); err != nil {
		t.Fatal(err)
	}
}

func TestShowsOnlySomeOfManyErrors(t *testing.T) {
	text := ""
	for i := range 3 * maxErrors {
		text += "import \"../many/" + strconv.Itoa(i) + ".json\"\n"
	}
	_, dir := outsideProject(t, map[string]string{"index.ts": text + "export default {}"})
	_, err := Build(dir, modules)
	if err == nil || strings.Count(err.Error(), outsideText) != maxErrors {
		t.Fatalf("err = %v", err)
	}
}

// 変数の入った import は、外を指せば、esbuild が外のフォルダを歩く前に断る（合うファイルが無くても断るのは、歩いた結果で決めていないから）。中を指す物と、相対パスでない物は通る
func TestVariableImports(t *testing.T) {
	code := func(call string) string {
		return "enum E { A = '../', B = A + A, C = B + B }\nconst n = String(1); export default { s: () => " + call + " }"
	}
	for call, outside := range map[string]bool{
		`require("../none/" + n)`:                                                 true,
		`require("../../../../../../../../../none/" + n)`:                         true,
		"import(`../${n}/none.ts`)":                                               true,
		"import(`./${n}/x`).catch(() => 1)":                                       false,
		`require("." + "./" + ("none/" + n))`:                                     true,
		`require("./" + ("../none/" + n))`:                                        true,
		"require(`.${'.'}/none/${n}`)":                                            true,
		`require(E.C + "none/" + n)`:                                              true,
		`requ\u0069re("\x2e./none/" + n)`:                                         true,
		"(() => { try { return require(`../${n}/none`) } catch { return 1 } })()": true,
		`require("./a/" + n)`:                                                     false,
		`require("./a/../a/b" + n)`:                                               false,
		`require("./" + n + "/../../none")`:                                       false,
		"import(`./a/${n}.ts`)":                                                   false,
		`require(n)`:                                                              false,
		`require("some/" + n)`:                                                    false,
	} {
		t.Run(call, func(t *testing.T) {
			_, dir := outsideProject(t, map[string]string{"index.ts": code(call), "a/b1.ts": "export default 1"})
			if outside {
				refusesOutside(t, dir)
				return
			}
			if _, err := Build(dir, modules); err != nil {
				t.Fatal(err)
			}
		})
	}
}

// 下のフォルダのコードから、.. でフォルダの中を指す物は通る（フォルダがシンボリックリンクの先に在っても）。フォルダの外まで出る物は断る
func TestVariableImportsFromAFolder(t *testing.T) {
	for path, outside := range map[string]bool{"../in/": false, "../../none/": true} {
		out, dir := outsideProject(t, map[string]string{
			"index.ts": `import s from "./a/b"; export default { s }`,
			"a/b.ts":   "export default (n: string) => import(`" + path + "${n}.ts`)",
			"in/c.ts":  `export default "INSIDE"`,
		})
		link := filepath.Join(out, "link")
		symlink(t, dir, link)
		if outside {
			refusesOutside(t, link)
			continue
		}
		b, err := Build(link, modules)
		if err != nil || !strings.Contains(b.Engine, "INSIDE") {
			t.Fatalf("err = %v", err)
		}
	}
}

func TestShowsWhereAVariableImportIs(t *testing.T) {
	_, dir := outsideProject(t, map[string]string{"index.ts": "\nexport default (n: string) => import(`../none/${n}`)"})
	if _, err := Build(dir, modules); err == nil || !strings.Contains(err.Error(), "index.ts:2:") {
		t.Fatalf("err = %v", err)
	}
}

func TestShowsASyntaxErrorOnce(t *testing.T) {
	_, dir := outsideProject(t, map[string]string{"index.ts": "export default (("})
	_, err := Build(dir, modules)
	if err == nil || strings.Count(err.Error(), "Unexpected end of file") != 1 || !strings.Contains(err.Error(), "index.ts:1:") {
		t.Fatalf("err = %v", err)
	}
}

// esbuild は、拡張子の無いファイルもコードとして読む
func TestVariableImportsInAFileWithoutAnExtension(t *testing.T) {
	_, dir := outsideProject(t, map[string]string{
		"index.ts": `import s from "./code"; export default { s }`,
		"code":     `const n = String(1); export default () => require("../none/" + n)`,
	})
	refusesOutside(t, dir)
}

// .. でない点は、いくつ在っても断らない
func TestManyDotsAreFine(t *testing.T) {
	text := "export const all = [" + strings.Repeat(`"Loading...", "./a", "x.",`+"\n", maxUps) + "]\nexport default (n: string) => import(`./a/${n}.ts`)"
	_, dir := outsideProject(t, map[string]string{"index.ts": text, "a/b.ts": "export default 1"})
	if _, err := Build(dir, modules); err != nil {
		t.Fatal(err)
	}
}

func TestRefusesTooManyUps(t *testing.T) {
	_, dir := outsideProject(t, map[string]string{"index.ts": "export default (n) => require('" + strings.Repeat("../", maxUps+1) + "' + n)"})
	if _, err := Build(dir, modules); err == nil || !strings.Contains(err.Error(), "relative paths") {
		t.Fatalf("err = %v", err)
	}
}
