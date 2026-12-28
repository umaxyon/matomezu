package storage

import (
	"os"
	"path/filepath"
	"testing"
)

const beforeDropOpened = 81

// 開いた時刻の残る保管庫の写しを開くと、時刻の表だけが消える
func TestOpenedTableIsDropped(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "old.db")
	beforeMigration(t, path, beforeDropOpened,
		`INSERT INTO opened VALUES ('b1', 'recent'), ('gone', 'older')`,
		`INSERT INTO folders (id, body, version, updated_at) VALUES ('b1', '{"id":"b1","folderRole":"book","lineup":[]}', 3, 'written')`)
	copyPath := filepath.Join(dir, "copy.db")
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(copyPath, data, 0600); err != nil {
		t.Fatal(err)
	}
	db := open(t, copyPath).(*sqlStorage).db
	var n int
	if err := db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE name = 'opened'`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("opened = %d, %v", n, err)
	}
	var at string
	if err := db.QueryRow(`SELECT updated_at FROM folders WHERE id = 'b1' AND version = 3`).Scan(&at); err != nil || at != "written" {
		t.Fatalf("updated_at = %q, %v", at, err)
	}
}
