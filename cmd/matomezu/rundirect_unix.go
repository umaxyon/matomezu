//go:build !windows

package main

import (
	"fmt"
	"os"
	"syscall"
)

// startDirect は、このプロセスを、command の AI のプログラムに置き換える（端末・終わりの値・シグナルは、利用者が直に打ったときと同じになる）。
// 見つけた場所のシンボリックリンクは解かない（プロセスの名前が、打つコマンドの名前でなくなる）
func startDirect(command []string) error {
	path, err := lookOwnPath(command[0])
	if err != nil {
		return err
	}
	dropEntryEnv()
	return fmt.Errorf("could not start %s: %w", path, syscall.Exec(path, command, os.Environ()))
}
