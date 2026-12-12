//go:build !windows

package storage

import "syscall"

// processAlive は、pid のプロセスがいるか
func processAlive(pid int) bool { return syscall.Kill(pid, 0) == nil }
