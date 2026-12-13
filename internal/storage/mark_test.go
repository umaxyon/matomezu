package storage

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

// 毎日の分は、前の毎日の分・今すぐの分のあとに書いたときだけ取る。時刻を比べないので、名前の時刻が今より前でも後でも同じ
func TestWrittenSinceBackup(t *testing.T) {
	data := filepath.Join(t.TempDir(), "data.db")
	dir := t.TempDir()
	s := open(t, data)
	reopen := func() {
		t.Helper()
		s.Close()
		s = open(t, data)
	}
	expect := func(want bool, what string) {
		t.Helper()
		if dirty, err := WrittenSinceBackup(s, dir); err != nil || dirty != want {
			t.Fatalf("%s: written %v %v, want %v", what, dirty, err, want)
		}
	}
	take := func(kind string, at time.Time) BackupEntry {
		t.Helper()
		e, err := TakeBackup(s, dir, kind, at)
		if err != nil {
			t.Fatal(err)
		}
		return e
	}
	expect(true, "no backups yet")
	take(BackupDaily, time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC)) // 今より前の時刻でも、取ったあと書いていなければ書いていない
	reopen()
	expect(false, "nothing written after the daily backup")
	if err := s.Apply(Batch{Pages: []RowWrite{row("p1", 0, `{"id":"p1"}`)}}); err != nil {
		t.Fatal(err)
	}
	reopen()
	expect(true, "written after the daily backup")
	manual := take(BackupManual, time.Now().Add(24*time.Hour)) // 今より後の時刻でも同じ
	reopen()
	expect(false, "nothing written after the manual backup")
	take(BackupBeforeRestore, time.Now().Add(48*time.Hour)) // 戻す前の分は数えない
	reopen()
	expect(false, "a backup before restoring does not count")
	if err := os.Remove(filepath.Join(dir, manual.Name)); err != nil {
		t.Fatal(err)
	}
	expect(true, "the last backup was removed")
}

// 取る間に書けば、書いていない印を残さない
func TestWrittenWhileBackingUp(t *testing.T) {
	data := filepath.Join(t.TempDir(), "data.db")
	s := open(t, data).(*sqlStorage)
	m := s.db.mark
	p := m.point()
	if err := s.Apply(Batch{Pages: []RowWrite{row("p1", 0, `{"id":"p1"}`)}}); err != nil {
		t.Fatal(err)
	}
	m.leaveAfter("daily-x.db", p)
	if name, err := m.keep.read(); err != nil || name != "" {
		t.Fatalf("written while backing up: mark %q %v", name, err)
	}
	// 取り始めた時に書いている途中の物があっても残さない
	m.leaveAfter("daily-x.db", markPoint{started: p.started + 1, finished: p.started})
	if name, _ := m.keep.read(); name != "" {
		t.Fatalf("a write was going on when the backup began: mark %q", name)
	}
	m.leaveAfter("daily-x.db", m.point())
	if name, _ := m.keep.read(); name != "daily-x.db" {
		t.Fatalf("nothing written: mark %q", name)
	}
	// 書き始める前に消す（書けなくても消える。書けたあとに落ちても、印は残らない）
	if _, err := s.db.Exec(`INSERT INTO no_such_table (id) VALUES (1)`); err == nil {
		t.Fatal("the write should fail")
	}
	if name, _ := m.keep.read(); name != "" {
		t.Fatalf("a write began: mark %q", name)
	}
}

// ファイルから戻すと、書いていない印を消す
func TestRestoreRemovesTheMark(t *testing.T) {
	sqliteOnly(t)
	data := filepath.Join(t.TempDir(), "data.db")
	dir := t.TempDir()
	s := open(t, data)
	e, err := TakeBackup(s, dir, BackupDaily, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	s.Close()
	if _, err := os.Stat(data + markFileSuffix); err != nil {
		t.Fatal(err)
	}
	if _, err := RestoreData(data, dir, filepath.Join(dir, e.Name), time.Now()); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(data + markFileSuffix); !os.IsNotExist(err) {
		t.Fatalf("the mark is left after restoring: %v", err)
	}
}
