//go:build windows

package storage

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// ほかの利用者（Everyone）も読める置き場でも、取ったバックアップと前から在るバックアップは本人だけの物になり、一覧に並び、開ける。ほかのファイルは変えない
func TestBackupsAreOnlyForTheirOwnerOnWindows(t *testing.T) {
	dir := t.TempDir()
	if out, err := exec.Command("icacls", dir, "/grant", "*S-1-1-0:(OI)(CI)(R)").CombinedOutput(); err != nil {
		t.Fatalf("icacls: %v %s", err, out)
	}
	everyone := func(path string) bool {
		out, err := exec.Command("powershell.exe", "-NoProfile", "-Command", "(Get-Acl -LiteralPath '"+path+"').Sddl").Output()
		if err != nil {
			t.Fatal(err)
		}
		return strings.Contains(string(out), ";;;WD)")
	}
	old, other := filepath.Join(dir, BackupName(BackupDaily, t0, 1)), filepath.Join(dir, "other.db")
	for _, p := range []string{old, other} {
		if err := os.WriteFile(p, []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
		if !everyone(p) {
			t.Fatalf("%s is not open from the start", p)
		}
	}
	s := withMark(t, filepath.Join(t.TempDir(), "data.db"), "a")
	defer s.Close()
	e, err := TakeBackup(s, dir, BackupManual, t0)
	if err != nil {
		t.Fatal(err)
	}
	if err := MakeBackupsPrivate(dir); err != nil {
		t.Fatal(err)
	}
	if everyone(e.Path(dir)) || everyone(old) || !everyone(other) {
		t.Errorf("open to everyone: new %v, old %v, other %v; want false, false, true", everyone(e.Path(dir)), everyone(old), everyone(other))
	}
	if got := names(t, dir); len(got) != 2 {
		t.Errorf("backups: %v", got)
	}
	if got := markOf(t, e.Path(dir)); !strings.Contains(got, `"a"`) {
		t.Errorf("the backup holds %q", got)
	}
}
