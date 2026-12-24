//go:build !windows

package storage

import (
	"os"
	"path/filepath"
	"syscall"
	"testing"
)

// ふつうの umask（022）で流す（077 で流すと、権限を決めなくても 0600 になり、確かめにならない）
func usualUmask(t *testing.T) {
	t.Helper()
	old := syscall.Umask(0o022)
	t.Cleanup(func() { syscall.Umask(old) })
}

func wantPrivate(t *testing.T, paths ...string) {
	t.Helper()
	for _, p := range paths {
		st, err := os.Stat(p)
		if err != nil {
			t.Errorf("%v", err)
		} else if st.Mode().Perm() != 0o600 {
			t.Errorf("%s: perm = %v; want 0600", filepath.Base(p), st.Mode().Perm())
		}
	}
}

// データのファイルは、開いている間の付き物（-wal・-shm）も、本人だけが読み書きできる。前から在るファイルは、開くときに直す
func TestTheDataFilesAreOnlyForTheirOwner(t *testing.T) {
	sqliteOnly(t)
	usualUmask(t)
	path := filepath.Join(t.TempDir(), "data.db")
	s := withMark(t, path, "a")
	wantPrivate(t, path, path+"-wal", path+"-shm")
	// 止まり方によって付き物が残ったデータを、開き直す
	left := filepath.Join(t.TempDir(), "data.db")
	for _, side := range []string{"", "-wal", "-shm"} {
		b, err := os.ReadFile(path + side)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(left+side, b, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	s.Close()
	again, err := OpenSQLite(left)
	if err != nil {
		t.Fatal(err)
	}
	defer again.Close()
	wantPrivate(t, left, left+"-wal", left+"-shm")
}

// バックアップは、だれでも入れるフォルダに取っても、本人だけが読み書きできる。フォルダの権限は変えない
func TestBackupsAreOnlyForTheirOwner(t *testing.T) {
	usualUmask(t)
	dst := filepath.Join(t.TempDir(), "backups")
	if err := os.Mkdir(dst, 0o755); err != nil {
		t.Fatal(err)
	}
	s := open(t, filepath.Join(t.TempDir(), "data.db"))
	defer s.Close()
	e, err := TakeBackup(s, dst, BackupManual, t0)
	if err != nil {
		t.Fatal(err)
	}
	copied := filepath.Join(dst, "copied.db")
	if err := CopyData(e.Path(dst), copied); err != nil {
		t.Fatal(err)
	}
	wantPrivate(t, e.Path(dst), copied)
	if st, _ := os.Stat(dst); st.Mode().Perm() != 0o755 {
		t.Fatalf("the folder's perm = %v; want 0755", st.Mode().Perm())
	}
}

// 表の形を移し替える前のバックアップも、本人だけが読み書きできる
func TestTheBackupBeforeAFormChangeIsOnlyForItsOwner(t *testing.T) {
	sqliteOnly(t)
	usualUmask(t)
	dir := t.TempDir()
	path := filepath.Join(dir, "data.db")
	beforeMigration(t, path, 29)
	s, err := OpenSQLiteWith(path, OpenOptions{BackupsDir: dir})
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	es, err := ListBackups(dir)
	if err != nil || len(es) != 1 {
		t.Fatalf("backups: %v, %v", es, err)
	}
	wantPrivate(t, es[0].Path(dir))
}

// 前から在るバックアップは、本人だけの物に直す。名前の違うファイル・リンクの先・フォルダは変えない
func TestOldBackupsBecomeOnlyForTheirOwner(t *testing.T) {
	usualUmask(t)
	dir := t.TempDir()
	at := func(kind string) string { return filepath.Join(dir, BackupName(kind, t0, 1)) }
	other, outside := filepath.Join(dir, "other.db"), filepath.Join(t.TempDir(), "outside")
	part := filepath.Join(dir, "."+BackupName(BackupDaily, t0, 1)+partSuffix)
	for _, p := range []string{at(BackupDaily), at(BackupManual), part, other, outside} {
		if err := os.WriteFile(p, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Chmod(at(BackupManual), 0o444); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, at(BackupBeforeForm)); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := MakeBackupsPrivate(dir); err != nil {
		t.Fatal(err)
	}
	for p, want := range map[string]os.FileMode{at(BackupDaily): 0o600, at(BackupManual): 0o400, part: 0o600, other: 0o644, outside: 0o644, dir: 0o755} {
		if st, err := os.Stat(p); err != nil || st.Mode().Perm() != want {
			t.Errorf("%s: %v, %v; want %v", filepath.Base(p), st.Mode().Perm(), err, want)
		}
	}
}
