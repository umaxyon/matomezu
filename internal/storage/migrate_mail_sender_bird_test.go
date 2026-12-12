package storage

import (
	"path/filepath"
	"testing"
)

// 郵便の送り手から鳥と配色を外す。送り手の無い物・鳥の無い送り手は変えない
func TestMailSenderBirdIsDropped(t *testing.T) {
	sqliteOnly(t)
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 74,
		`INSERT INTO kinds (n, subject, spec) VALUES (2, '@matomezu/base:mail', '[]')`,
		`CREATE TABLE rec_2 (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL)`,
		`INSERT INTO rec_2 VALUES
			('m1', '{"id":"m1","sender":{"bird":"inko","palette":"p2","participant":"p1","workroom":"w1"}}', 1, 'x'),
			('m2', '{"id":"m2","sender":{"bird":"inko","participant":"p1","workroom":"w1"}}', 1, 'x'),
			('m3', '{"id":"m3","sender":{"participant":"p1","workroom":"w1"}}', 1, 'x'),
			('m4', '{"id":"m4"}', 1, 'x')`,
		`INSERT INTO records VALUES
			('@matomezu/base:mail', 'm5', '{"id":"m5","sender":{"bird":"inko","participant":"p1","workroom":"w1"}}', 1, 'x')`,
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
		`SELECT body FROM rec_2 WHERE id = 'm1'`:   `{"id":"m1","sender":{"participant":"p1","workroom":"w1"}}`,
		`SELECT body FROM rec_2 WHERE id = 'm2'`:   `{"id":"m2","sender":{"participant":"p1","workroom":"w1"}}`,
		`SELECT body FROM rec_2 WHERE id = 'm3'`:   `{"id":"m3","sender":{"participant":"p1","workroom":"w1"}}`,
		`SELECT body FROM rec_2 WHERE id = 'm4'`:   `{"id":"m4"}`,
		`SELECT body FROM records WHERE id = 'm5'`: `{"id":"m5","sender":{"participant":"p1","workroom":"w1"}}`,
	}
	for q, w := range want {
		if got := body(q); got != w {
			t.Errorf("%s: got %s, want %s", q, got, w)
		}
	}
}
