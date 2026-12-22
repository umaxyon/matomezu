package main

import (
	"os"
	"path/filepath"
)

// openFiles は、プロセス id pid のプロセスが今開いているファイルのパス（読めなければ空）
func openFiles(pid string) []string {
	dir := filepath.Join("/proc", pid, "fd")
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	var files []string
	for _, e := range entries {
		if to, err := os.Readlink(filepath.Join(dir, e.Name())); err == nil {
			files = append(files, to)
		}
	}
	return files
}
