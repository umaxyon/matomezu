package plugin

import (
	"os"
	"path/filepath"
	"slices"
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
