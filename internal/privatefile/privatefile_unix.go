//go:build !windows

package privatefile

import (
	"os"
	"syscall"
)

func create(path string) error { return createPlain(path) }

func restrict(path string) error {
	st, err := os.Stat(path)
	if err != nil || st.Mode().Perm()&0o077 == 0 {
		return err
	}
	return os.Chmod(path, st.Mode().Perm()&0o700)
}

func makeDir(dir string) error { return os.MkdirAll(dir, 0o700) }

// onlyMine は、path（様子 st）が自分の物で、ほかの利用者が触れないか
func onlyMine(_ string, st os.FileInfo) bool {
	sys, ok := st.Sys().(*syscall.Stat_t)
	return ok && int(sys.Uid) == os.Getuid() && st.Mode().Perm()&0o077 == 0
}
