package main

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/flock"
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

// 戻す前に、選んだ物の日時を見せて訊く。いいえと Enter だけなら何も変えず、はいなら、訊いた物を戻す（訊いている間にバックアップが増えて番号がずれても）
func TestRestoreAsksWithTheTimeOfTheBackup(t *testing.T) {
	h, err := home.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	store, err := storage.OpenSQLite(h.DataPath())
	if err != nil {
		t.Fatal(err)
	}
	store.Close()
	at := time.Date(2026, 12, 11, 3, 4, 5, 0, time.UTC)
	backup := func(at time.Time) string {
		path := filepath.Join(h.BackupsDir(), "daily-"+at.Format("20060102-150405")+"-v1.db")
		if err := os.MkdirAll(h.BackupsDir(), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := storage.CopyData(h.DataPath(), path); err != nil {
			t.Fatal(err)
		}
		return path
	}
	path := backup(at)
	other := filepath.Join(t.TempDir(), "copied.db")
	if err := storage.CopyData(h.DataPath(), other); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(other, at, at); err != nil {
		t.Fatal(err)
	}
	shown := at.Local().Format("2006-01-02 15:04")
	ofBackup := "Restore the backup of " + shown + " (daily)? The current data is kept as a backup first. [y/N] "
	for _, c := range []struct{ which, answer, question string }{
		{"1", "n\n", ofBackup},
		{"1", "\n", ofBackup},
		{path, "\n", ofBackup},
		{other, "\n", "Restore " + other + " (file saved " + shown + ")? The current data is kept as a backup first. [y/N] "},
	} {
		var out strings.Builder
		err := (&restoreCmd{Which: c.which}).run(h, terminalIO{on: func() bool { return true }, in: strings.NewReader(c.answer), out: &out})
		if err != nil || out.String() != c.question+notDone+"\n" {
			t.Fatalf("restore %s answered %q = %v %q", c.which, c.answer, err, out.String())
		}
	}
	if r, err := h.ReadRestored(); err != nil || r.Mark != "" {
		t.Fatalf("restored without a yes: %+v %v", r, err)
	}
	if err := (&restoreCmd{Which: "1"}).run(h, terminalIO{on: func() bool { return false }, in: strings.NewReader("y\n"), out: io.Discard}); !errors.Is(err, errNotTerminal) {
		t.Fatalf("restore from an AI = %v", err)
	}
	yes := readerFunc(func(p []byte) (int, error) {
		backup(at.Add(24 * time.Hour))
		return copy(p, "y\n"), nil
	})
	if err := (&restoreCmd{Which: "1"}).run(h, terminalIO{on: func() bool { return true }, in: yes, out: io.Discard}); err != nil {
		t.Fatal(err)
	}
	if r, err := h.ReadRestored(); err != nil || r.Mark == "" || !r.At.Equal(at) {
		t.Fatalf("restored = %+v %v, want the backup of %s", r, err, at)
	}
}

// readerFunc は、読むたびに呼ぶ io.Reader
type readerFunc func(p []byte) (int, error)

func (f readerFunc) Read(p []byte) (int, error) { return f(p) }

// 止めた常駐の鍵を取れずに失敗しても、動いていた常駐を立て直し、できなかった事を伝える
func TestRestoreStartsTheServerAgainWhenItCannotTakeTheLock(t *testing.T) {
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
	var calls []string
	resident := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls = append(calls, r.URL.Path)
		_, _ = io.WriteString(w, "{}")
	}))
	defer resident.Close()
	lock, err := h.Lock()
	if err != nil {
		t.Fatal(err)
	}
	defer lock.Unlock()
	if err := h.WriteServer(home.Server{URL: resident.URL + "/", Token: "t"}); err != nil {
		t.Fatal(err)
	}
	stop, start := stopForRestore, startAfterRestore
	defer func() { stopForRestore, startAfterRestore = stop, start }()
	stuck := errors.New("the server did not stop")
	stopForRestore = func(*home.Home) (*flock.Flock, error) { return nil, stuck }
	started := 0
	startAfterRestore = func(h *home.Home) (*home.Server, error) { started++; return h.ReadServer() }
	err = (&restoreCmd{Which: src}).run(h, terminalIO{on: func() bool { return true }, in: strings.NewReader("y\n"), out: io.Discard})
	if !errors.Is(err, stuck) {
		t.Errorf("err = %v, want %v", err, stuck)
	}
	if started != 1 {
		t.Errorf("the server was started %d times, want 1", started)
	}
	if !slices.Contains(calls, "/api/backup/restore-failed") {
		t.Errorf("the server was not told of the failure: %v", calls)
	}
}
