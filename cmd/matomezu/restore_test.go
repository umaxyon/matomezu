package main

import (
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
