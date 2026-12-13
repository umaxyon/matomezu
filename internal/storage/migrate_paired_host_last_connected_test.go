package storage

import (
	"path/filepath"
	"testing"
)

// lastConnectedAt を持たないペアリングしたホストは pairedAt を入れ、もう値のある物とほかの種類は変えない。
// 種類の表と、伝えられる前の records の行の両方を直す
func TestPairedHostLastConnectedIsAdded(t *testing.T) {
	sqliteOnly(t)
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 48,
		`INSERT INTO kinds (n, subject, spec) VALUES (2, '@matomezu/network:paired-host', '[]')`,
		`CREATE TABLE rec_2 (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL)`,
		`INSERT INTO rec_2 VALUES ('h1', '{"id":"h1","pairedAt":"2026-11-01T00:00:00.000Z"}', 1, 'x'), ('h2', '{"id":"h2","lastConnectedAt":"2026-11-20T00:00:00.000Z","pairedAt":"2026-11-01T00:00:00.000Z"}', 1, 'x')`,
		`INSERT INTO records VALUES ('@matomezu/network:paired-host', 'h3', '{"id":"h3","pairedAt":"2026-11-02T00:00:00.000Z"}', 1, 'x'), ('other', 'o1', '{"id":"o1","pairedAt":"x"}', 1, 'x')`,
	)
	db := open(t, path).(*sqlStorage).db.DB
	body := func(q string) string {
		var b string
		if err := db.QueryRow(q).Scan(&b); err != nil {
			t.Fatal(err)
		}
		return b
	}
	want := map[string]string{
		`SELECT body FROM rec_2 WHERE id = 'h1'`:   `{"id":"h1","lastConnectedAt":"2026-11-01T00:00:00.000Z","pairedAt":"2026-11-01T00:00:00.000Z"}`,
		`SELECT body FROM rec_2 WHERE id = 'h2'`:   `{"id":"h2","lastConnectedAt":"2026-11-20T00:00:00.000Z","pairedAt":"2026-11-01T00:00:00.000Z"}`,
		`SELECT body FROM records WHERE id = 'h3'`: `{"id":"h3","lastConnectedAt":"2026-11-02T00:00:00.000Z","pairedAt":"2026-11-02T00:00:00.000Z"}`,
		`SELECT body FROM records WHERE id = 'o1'`: `{"id":"o1","pairedAt":"x"}`,
	}
	for q, w := range want {
		if got := body(q); got != w {
			t.Errorf("%s: got %s, want %s", q, got, w)
		}
	}
}
