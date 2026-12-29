//go:build windows

package process

import (
	"strconv"
	"syscall"
)

const processQueryLimitedInformation = 0x1000

// Alive は、プロセス id pid のプロセスがまだ居るか（数でなければ居るとみなす）
func Alive(pid string) bool {
	n, err := strconv.Atoi(pid)
	if err != nil || n <= 0 {
		return true
	}
	h, err := syscall.OpenProcess(processQueryLimitedInformation, false, uint32(n))
	if err != nil {
		return err == syscall.ERROR_ACCESS_DENIED // 権限が無くて開けないなら、居る
	}
	defer syscall.CloseHandle(h)
	var code uint32
	if syscall.GetExitCodeProcess(h, &code) != nil {
		return true
	}
	return code == 259 // STILL_ACTIVE
}
