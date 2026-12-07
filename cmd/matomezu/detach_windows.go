//go:build windows

package main

import "syscall"

const (
	createNewProcessGroup = 0x00000200
	detachedProcess       = 0x00000008
)

// detached は、立てた常駐を CLI のコンソールから切り離す（CLI が終わっても止まらない）
func detached() *syscall.SysProcAttr {
	return &syscall.SysProcAttr{CreationFlags: createNewProcessGroup | detachedProcess, HideWindow: true}
}

// createNoWindow は、窓の無いコンソールを持たせる
const createNoWindow = 0x08000000

// detachedHidden は、常駐が起動するプログラムを常駐から切り離す（常駐が止まっても止まらない）。
// detached と違い窓の無いコンソールを持たせる: コンソールの無いプロセスが npm などを起動すると、その都度コンソールの窓が出るため
func detachedHidden() *syscall.SysProcAttr {
	return &syscall.SysProcAttr{CreationFlags: createNewProcessGroup | createNoWindow, HideWindow: true}
}
