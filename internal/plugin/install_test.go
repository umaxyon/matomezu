package plugin

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// 入れた物のフォルダは id ごと（スコープの付く id は @スコープ/名前）。id の形でない物と root の外は断る
func TestInstallDir(t *testing.T) {
	root := t.TempDir()
	for id, want := range map[string]string{"hello": "hello", "@you/hello": "@you/hello"} {
		if got, err := InstallDir(root, id); err != nil || got != filepath.Join(root, filepath.FromSlash(want)) {
			t.Fatalf("%s: %s, %v", id, got, err)
		}
	}
	for _, id := range []string{"", "..", "../x", "@you/../x", "A", "@matomezu/base"} {
		if got, err := InstallDir(root, id); err == nil {
			t.Fatalf("%q was taken: %s", id, got)
		}
	}
}

// 入れた物を、スコープの下も読む。. で始まる物（入れる途中の物）とファイルは読まない
func TestInstalledDirs(t *testing.T) {
	root := t.TempDir()
	if dirs, err := InstalledDirs(filepath.Join(root, "none")); err != nil || dirs != nil {
		t.Fatalf("no folder: %v, %v", dirs, err)
	}
	for _, d := range []string{"b", "@you/a", "@you/.install-1", ".install-2/new"} {
		if err := os.MkdirAll(filepath.Join(root, filepath.FromSlash(d)), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(root, "note.txt"), nil, 0o644); err != nil {
		t.Fatal(err)
	}
	want := []string{filepath.Join(root, "@you", "a"), filepath.Join(root, "b")}
	if dirs, err := InstalledDirs(root); err != nil || !slices.Equal(dirs, want) {
		t.Fatalf("dirs = %v, %v", dirs, err)
	}
}

// 写すと同じ中身になるかは、写す物の名前と中身で比べる（node_modules と . で始まる物は見ない）。写した物を入れ替え、取りやめると前の物に戻る
func TestPlaceAndSameProject(t *testing.T) {
	t.Parallel()
	src := t.TempDir()
	write := func(rel, body string) {
		t.Helper()
		p := filepath.Join(src, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("matomezu.json", `{"version":"1.0.0"}`)
	write("files/a.svg", "a")
	root := filepath.Join(t.TempDir(), "plugins")
	dir := filepath.Join(root, "@me", "x")
	if same, err := SameProject(src, dir); err != nil || same {
		t.Fatalf("before placing: %v, %v", same, err)
	}
	place := func() (putBack, done func(), err error) {
		tmp, err := takeIn(root, src)
		if err != nil {
			return nil, nil, err
		}
		return swapIn(root, tmp, "@me/x", Origin{Kind: OriginPath, Path: src})
	}
	_, done, err := place()
	if err != nil {
		t.Fatal(err)
	}
	done()
	if same, err := SameProject(src, dir); err != nil || !same {
		t.Fatalf("after placing: %v, %v", same, err)
	}
	write("node_modules/m/index.js", "m")
	write(".git/HEAD", "h")
	if same, err := SameProject(src, dir); err != nil || !same {
		t.Fatalf("with skipped things: %v, %v", same, err)
	}
	write("matomezu.json", `{"version":"1.0.1"}`)
	if same, err := SameProject(src, dir); err != nil || same {
		t.Fatalf("with another version: %v, %v", same, err)
	}
	write("matomezu.json", `{"version":"1.0.0"}`)
	write("files/b.svg", "b")
	if same, err := SameProject(src, dir); err != nil || same {
		t.Fatalf("with another file: %v, %v", same, err)
	}
	putBack, done, err := place()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "files", "b.svg")); err != nil {
		t.Fatalf("not replaced: %v", err)
	}
	putBack()
	done()
	if _, err := os.Stat(filepath.Join(dir, "files", "b.svg")); !os.IsNotExist(err) {
		t.Fatalf("not put back: %v", err)
	}
	if entries, _ := os.ReadDir(filepath.Join(root, "@me")); len(entries) != 1 {
		t.Fatalf("work folders are left: %v", entries)
	}
	if entries, _ := os.ReadDir(root); len(entries) != 1 {
		t.Fatalf("work folders are left: %v", entries)
	}
}

// 定義のファイルがフォルダの外へのシンボリックリンクなら、その中身を読まず、error の文にも出さない。文に出すフォルダは、作業用のフォルダでなく元の場所
func TestInstallDoesNotReadLinkedDefinitions(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct{ link, want string }{
		"matomezu.json":             {"matomezu.json", "is not a regular file"},
		"package.json":              {"package.json", ""},
		"package.json of a folder":  {"in/package.json", ""},
		"a broken import, for text": {"", "in/gone"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			files := map[string]string{"index.ts": `import s from "./in/a"; export default { s }`, "in/a.ts": "export default 1"}
			if c.link == "" {
				files["index.ts"] = `import s from "./in/gone"; export default { s }`
			}
			outside, dir := outsideProject(t, files)
			if c.link != "" {
				at := filepath.Join(dir, filepath.FromSlash(c.link))
				_ = os.Remove(at)
				symlink(t, filepath.Join(outside, "tsconfig-base.json"), at) // 中身は SECRET{{
			}
			root := filepath.Join(t.TempDir(), "plugins")
			_, _, done, err := InstallProject(root, dir, "", Origin{Kind: OriginPath, Path: dir}, modules, func(string) bool { return false })
			if err == nil {
				done()
			}
			if c.want == "" {
				if err != nil {
					t.Fatal(err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), c.want) || !strings.Contains(err.Error(), dir) ||
				strings.Contains(err.Error(), "SECRET") || strings.Contains(err.Error(), ".install-") {
				t.Fatalf("err = %v", err)
			}
			if entries, _ := os.ReadDir(root); len(entries) != 0 {
				t.Fatalf("work folders are left: %v", entries)
			}
		})
	}
}

// 開発者プロジェクトのフォルダがシンボリックリンクの先に在っても、写して入れられる
func TestInstallsAFolderReachedByALink(t *testing.T) {
	t.Parallel()
	outside, dir := outsideProject(t, nil)
	link := filepath.Join(outside, "link")
	symlink(t, dir, link)
	root := filepath.Join(t.TempDir(), "plugins")
	b, _, done, err := InstallProject(root, link, "", Origin{Kind: OriginPath, Path: link}, modules, func(string) bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	done()
	if want, err := InstallDir(root, b.Manifest.ID); err != nil || b.Dir != want {
		t.Fatalf("dir = %s, want %s, %v", b.Dir, want, err)
	}
	if same, err := SameProject(link, b.Dir); err != nil || !same {
		t.Fatalf("same = %v, %v", same, err)
	}
}

func TestManifestIDDoesNotFollowALink(t *testing.T) {
	outside, dir := outsideProject(t, nil)
	if ManifestID(dir) == "" {
		t.Fatal("no id")
	}
	at := filepath.Join(dir, ManifestFile)
	if err := os.Rename(at, filepath.Join(outside, ManifestFile)); err != nil {
		t.Fatal(err)
	}
	symlink(t, filepath.Join(outside, ManifestFile), at)
	if id := ManifestID(dir); id != "" {
		t.Fatalf("id = %q", id)
	}
}
