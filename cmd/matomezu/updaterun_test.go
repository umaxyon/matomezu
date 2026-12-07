package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/home"
)

func TestUpdateRunNeedsAKnownInstaller(t *testing.T) {
	h := &home.Home{Dir: t.TempDir()}
	t.Setenv(packageDirEnv, "")
	if canRunUpdate() {
		t.Fatal("an unknown way of installing can update")
	}
	t.Setenv(packageDirEnv, "/usr/lib/node_modules/matomezu")
	if !canRunUpdate() {
		t.Fatal("npm cannot update")
	}
	if log, err := updateLog(h); log != "" || err != nil {
		t.Fatalf("log before the first update = %q, %v", log, err)
	}
}

// 出力と、起動できなかった訳が、ファイルに残る（前の中身は消える）
func TestRunLoggedKeepsTheOutput(t *testing.T) {
	path := filepath.Join(t.TempDir(), "update.log")
	if err := os.WriteFile(path, []byte("before"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := runLogged(path, "go", "version"); err != nil {
		t.Fatal(err)
	}
	if log, err := logTail(path, 1000); err != nil || !strings.HasPrefix(log, "go version") {
		t.Fatalf("log = %q, %v", log, err)
	}
	if log, _ := logTail(path, 3); len(log) != 3 {
		t.Fatalf("tail = %q", log)
	}
	if err := runLogged(path, filepath.Join(t.TempDir(), "none")); err == nil {
		t.Fatal("a program that is not there ran")
	}
	if log, _ := logTail(path, 1000); log == "" || strings.Contains(log, "go version") {
		t.Fatalf("log of a failed start = %q", log)
	}
}
