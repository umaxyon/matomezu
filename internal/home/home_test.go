package home

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"testing"
	"time"
)

func TestDirFollowsEnv(t *testing.T) {
	dir := t.TempDir()
	t.Setenv(EnvHome, dir)
	got, err := Dir()
	if err != nil || got != dir {
		t.Fatalf("Dir() = %q, %v; want %q", got, err, dir)
	}
}

func TestDirIsDotMatomezuInHome(t *testing.T) {
	h := t.TempDir()
	t.Setenv(EnvHome, "")
	t.Setenv("HOME", h)
	t.Setenv("USERPROFILE", h)
	got, err := Dir()
	if want := filepath.Join(h, ".matomezu"); err != nil || got != want {
		t.Fatalf("Dir() = %q, %v; want %q", got, err, want)
	}
}

func TestOpenMakesPrivateDir(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "a", "matomezu")
	if _, err := Open(dir); err != nil {
		t.Fatal(err)
	}
	st, err := os.Stat(dir)
	if err != nil {
		t.Fatal(err)
	}
	if runtime.GOOS != "windows" && st.Mode().Perm() != 0o700 {
		t.Fatalf("perm = %v; want 0700", st.Mode().Perm())
	}
}

// 何人が同時に確かめても、立っていない常駐を立っているとは見ない
func TestRunningIsNotFooledByOthersWhoAsk(t *testing.T) {
	h := &Home{Dir: t.TempDir()}
	var asking sync.WaitGroup
	for range 6 {
		asking.Go(func() {
			for range 200 {
				if up, err := h.Running(); up || err != nil {
					t.Errorf("Running() = %v, %v with no server", up, err)
					return
				}
			}
		})
	}
	asking.Wait()
	l, err := h.Lock()
	if err != nil {
		t.Fatal(err)
	}
	defer l.Unlock()
	if up, err := h.Running(); !up || err != nil {
		t.Errorf("Running() = %v, %v while the server stands", up, err)
	}
}

func TestSecondLockFails(t *testing.T) {
	h, _ := Open(t.TempDir())
	l, err := h.Lock()
	if err != nil {
		t.Fatal(err)
	}
	if up, _ := h.Running(); !up {
		t.Fatal("Running() = false while locked")
	}
	if _, err := h.Lock(); !errors.Is(err, ErrRunning) {
		t.Fatalf("second Lock() = %v; want ErrRunning", err)
	}
	if err := l.Unlock(); err != nil {
		t.Fatal(err)
	}
	if up, _ := h.Running(); up {
		t.Fatal("Running() = true after unlock")
	}
	again, err := h.Lock()
	if err != nil {
		t.Fatalf("Lock() after unlock = %v", err)
	}
	// 鍵を放す（Windows は開いたままのファイルを消せず、TempDir の後始末が落ちる）
	if err := again.Unlock(); err != nil {
		t.Fatal(err)
	}
}

func TestServerFileIsPrivateAndRoundTrips(t *testing.T) {
	h, _ := Open(t.TempDir())
	if s, err := h.ReadServer(); s != nil || err != nil {
		t.Fatalf("ReadServer() before write = %v, %v", s, err)
	}
	want := Server{URL: "http://127.0.0.1:1/", Token: "t", PID: 1, Version: "v"}
	if err := h.WriteServer(want); err != nil {
		t.Fatal(err)
	}
	got, err := h.ReadServer()
	if err != nil || *got != want {
		t.Fatalf("ReadServer() = %v, %v; want %v", got, err, want)
	}
	st, _ := os.Stat(filepath.Join(h.Dir, serverName))
	if runtime.GOOS != "windows" && st.Mode().Perm() != 0o600 {
		t.Fatalf("perm = %v; want 0600", st.Mode().Perm())
	}
	if err := h.RemoveServer(); err != nil {
		t.Fatal(err)
	}
	if err := h.RemoveServer(); err != nil {
		t.Fatalf("second RemoveServer() = %v", err)
	}
}

func TestWriteFileReplacesAndLeavesNoTemp(t *testing.T) {
	h, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err := h.writeFile("kept.json", []byte("one")); err != nil {
		t.Fatal(err)
	}
	if err := h.writeFile("kept.json", []byte("two")); err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(filepath.Join(h.Dir, "kept.json"))
	if err != nil || string(got) != "two" {
		t.Fatalf("kept.json = %q, %v", got, err)
	}
	if _, err := os.Stat(filepath.Join(h.Dir, "kept.json.tmp")); !os.IsNotExist(err) {
		t.Fatalf("temp file left: %v", err)
	}
	st, err := os.Stat(filepath.Join(h.Dir, "kept.json"))
	if err != nil {
		t.Fatal(err)
	}
	if runtime.GOOS != "windows" && st.Mode().Perm() != 0o600 {
		t.Fatalf("perm = %v; want 0600", st.Mode().Perm())
	}
}

func TestCookieKeysAreKeptPrivateAndReadBack(t *testing.T) {
	h, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if keys, err := h.ReadCookieKeys(); err != nil || keys != nil {
		t.Fatalf("no file: %v, %v", keys, err)
	}
	want := []CookieKey{{Hash: "a", Used: time.Date(2026, 11, 9, 0, 0, 0, 0, time.UTC)}}
	if err := h.WriteCookieKeys(want); err != nil {
		t.Fatal(err)
	}
	got, err := h.ReadCookieKeys()
	if err != nil || len(got) != 1 || got[0].Hash != "a" || !got[0].Used.Equal(want[0].Used) {
		t.Fatalf("read = %+v, %v", got, err)
	}
	st, err := os.Stat(filepath.Join(h.Dir, cookiesName))
	if err != nil {
		t.Fatal(err)
	}
	if runtime.GOOS != "windows" && st.Mode().Perm() != 0o600 {
		t.Fatalf("perm = %v; want 0600", st.Mode().Perm())
	}
}

// 一時ファイルのフォルダは保管庫の tmp。残った物は消し、フォルダが無くても誤りにしない
func TestTempDirHoldsWorkFilesAndClearsLeftovers(t *testing.T) {
	h, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if h.TempDir() != filepath.Join(h.Dir, "tmp") {
		t.Fatalf("TempDir() = %q", h.TempDir())
	}
	if err := h.ClearTemp(); err != nil {
		t.Fatal(err)
	}
	if err := h.EnsureTemp(); err != nil {
		t.Fatal(err)
	}
	st, err := os.Stat(h.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if runtime.GOOS != "windows" && st.Mode().Perm() != 0o700 {
		t.Fatalf("perm = %v; want 0700", st.Mode().Perm())
	}
	left := filepath.Join(h.TempDir(), "matomezu-restore-left")
	if err := os.Mkdir(left, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(left, "data.db"), []byte("db"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := h.ClearTemp(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(left); !os.IsNotExist(err) {
		t.Fatalf("leftover still there: %v", err)
	}
}
