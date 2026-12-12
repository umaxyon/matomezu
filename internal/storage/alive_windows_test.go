package storage

import "os"

// processAlive は、pid のプロセスがいるか（Windows では FindProcess が、いないプロセスで誤りを返す）
func processAlive(pid int) bool {
	p, err := os.FindProcess(pid)
	if err != nil {
		return false
	}
	p.Release()
	return true
}
