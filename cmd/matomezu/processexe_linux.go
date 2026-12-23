package main

import (
	"os"
	"path/filepath"
	"strings"
)

// processExecutable は、プロセス id pid の実行ファイルの場所（読めなければ空）
func processExecutable(pid string) string {
	path, err := os.Readlink(filepath.Join("/proc", pid, "exe"))
	if err != nil || strings.HasSuffix(path, " (deleted)") {
		return "" // 動いている間に入れ替わった実行ファイルは、もう開けない
	}
	return path
}

// processArgs は、プロセス id pid の引数（先頭は起動に使った名前。読めなければ空）
func processArgs(pid string) []string {
	b, err := os.ReadFile(filepath.Join("/proc", pid, "cmdline"))
	if err != nil || len(b) == 0 {
		return nil
	}
	return strings.Split(strings.TrimSuffix(string(b), "\x00"), "\x00")
}
