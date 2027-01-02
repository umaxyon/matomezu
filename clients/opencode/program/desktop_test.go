package program

import (
	"os"
	"path/filepath"
	"testing"
)

func TestFindDesktop(t *testing.T) {
	local := t.TempDir()
	roots := DesktopRoots("windows", "", local)
	if got := FindDesktop("windows", roots); got != "" {
		t.Errorf("without the app = %q", got)
	}
	want := filepath.Join(local, "Programs", "ai.opencode.desktop", "opencode-cli.exe")
	if err := os.MkdirAll(filepath.Dir(want), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(want, nil, 0o755); err != nil {
		t.Fatal(err)
	}
	if got := FindDesktop("windows", roots); got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}
