package main

import (
	"strconv"
	"unsafe"

	"golang.org/x/sys/windows"
)

// processExecutable は、プロセス id pid の実行ファイルの場所（読めなければ空）
func processExecutable(pid string) string {
	h, err := openToQuery(pid)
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

// processArgs は、プロセス id pid の引数（先頭は起動に使った名前。読めなければ空）
func processArgs(pid string) []string {
	h, err := openToQuery(pid)
	if err != nil {
		return nil
	}
	defer func() { _ = windows.CloseHandle(h) }()
	// 答えは NTUnicodeString と、それが指す文字。先に要る大きさを訊く
	var size uint32
	_ = windows.NtQueryInformationProcess(h, windows.ProcessCommandLineInformation, nil, 0, &size)
	if size < uint32(unsafe.Sizeof(windows.NTUnicodeString{})) {
		return nil
	}
	buf := make([]uintptr, (uintptr(size)+unsafe.Sizeof(uintptr(0))-1)/unsafe.Sizeof(uintptr(0))) // NTUnicodeString の並びに合わせる
	if windows.NtQueryInformationProcess(h, windows.ProcessCommandLineInformation, unsafe.Pointer(&buf[0]), size, &size) != nil {
		return nil
	}
	args, err := windows.DecomposeCommandLine((*windows.NTUnicodeString)(unsafe.Pointer(&buf[0])).String())
	if err != nil {
		return nil
	}
	return args
}

func openToQuery(pid string) (windows.Handle, error) {
	id, err := strconv.ParseUint(pid, 10, 32)
	if err != nil {
		return 0, err
	}
	return windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(id))
}
