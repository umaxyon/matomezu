package main

import (
	"os"
	"slices"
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

// 自分のプロセスの引数が、渡されたとおりに読め、無いプロセスは空
func TestProcessArgs(t *testing.T) {
	if got := processArgs(strconv.Itoa(os.Getpid())); !slices.Equal(got, os.Args) {
		t.Fatalf("%q, want %q", got, os.Args)
	}
	if got := processArgs("0"); len(got) != 0 {
		t.Fatalf("no such process: %q", got)
	}
}
