package program

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

// Windows の置き場には、codex の無いフォルダと、前の版のフォルダが残る
func TestFindDesktopTakesTheNewestCodex(t *testing.T) {
	root := filepath.Join(t.TempDir(), "OpenAI", "Codex", "bin")
	put := func(path string, age time.Duration) string {
		p := filepath.Join(root, path)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, nil, 0o755); err != nil {
			t.Fatal(err)
		}
		at := time.Now().Add(-age)
		if err := os.Chtimes(p, at, at); err != nil {
			t.Fatal(err)
		}
		return p
	}
	put("0aaa/rg.exe", 0)
	if got := FindDesktop("windows", []string{root}); got != "" {
		t.Errorf("without codex = %q", got)
	}
	want := put("1bbb/codex.exe", time.Hour)
	put("2ccc/codex.exe", 2*time.Hour)
	if got := FindDesktop("windows", []string{root}); got != want {
		t.Errorf("got %q, want %q", got, want)
	}
	if got := FindDesktop("linux", DesktopRoots("linux", "/home/a", "")); got != "" {
		t.Errorf("linux = %q", got)
	}
}
