package main

import (
	"errors"
	"unsafe"

	"golang.org/x/sys/windows"
)

// goneParentIsRoot は、親がもう居ないとき、根に着いたのと同じとみなすか。Windows では、親が先に終わっても子の親の id は変わらない（Linux と macOS では、根の子になる）
const goneParentIsRoot = true

// osProcTable は、プロセスの一覧から、親・名前・起動した時（1601 年からの 100 ナノ秒）を読む
func osProcTable(pid int) (procInfo, bool) { return procTableNow()(pid) }

// procTableNow は、呼んだ時のプロセスの一覧を引く口（読めなければ、どのプロセスも引けない）。
// プロセスを 1 つずつ開かずに読む（ほかの利用者や OS のプロセスは、普通の権限では開けない）
func procTableNow() procTable {
	all, err := processes()
	if err != nil {
		return func(int) (procInfo, bool) { return procInfo{}, false }
	}
	return func(pid int) (procInfo, bool) {
		p, ok := all[pid]
		return p, ok
	}
}

// processes は、いま居る全部のプロセス
func processes() (map[int]procInfo, error) {
	size := uint32(1 << 20)
	for {
		buf := make([]uint64, (size+7)/8) // 構造体の並びに合わせて、8 バイトごとに取る
		var need uint32
		err := windows.NtQuerySystemInformation(windows.SystemProcessInformation, unsafe.Pointer(&buf[0]), size, &need)
		if errors.Is(err, windows.STATUS_INFO_LENGTH_MISMATCH) && size < 1<<28 {
			size = max(size*2, need)
			continue
		}
		if err != nil {
			return nil, err
		}
		all := map[int]procInfo{}
		for at := uintptr(0); ; {
			p := (*windows.SYSTEM_PROCESS_INFORMATION)(unsafe.Add(unsafe.Pointer(&buf[0]), at))
			all[int(p.UniqueProcessID)] = procInfo{parent: int(p.InheritedFromUniqueProcessID), name: p.ImageName.String(), started: p.CreateTime}
			if p.NextEntryOffset == 0 {
				return all, nil
			}
			at += uintptr(p.NextEntryOffset)
		}
	}
}

// topProcess は、matomezu run より下に来ない、OS のプロセスか
func topProcess(name string) bool {
	switch procName(name) {
	case "explorer", "services", "wininit", "winlogon":
		return true
	}
	return false
}
