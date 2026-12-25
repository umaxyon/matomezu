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
	files := map[string]string{"index.ts": `const n = "x"; export default { s: () => require("../plugin/../many/" + n) }`}
	outside, dir := outsideProject(t, files)
	if err := os.Mkdir(filepath.Join(outside, "many"), 0o755); err != nil {
		t.Fatal(err)
	}
	for i := range 3 * maxErrors {
		if err := os.WriteFile(filepath.Join(outside, "many", strconv.Itoa(i)+".json"), []byte("{}"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	_, err := Build(dir, modules)
	if err == nil || strings.Count(err.Error(), outsideText) != maxErrors {
		t.Fatalf("err = %v", err)
	}
}
