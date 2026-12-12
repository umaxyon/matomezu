package home

import (
	"os"
	"strings"
	"testing"
)

// database.json が無ければ空（内部の SQLite）、あれば url を読み、壊れていればファイルの名前を添えた誤り
func TestReadDatabaseSettings(t *testing.T) {
	h := &Home{Dir: t.TempDir()}
	if s, err := h.ReadDatabaseSettings(); err != nil || s.URL != "" {
		t.Fatalf("no file: %+v %v", s, err)
	}
	os.WriteFile(h.DatabaseSettingsPath(), []byte(`{"url": "postgres://db/m"}`), 0o600)
	if s, err := h.ReadDatabaseSettings(); err != nil || s.URL != "postgres://db/m" {
		t.Fatalf("written: %+v %v", s, err)
	}
	os.WriteFile(h.DatabaseSettingsPath(), []byte(`{"url": `), 0o600)
	if _, err := h.ReadDatabaseSettings(); err == nil || !strings.Contains(err.Error(), "database.json") {
		t.Fatalf("broken: %v", err)
	}
}
