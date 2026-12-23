package main

import (
	"bytes"
	"encoding/binary"
	"strconv"

	"golang.org/x/sys/unix"
)

// processExecutable は、プロセス id pid の実行ファイルの場所（読めなければ空）
func processExecutable(pid string) string {
	_, rest := procArgs2(pid)
	return unix.ByteSliceToString(rest)
}

// processArgs は、プロセス id pid の引数（先頭は起動に使った名前。読めなければ空）
func processArgs(pid string) []string {
	count, rest := procArgs2(pid)
	end := bytes.IndexByte(rest, 0)
	if end < 0 {
		return nil
	}
	// 実行ファイルの場所のあとは、NUL で埋めてから引数が並ぶ（そのあとは環境変数）
	var args []string
	for rest = bytes.TrimLeft(rest[end:], "\x00"); len(args) < count; {
		arg, after, ok := bytes.Cut(rest, []byte{0})
		if !ok {
			return nil
		}
		args, rest = append(args, string(arg)), after
	}
	return args
}

// procArgs2 は、プロセス id pid の引数の数と、その続き（実行ファイルの場所、引数、環境変数が NUL 区切りで並ぶ。読めなければ空）
func procArgs2(pid string) (int, []byte) {
	id, err := strconv.Atoi(pid)
	if err != nil {
		return 0, nil
	}
	b, err := unix.SysctlRaw("kern.procargs2", id)
	if err != nil || len(b) <= 4 {
		return 0, nil
	}
	return int(binary.NativeEndian.Uint32(b)), b[4:]
}
