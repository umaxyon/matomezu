package main

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/plugin"
)

// --plugin の物は保管庫フォルダに写す。中身が写した物と同じなら何もせず（立つときの変換が写した物に何か書いても）、違えば入れ直す。
// インストールと同じく確かめ、断った物（ビルトインプラグインを依存先に書いた物）は写さずに前の写しを残す。同じ id を名乗る 2 つ目は写さない
func TestInstallFlagged(t *testing.T) {
	t.Parallel()
	eng, err := engine.New()
	if err != nil {
		t.Fatal(err)
	}
	copyOf := func() string {
		t.Helper()
		dir := filepath.Join(t.TempDir(), "ex2")
		if err := plugin.CopyProject("../../test/added-plugins/ex2", dir); err != nil {
			t.Fatal(err)
		}
		return dir
	}
	src, twin := copyOf(), copyOf()
	root := filepath.Join(t.TempDir(), "plugins")
	install := func(dirs ...string) ([]string, []notBuilt) {
		again, dropped, settle := installFlagged(root, dirs, eng.Modules(), eng.Builtin)
		settle()
		return again, dropped
	}
	if again, dropped := install(src, twin); !slices.Equal(again, []string{"ex2"}) || len(dropped) != 0 {
		t.Fatalf("first = %v %v", again, dropped)
	}
	// 立つときは写した物を変換して読む
	if _, err := plugin.Build(filepath.Join(root, "ex2"), eng.Modules()); err != nil {
		t.Fatal(err)
	}
	if again, dropped := install(src); len(again) != 0 || len(dropped) != 0 {
		t.Fatalf("same again = %v %v", again, dropped)
	}
	manifest := filepath.Join(src, "matomezu.json")
	body, err := os.ReadFile(manifest)
	if err != nil {
		t.Fatal(err)
	}
	changed := strings.Replace(string(body), `"1.0.0"`, `"1.0.1"`, 1)
	if err := os.WriteFile(manifest, []byte(changed), 0o644); err != nil {
		t.Fatal(err)
	}
	if again, dropped := install(src); !slices.Equal(again, []string{"ex2"}) || len(dropped) != 0 {
		t.Fatalf("another version = %v %v", again, dropped)
	}
	builtin := strings.Replace(changed, `"pluginApi"`, `"dependencies": {"@matomezu/base": "*"}, "pluginApi"`, 1)
	if err := os.WriteFile(manifest, []byte(builtin), 0o644); err != nil {
		t.Fatal(err)
	}
	if again, dropped := install(src); len(again) != 0 || len(dropped) != 1 || dropped[0].dir != src {
		t.Fatalf("a built-in dependency = %v %v", again, dropped)
	}
	if kept, err := os.ReadFile(filepath.Join(root, "ex2", "matomezu.json")); err != nil || string(kept) != changed {
		t.Fatalf("the copy was changed: %s %v", kept, err)
	}
}

// 写し直した物を無効に戻す前に落ちたら、次に立つときに前の写しに戻す（新しいコードを、有効のまま同じ中身と見て動かさない）
func TestInstallFlaggedIsUndoneWhenTheStartDoesNotFinish(t *testing.T) {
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
	_, _, settle := installFlagged(root, []string{src}, eng.Modules(), eng.Builtin)
	settle()
	manifest := filepath.Join(src, "matomezu.json")
	body, err := os.ReadFile(manifest)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(manifest, []byte(strings.Replace(string(body), `"1.0.0"`, `"1.0.1"`, 1)), 0o644); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if again, _, _ := installFlagged(root, []string{src}, eng.Modules(), eng.Builtin); !slices.Equal(again, []string{"ex2"}) {
			t.Fatalf("reinstalled = %v", again)
		}
		if err := plugin.RestoreUnfinished(root); err != nil {
			t.Fatal(err)
		}
		if kept, err := os.ReadFile(filepath.Join(root, "ex2", "matomezu.json")); err != nil || string(kept) != string(body) {
			t.Fatalf("not put back: %s %v", kept, err)
		}
	}
}
