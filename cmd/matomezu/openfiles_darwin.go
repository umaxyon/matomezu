package main

import (
	"context"
	"os/exec"
	"strings"
	"time"
)

// openFiles は、プロセス id pid のプロセスが今開いているファイルのパス（lsof で読む。読めなければ空）
func openFiles(pid string) []string {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	// 読めないファイルがあると、読めた分を書いたうえで 1 で終わる
	out, _ := exec.CommandContext(ctx, "/usr/sbin/lsof", "-nP", "-a", "-p", pid, "-Fn").Output()
	var files []string
	for line := range strings.Lines(string(out)) {
		if name, ok := strings.CutPrefix(strings.TrimRight(line, "\n"), "n"); ok {
			files = append(files, name)
		}
	}
	return files
}
