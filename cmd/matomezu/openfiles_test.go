//go:build !windows

package main

import (
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"testing"
)

func TestOpenFiles(t *testing.T) {
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "open.jsonl")
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	me := strconv.Itoa(os.Getpid())
	if got := openFiles(me); !slices.Contains(got, path) {
		t.Fatalf("open: %v", got)
	}
	f.Close()
	if got := openFiles(me); slices.Contains(got, path) {
		t.Fatalf("closed: %v", got)
	}
}
