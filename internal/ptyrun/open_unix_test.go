//go:build !windows

package ptyrun

import (
	"os"
	"testing"
)

// openToOthers は、フォルダ dir を、ほかの利用者も読めるようにする
func openToOthers(t *testing.T, dir string) {
	t.Helper()
	if err := os.Chmod(dir, 0o755); err != nil {
		t.Fatal(err)
	}
}
