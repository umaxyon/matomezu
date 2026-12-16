package home

import (
	"os"
	"path/filepath"
	"testing"
)

var plugins = []string{"plugin", "codex-plugin"}

// 新しく入れる・上げる: 実行ファイルとプラグインが同じ場所で新しくなり、無くなったファイルは消え（フォルダが同じ名前のファイルに変わっても）、印が版を言う。外すと置き場が無くなる
func TestPlaceApp(t *testing.T) {
	t.Parallel()
	root := t.TempDir()
	dir := filepath.Join(root, "app")
	exe := filepath.Join(dir, "matomezu.exe")
	pack := func(version, extra string) string {
		from := filepath.Join(root, "package-"+version)
		for _, f := range []string{"bin/matomezu.exe", "plugin/a.json", "codex-plugin/a.json", "LICENSE", "NOTICE", "THIRD-PARTY.txt", extra} {
			path := filepath.Join(from, f)
			if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(path, []byte(version), 0o644); err != nil {
				t.Fatal(err)
			}
		}
		return from
	}
	for _, v := range []struct{ version, extra string }{{"1.0.0", "plugin/gone/b.json"}, {"1.1.0", "plugin/gone"}} {
		if err := PlaceApp(pack(v.version, v.extra), dir, "matomezu.exe", v.version, plugins); err != nil {
			t.Fatal(err)
		}
		for _, f := range []string{"matomezu.exe", "plugin/a.json", "codex-plugin/a.json", "LICENSE", "NOTICE", "THIRD-PARTY.txt", v.extra} {
			if b, err := os.ReadFile(filepath.Join(dir, f)); err != nil || string(b) != v.version {
				t.Fatalf("%s = %q, %v; want %s", f, b, err, v.version)
			}
		}
		if in, err := ReadInstalled(dir); err != nil || in == nil || in.Version != v.version || in.Exe != exe {
			t.Fatalf("mark = %+v, %v", in, err)
		}
	}
	if olds, _ := filepath.Glob(filepath.Join(dir, "*"+oldExeMark+"*")); len(olds) != 0 {
		t.Fatalf("old executables stay: %q", olds)
	}
	if err := PlaceApp(filepath.Join(root, "none"), dir, "matomezu.exe", "2.0.0", plugins); err == nil {
		t.Fatal("placed a package that is not there")
	}
	if in, _ := ReadInstalled(dir); in == nil || in.Version != "1.1.0" {
		t.Fatalf("a failed update changed the mark: %+v", in)
	}
	if err := RemoveApp(dir, root); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatalf("the folder stays: %v", err)
	}
}

// 入れ方は場所で見分ける: 印が無くても壊れていても置き場の物、よそに印があっても置き場ではない
func TestAppOf(t *testing.T) {
	h := t.TempDir()
	t.Setenv("HOME", h)
	t.Setenv("USERPROFILE", h)
	app, err := AppDir()
	if err != nil {
		t.Fatal(err)
	}
	if got := AppOf(filepath.Join(app, "matomezu.exe")); got != app {
		t.Fatalf("AppOf in the folder = %q", got)
	}
	other := t.TempDir()
	if err := os.WriteFile(filepath.Join(other, InstalledName), []byte("{}"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := AppOf(filepath.Join(other, "matomezu.exe")); got != "" {
		t.Fatalf("AppOf elsewhere = %q", got)
	}
}
