package main

import (
	"strconv"

	"golang.org/x/sys/windows"
)

// processExecutable は、プロセス id pid の実行ファイルの場所（読めなければ空）
func processExecutable(pid string) string {
	id, err := strconv.ParseUint(pid, 10, 32)
	if err != nil {
		return ""
	}
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(id))
	if err != nil {
		return ""
	}
	defer func() { _ = windows.CloseHandle(h) }()
	buf := make([]uint16, windows.MAX_LONG_PATH)
	size := uint32(len(buf))
	if windows.QueryFullProcessImageName(h, 0, &buf[0], &size) != nil {
		return ""
	}
	return windows.UTF16ToString(buf[:size])
}
