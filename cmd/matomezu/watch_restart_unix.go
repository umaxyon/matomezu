//go:build !windows

package main

// restartWatch は、watch を新しい本体 target で、このプロセスのまま起動し直す（できなければ戻る）
func restartWatch(target string) {
	reexec(target)
}
