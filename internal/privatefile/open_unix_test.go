//go:build !windows

package privatefile

import (
	"os"
	"testing"
)

// openDir は、ほかの利用者も入れる一時のフォルダ
func openDir(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	openToOthers(t, dir)
	return dir
}

func openToOthers(t *testing.T, dir string) {
	t.Helper()
	if err := os.Chmod(dir, 0o755); err != nil {
		t.Fatal(err)
	}
}

func othersCan(t *testing.T, path string) bool {
	t.Helper()
	st, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	return st.Mode().Perm()&0o077 != 0
}
