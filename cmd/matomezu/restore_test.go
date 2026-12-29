package main

import (
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/storage"
)

// 入れ替えられたときだけ入れ替えた印を残す（入れ替えられなければ、立て直した常駐が窓と AI に、リストアしていないのにしたと知らせない）
func TestSwapDataMarksOnlyWhenTheDataIsSwapped(t *testing.T) {
	h, err := home.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	store, err := storage.OpenSQLite(h.DataPath())
	if err != nil {
		t.Fatal(err)
	}
	store.Close()
	now := time.Date(2026, 12, 12, 9, 0, 0, 0, time.UTC)
	if err := swapData(h, filepath.Join(t.TempDir(), "missing.db"), now); err == nil {
		t.Fatal("swapped a missing file")
	}
	if r, err := h.ReadRestored(); err != nil || r.Mark != "" {
		t.Fatalf("marked after a failed restore: %+v %v", r, err)
	}
	src := filepath.Join(t.TempDir(), "daily-20261211-000000-v1.db")
	if err := storage.CopyData(h.DataPath(), src); err != nil {
		t.Fatal(err)
	}
	if err := swapData(h, src, now); err != nil {
		t.Fatal(err)
	}
	r, err := h.ReadRestored()
	if err != nil || r.Mark == "" || !r.At.Equal(time.Date(2026, 12, 11, 0, 0, 0, 0, time.UTC)) || r.Told {
		t.Fatalf("restored = %+v %v", r, err)
	}
}

// 入れ替えたあとに古い「戻す前」のバックアップを消せなくても、リストアは済んでいる: 失敗にせず、印を残す
func TestSwapDataSucceedsWhenOldBackupsCannotBeRemoved(t *testing.T) {
	h, err := home.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	store, err := storage.OpenSQLite(h.DataPath())
	if err != nil {
		t.Fatal(err)
	}
	store.Close()
	now := time.Date(2026, 12, 12, 9, 0, 0, 0, time.UTC)
	src := filepath.Join(t.TempDir(), "daily-20261211-000000-v1.db")
	if err := storage.CopyData(h.DataPath(), src); err != nil {
		t.Fatal(err)
	}
	usual := pruneBackups
	t.Cleanup(func() { pruneBackups = usual })
	pruneBackups = func(string, int, ...string) error { return errors.New("permission denied") }
	if err := swapData(h, src, now); err != nil {
		t.Fatalf("the data was restored, but: %v", err)
	}
	if r, err := h.ReadRestored(); err != nil || r.Mark == "" {
		t.Fatalf("not marked: %+v %v", r, err)
	}
}

// リストアは常駐を止めて鍵を持ち、入れ替えのあいだほかの常駐は立てない
func TestRestoreHoldsTheVaultLockWhileSwapping(t *testing.T) {
	h, err := home.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	store, err := storage.OpenSQLite(h.DataPath())
	if err != nil {
		t.Fatal(err)
	}
	store.Close()
	src := filepath.Join(t.TempDir(), "daily-20261211-000000-v1.db")
	if err := storage.CopyData(h.DataPath(), src); err != nil {
		t.Fatal(err)
	}
	lock, err := stopAndLock(h)
	if err != nil {
		t.Fatal(err)
	}
	if up, err := h.Running(); err != nil || !up {
		t.Fatalf("Running() while restore holds the lock = %v, %v", up, err)
	}
	if err := swapData(h, src, time.Date(2026, 12, 12, 9, 0, 0, 0, time.UTC)); err != nil {
		t.Fatal(err)
	}
	if err := lock.Unlock(); err != nil {
		t.Fatal(err)
	}
	if up, err := h.Running(); err != nil || up {
		t.Fatalf("Running() after restore released the lock = %v, %v", up, err)
	}
}

// リストアのたびに増える「戻す前」のバックアップは、新しい KeepBeforeChange 個だけ残す
func TestSwapDataKeepsOnlyTheNewestBackupsBeforeRestoring(t *testing.T) {
	h, err := home.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	store, err := storage.OpenSQLite(h.DataPath())
	if err != nil {
		t.Fatal(err)
	}
	store.Close()
	src := filepath.Join(t.TempDir(), "daily-20261211-000000-v1.db")
	if err := storage.CopyData(h.DataPath(), src); err != nil {
		t.Fatal(err)
	}
	for i := range storage.KeepBeforeChange + 1 {
		if err := swapData(h, src, time.Date(2026, 12, 12, 9+i, 0, 0, 0, time.UTC)); err != nil {
			t.Fatal(err)
		}
	}
	if all, err := storage.ListBackups(h.BackupsDir()); err != nil || len(all) != storage.KeepBeforeChange {
		t.Fatalf("kept %+v, %v", all, err)
	}
}
