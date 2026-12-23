package main

import "golang.org/x/sys/unix"

// osProcTable は、sysctl（kern.proc.pid）から、親・名前・起動した時（マイクロ秒）を読む
func osProcTable(pid int) (procInfo, bool) {
	k, err := unix.SysctlKinfoProc("kern.proc.pid", pid)
	if err != nil || k.Proc.P_pid != int32(pid) {
		return procInfo{}, false
	}
	t := k.Proc.P_starttime
	name := unix.ByteSliceToString(k.Proc.P_comm[:])
	return procInfo{parent: int(k.Eproc.Ppid), name: name, started: t.Sec*1_000_000 + int64(t.Usec)}, true
}

// goneParentIsRoot は、親がもう居ないとき、根に着いたのと同じとみなすか（親が先に終わると根の子になるので、居ない親には着かない）
const goneParentIsRoot = false

// procTableNow は、プロセスを引く口（引くたびに読む）
func procTableNow() procTable { return osProcTable }

// topProcess は、matomezu run より下に来ない、OS のプロセスか（根までたどれるので、名前では決めない）
func topProcess(string) bool { return false }
