//go:build windows

package privatefile

import (
	"os/exec"
	"testing"

	"golang.org/x/sys/windows"
)

// openDir は、中に作る物を、ほかの利用者（Everyone）も読める一時のフォルダ
func openDir(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	openToOthers(t, dir)
	return dir
}

func openToOthers(t *testing.T, dir string) {
	t.Helper()
	if out, err := exec.Command("icacls", dir, "/grant", "*S-1-1-0:(OI)(CI)(R)").CombinedOutput(); err != nil {
		t.Fatalf("icacls: %v %s", err, out)
	}
}

func othersCan(t *testing.T, path string) bool {
	t.Helper()
	me, err := mySID()
	if err != nil {
		t.Fatal(err)
	}
	sd, err := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		t.Fatal(err)
	}
	return !allowsOnly(sd, me)
}
