//go:build !windows

package home

import (
	"os"
	"path/filepath"
	"testing"
)

// 在る保管庫フォルダは、既定の場所の本物のフォルダだけを本人だけに直す。選ばれたフォルダと、リンクの先は変えない
func TestOpenRestrictsOnlyDefaultDir(t *testing.T) {
	for _, c := range []struct {
		name         string
		chosen, link bool
		want         os.FileMode
	}{
		{"default", false, false, 0o700},
		{"chosen", true, false, 0o755},
		{"default is a link", false, true, 0o755},
	} {
		t.Run(c.name, func(t *testing.T) {
			h := t.TempDir()
			t.Setenv("HOME", h)
			dir := filepath.Join(h, ".matomezu")
			real := dir
			if c.chosen || c.link {
				real = filepath.Join(h, "other")
			}
			openDir(t, real)
			if c.link {
				if err := os.Symlink(real, dir); err != nil {
					t.Fatal(err)
				}
			}
			if c.chosen {
				dir = real
			}
			if _, err := Open(dir); err != nil {
				t.Fatal(err)
			}
			wantPerm(t, real, c.want)
		})
	}
}

// 選ばれた開いたフォルダの中でも、手で書いた database.json は読むときに本人だけの物になる
func TestReadDatabaseSettingsRestrictsFile(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "vault")
	openDir(t, dir)
	h, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	path := h.DatabaseSettingsPath()
	if err := os.WriteFile(path, []byte(`{"url":"sqlite:///x"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(path, 0o644); err != nil {
		t.Fatal(err)
	}
	if s, err := h.ReadDatabaseSettings(); err != nil || s.URL != "sqlite:///x" {
		t.Fatalf("settings = %v, %v", s, err)
	}
	wantPerm(t, path, 0o600)
}

// database.json がリンクなら、その先は利用者が置いた別の物なので変えない
func TestReadDatabaseSettingsKeepsLinkTarget(t *testing.T) {
	dir := t.TempDir()
	h, err := Open(filepath.Join(dir, "vault"))
	if err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(dir, "shared.json")
	if err := os.WriteFile(target, []byte(`{}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(target, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(target, h.DatabaseSettingsPath()); err != nil {
		t.Fatal(err)
	}
	if _, err := h.ReadDatabaseSettings(); err != nil {
		t.Fatal(err)
	}
	wantPerm(t, target, 0o644)
}

func openDir(t *testing.T, dir string) {
	t.Helper()
	if err := os.Mkdir(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(dir, 0o755); err != nil {
		t.Fatal(err)
	}
}

func wantPerm(t *testing.T, path string, want os.FileMode) {
	t.Helper()
	st, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if st.Mode().Perm() != want {
		t.Errorf("%s = %v; want %v", filepath.Base(path), st.Mode().Perm(), want)
	}
}
