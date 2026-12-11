package server

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/backup"
	"github.com/umaxyon/matomezu/internal/storage"
)

// 画面から戻す物は、今の置き場の一覧の中の名前だけで選び、ファイルは常駐が置き場から組む（パスの形の名前は断る）
func TestRestoreTakesOnlyANameInTheList(t *testing.T) {
	s, h := serveStore(t, filepath.Join(t.TempDir(), "data.db"))
	dir := t.TempDir()
	var restored []string
	h.SetBackups(Backups{
		Dir: func() string { return dir },
		Take: func(now time.Time) (backup.Entry, error) {
			name := storage.BackupName(storage.BackupManual, now, storage.DataVersion())
			return backup.Entry{Name: name}, os.WriteFile(filepath.Join(dir, name), []byte("x"), 0o600)
		},
		Restore: func(path string) error {
			restored = append(restored, path)
			return nil
		},
	})
	if _, got := send(t, "GET", s.URL+"/api/backup", "", nil); !strings.Contains(got, `"entries":[]`) {
		t.Fatalf("list = %s", got)
	}
	_, got := send(t, "POST", s.URL+"/api/backup/take", "{}", nil)
	if !strings.Contains(got, `"kind":"manual"`) || !strings.Contains(got, `"newer":false`) {
		t.Fatalf("take = %s", got)
	}
	list, err := backup.List(dir)
	if err != nil || len(list) != 1 {
		t.Fatalf("backups = %v, %v", list, err)
	}
	for _, name := range []string{"../data.db", filepath.Join(dir, list[0].Name), "daily-20200101-000000-v1.db"} {
		if _, got := send(t, "POST", s.URL+"/api/backup/restore", `{"name":"`+name+`"}`, nil); got != `{"ok":false,"reason":"unknown"}` {
			t.Fatalf("restore %q = %s", name, got)
		}
	}
	if _, got := send(t, "POST", s.URL+"/api/backup/restore", `{"name":"`+list[0].Name+`"}`, nil); got != `{"ok":true}` {
		t.Fatalf("restore = %s", got)
	}
	if want := filepath.Join(dir, list[0].Name); len(restored) != 1 || restored[0] != want {
		t.Fatalf("restored = %v, want %s", restored, want)
	}
}
