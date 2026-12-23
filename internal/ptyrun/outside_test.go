//go:build !windows

package ptyrun

import (
	"os"
	"path/filepath"
	"testing"
)

// 外だと言い切るのは、置き場を確かめられて、親の名前のソケットが無いときだけ
func TestOutside(t *testing.T) {
	root := t.TempDir()
	own, open := filepath.Join(root, "own"), filepath.Join(root, "open")
	if err := os.Mkdir(own, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(open, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(open, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(SocketPath(own, 30), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		name      string
		dir       string
		ancestors []int
		want      bool
	}{
		{"no run among the ancestors", own, []int{40, 20}, true},
		{"a run's socket that does not answer", own, []int{40, 30}, false},
		{"no folder yet", filepath.Join(root, "none"), []int{40}, true},
		{"a folder others can use", open, []int{40}, false},
		{"unknown folder", "", []int{40}, false},
	} {
		if got := Outside(c.dir, c.ancestors); got != c.want {
			t.Errorf("%s: Outside = %v, want %v", c.name, got, c.want)
		}
	}
}
