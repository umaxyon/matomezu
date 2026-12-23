package main

import (
	"strconv"

	"golang.org/x/sys/unix"
)

// processExecutable は、プロセス id pid の実行ファイルの場所（読めなければ空）
func processExecutable(pid string) string {
	id, err := strconv.Atoi(pid)
	if err != nil {
		return ""
	}
	// 頭の 4 バイトが引数の数、続きが実行ファイルの場所（NUL で終わる）
	b, err := unix.SysctlRaw("kern.procargs2", id)
	if err != nil || len(b) <= 4 {
		return ""
	}
	return unix.ByteSliceToString(b[4:])
}
