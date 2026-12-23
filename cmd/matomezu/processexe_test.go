package main

import (
	"os"
	"strconv"
	"testing"
)

// 自分のプロセスの実行ファイルが読め、無いプロセスは空
func TestProcessExecutable(t *testing.T) {
	want, err := os.Stat(startedExecutable().path)
	if err != nil {
		t.Fatal(err)
	}
	path := processExecutable(strconv.Itoa(os.Getpid()))
	if got, err := os.Stat(path); err != nil || !os.SameFile(got, want) {
		t.Fatalf("%q: %v", path, err)
	}
	if got := processExecutable("0"); got != "" {
		t.Fatalf("no such process: %q", got)
	}
}
