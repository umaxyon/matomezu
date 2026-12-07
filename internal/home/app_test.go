package home

import (
	"os"
	"path/filepath"
	"testing"
)

// 新しく入れる・上げる: 実行ファイルとプラグインが同じ場所で新しくなり、無くなったファイルは消え、印が版を言う。外すと置き場が無くなる
func TestPlaceApp(t *testing.T) {
	t.Parallel()
	root := t.TempDir()
	dir := filepath.Join(root, "app")
	exe := filepath.Join(dir, "matomezu.exe")
	pack := func(version, extra string) string {
		from := filepath.Join(root, "package-"+version)
		for _, f := range []string{"bin/matomezu.exe", "plugin/a.json", "codex-plugin/a.json", extra} {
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
	for _, v := range []struct{ version, extra string }{{"1.0.0", "plugin/gone/b.json"}, {"1.1.0", "plugin/new/c.json"}} {
		if err := PlaceApp(pack(v.version, v.extra), dir, "matomezu.exe", v.version); err != nil {
			t.Fatal(err)
		}
		for _, f := range []string{"matomezu.exe", "plugin/a.json", "codex-plugin/a.json", v.extra} {
			if b, err := os.ReadFile(filepath.Join(dir, f)); err != nil || string(b) != v.version {
				t.Fatalf("%s = %q, %v; want %s", f, b, err, v.version)
			}
		}
		if at, in := AppOf(exe); at != dir || in == nil || in.Version != v.version || in.Exe != exe {
			t.Fatalf("AppOf = %q, %+v", at, in)
		}
	}
	if _, err := os.Stat(filepath.Join(dir, "plugin", "gone")); !os.IsNotExist(err) {
		t.Fatalf("a folder the new version does not have stays: %v", err)
	}
	if olds, _ := filepath.Glob(filepath.Join(dir, "*"+oldExeMark+"*")); len(olds) != 0 {
		t.Fatalf("old executables stay: %q", olds)
	}
	if err := PlaceApp(filepath.Join(root, "none"), dir, "matomezu.exe", "2.0.0"); err == nil {
		t.Fatal("placed a package that is not there")
	}
	if _, in := AppOf(exe); in == nil || in.Version != "1.1.0" {
		t.Fatalf("a failed update changed the mark: %+v", in)
	}
	if err := RemoveApp(dir, root); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatalf("the folder stays: %v", err)
	}
}
