//go:build unix

package mcp

import "syscall"

// 確認後に名前付きパイプに替わっても、書き手が来るまで待たない
const imageOpenFlags = syscall.O_NONBLOCK

func imageFilePath(path string) (string, error) { return path, nil }
