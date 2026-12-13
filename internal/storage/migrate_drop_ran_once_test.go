package storage

import (
	"path/filepath"
	"testing"
)

// 前の形の置き場所を開くと、ran_once の表は行ごと無くなる
func TestRanOnceTableIsDropped(t *testing.T) {
	sqliteOnly(t)
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 77, `INSERT INTO ran_once VALUES ('@matomezu/taskboard:project-add')`)
	db := open(t, path).(*sqlStorage).db.DB
	var n int
	if err := db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE name = 'ran_once'`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("ran_once = %d, %v", n, err)
	}
}
