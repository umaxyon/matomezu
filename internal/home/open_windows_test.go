//go:build windows

package home

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// 新しい保管庫フォルダは、ホームの下なら親の許可を継ぎ、外なら継がない。在るフォルダは、外でも継いだまま
func TestOpenInheritsOnlyInUserHome(t *testing.T) {
	root := t.TempDir()
	home := filepath.Join(root, "me")
	t.Setenv("USERPROFILE", home)
	old := filepath.Join(root, "old")
	if err := os.Mkdir(old, 0o700); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		dir  string
		want bool
	}{
		{filepath.Join(home, ".matomezu"), true},
		{filepath.Join(home, "chosen"), true},
		{filepath.Join(root, "new"), false},
		{old, true},
	} {
		if _, err := Open(c.dir); err != nil {
			t.Fatal(err)
		}
		out, err := exec.Command("icacls", c.dir).CombinedOutput()
		if err != nil {
			t.Fatalf("icacls: %v %s", err, out)
		}
		if got := strings.Contains(string(out), "(I)"); got != c.want {
			t.Errorf("%s inherits = %v; want %v", filepath.Base(c.dir), got, c.want)
		}
	}
}
