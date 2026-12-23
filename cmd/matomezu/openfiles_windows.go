package main

import (
	"slices"
	"strconv"
	"strings"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// openFilesWait は、開いているファイルを読み終えるのを待つ上限（ほかのプロセスのハンドルを調べる呼び出しは、パイプによっては戻らない）
const openFilesWait = 2 * time.Second

// openFiles は、プロセス id pid のプロセスが今開いているファイルのパス（ハンドルの写しから読む。読めなければ空）
func openFiles(pid string) []string {
	id, err := strconv.ParseUint(pid, 10, 32)
	if err != nil {
		return nil
	}
	process, err := windows.OpenProcess(windows.PROCESS_DUP_HANDLE|windows.PROCESS_QUERY_INFORMATION, false, uint32(id))
	if err != nil {
		return nil
	}
	found := make(chan string)
	stop := make(chan struct{})
	go func() {
		defer close(found)
		defer func() { _ = windows.CloseHandle(process) }()
		for _, h := range processHandles(process) {
			if path := handlePath(process, h); path != "" {
				select {
				case found <- path:
				case <-stop:
					return
				}
			}
		}
	}()
	defer close(stop)
	var paths []string
	end := time.After(openFilesWait)
	for {
		select {
		case path, ok := <-found:
			if !ok {
				return paths
			}
			if !slices.Contains(paths, path) {
				paths = append(paths, path)
			}
		case <-end:
			return nil // 途中までの物で、開いている会話を決めない
		}
	}
}

// processHandle は、NtQueryInformationProcess（ProcessHandleInformation）が返すハンドル 1 つ
type processHandle struct {
	handle       windows.Handle
	handleCount  uintptr
	pointerCount uintptr
	access       uint32
	objectType   uint32
	attributes   uint32
	reserved     uint32
}

// processHandles は、プロセス process の持つハンドル
func processHandles(process windows.Handle) []windows.Handle {
	const head = 2 * unsafe.Sizeof(uintptr(0)) // 数と予約
	buf := make([]uintptr, 1<<13)
	for {
		size := uint32(len(buf)) * uint32(unsafe.Sizeof(buf[0]))
		var need uint32
		err := windows.NtQueryInformationProcess(process, windows.ProcessHandleInformation, unsafe.Pointer(&buf[0]), size, &need)
		if err == windows.STATUS_INFO_LENGTH_MISMATCH && len(buf) < 1<<22 {
			buf = make([]uintptr, 2*len(buf))
			continue
		}
		if err != nil {
			return nil
		}
		n := min(uint64(buf[0]), (uint64(size)-uint64(head))/uint64(unsafe.Sizeof(processHandle{})))
		var out []windows.Handle
		for _, h := range unsafe.Slice((*processHandle)(unsafe.Pointer(&buf[2])), n) {
			out = append(out, h.handle)
		}
		return out
	}
}

// handlePath は、プロセス process のハンドル h がディスクのファイルなら、そのパス（でなければ空）
func handlePath(process, h windows.Handle) string {
	var mine windows.Handle
	if windows.DuplicateHandle(process, h, windows.CurrentProcess(), &mine, 0, false, windows.DUPLICATE_SAME_ACCESS) != nil {
		return ""
	}
	defer func() { _ = windows.CloseHandle(mine) }()
	if kind, err := windows.GetFileType(mine); err != nil || kind != windows.FILE_TYPE_DISK {
		return ""
	}
	buf := make([]uint16, windows.MAX_LONG_PATH)
	n, err := windows.GetFinalPathNameByHandle(mine, &buf[0], uint32(len(buf)), 0)
	if err != nil || int(n) >= len(buf) {
		return ""
	}
	path := windows.UTF16ToString(buf[:n])
	if rest, ok := strings.CutPrefix(path, `\\?\UNC\`); ok {
		return `\\` + rest
	}
	return strings.TrimPrefix(path, `\\?\`)
}
