package main

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/plugin"
)

// --plugin の物は保管庫フォルダに写す。中身が写した物と同じなら何もせず、違えば（版だけが違っても）入れ直す。変換できない物は写さず、前の物を残す
func TestInstallFlagged(t *testing.T) {
	t.Parallel()
	eng, err := engine.New()
	if err != nil {
		t.Fatal(err)
	}
	src := filepath.Join(t.TempDir(), "ex2")
	if err := plugin.CopyProject("../../test/added-plugins/ex2", src); err != nil {
		t.Fatal(err)
	}
	root := filepath.Join(t.TempDir(), "plugins")
	if id, changed, err := installFlagged(root, src, eng.Modules()); err != nil || id != "ex2" || !changed {
		t.Fatalf("first = %q %v %v", id, changed, err)
	}
	// 立つときは写した物を変換して読む。変換が写した物に何か書いても、次の立ち上がりで「違う」としない
	if _, err := plugin.Build(filepath.Join(root, "ex2"), eng.Modules()); err != nil {
		t.Fatal(err)
	}
	if _, err := plugin.Build(src, eng.Modules()); err != nil {
		t.Fatal(err)
	}
	if id, changed, err := installFlagged(root, src, eng.Modules()); err != nil || id != "ex2" || changed {
		t.Fatalf("same again = %q %v %v", id, changed, err)
	}
	manifest := filepath.Join(src, "matomezu.json")
	body, err := os.ReadFile(manifest)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(manifest, append(body, '\n'), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, changed, err := installFlagged(root, src, eng.Modules()); err != nil || !changed {
		t.Fatalf("changed = %v %v", changed, err)
	}
	if err := os.WriteFile(manifest, []byte("{"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, _, err := installFlagged(root, src, eng.Modules()); err == nil {
		t.Fatal("a broken project was installed")
	}
	// 写した物は前の物（改行を足した物）のまま
	if kept, err := os.ReadFile(filepath.Join(root, "ex2", "matomezu.json")); err != nil || string(kept) != string(body)+"\n" {
		t.Fatalf("the copy was changed: %s %v", kept, err)
	}
}
