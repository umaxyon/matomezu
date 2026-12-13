package main

import (
	"os"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/home"
)

// database.json が無ければ保管庫フォルダの data.db、読めない接続文字列ならファイルのパスを添えた誤り（パスワードは出さない）
func TestDatabaseOf(t *testing.T) {
	h, err := home.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if db, err := databaseOf(h); err != nil || db.SQLite != h.DataPath() {
		t.Fatalf("no database.json: %v %v", db, err)
	}
	os.WriteFile(h.DatabaseSettingsPath(), []byte(`{"url": "mysql://u:secret@db/m"}`), 0o600)
	_, err = databaseOf(h)
	if err == nil || !strings.Contains(err.Error(), h.DatabaseSettingsPath()) || strings.Contains(err.Error(), "secret") {
		t.Fatalf("unknown kind: %v", err)
	}
	os.WriteFile(h.DatabaseSettingsPath(), []byte(`{"url": "postgres://u:secret@db/m"}`), 0o600)
	if db, err := databaseOf(h); err != nil || !db.IsPostgres() || strings.Contains(db.String(), "secret") {
		t.Fatalf("postgres: %v %v", db, err)
	}
}
