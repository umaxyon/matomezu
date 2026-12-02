//go:build !windows

package process

import (
	"strconv"
	"syscall"
)

// Alive は、プロセス id pid のプロセスがまだ居るか（数でなければ居るとみなす）
func Alive(pid string) bool {
	n, err := strconv.Atoi(pid)
	if err != nil || n <= 0 {
		return true
	}
	err = syscall.Kill(n, 0)
	return err == nil || err == syscall.EPERM
}
