package storage

import (
	"path/filepath"
	"testing"
)

// 起票の行を持たないチケットにだけ、createdAt・createdBy から起票の行を足す。持つ物・書いた者の無い物は足さない
func TestCreateRowsAreAdded(t *testing.T) {
	sqliteOnly(t)
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 64,
		`INSERT INTO kinds (n, subject, spec) VALUES (2, '@matomezu/taskboard:ticket-history', '[]')`,
		`CREATE TABLE rec_2 (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL)`,
		`INSERT INTO rec_2 VALUES
			('h1', '{"id":"h1","ticket":"t2","topic":"@matomezu/taskboard:topic-create","text":"","at":"x","by":{"kind":"user"}}', 1, 'x')`,
		`INSERT INTO records VALUES
			('@matomezu/taskboard:ticket', 't1', '{"id":"t1","createdAt":"2026-11-01T00:00:00.000Z","createdBy":{"kind":"ai","workroom":{"id":"w1","name":"sub1","bird":"inko"}}}', 1, 'x'),
			('@matomezu/taskboard:ticket', 't2', '{"id":"t2","createdAt":"2026-11-02T00:00:00.000Z","createdBy":{"kind":"user"}}', 1, 'x'),
			('@matomezu/taskboard:ticket', 't3', '{"id":"t3"}', 1, 'x')`,
	)
	db := open(t, path).(*sqlStorage).db.DB
	var n int
	if err := db.QueryRow(`SELECT count(*) FROM rec_2`).Scan(&n); err != nil || n != 2 {
		t.Fatalf("rows = %d %v", n, err)
	}
	var b string
	if err := db.QueryRow(`SELECT body FROM rec_2 WHERE id = 'create-t1'`).Scan(&b); err != nil {
		t.Fatal(err)
	}
	want := `{"id":"create-t1","ticket":"t1","topic":"@matomezu/taskboard:topic-create","text":"","at":"2026-11-01T00:00:00.000Z","by":{"kind":"ai","workroom":{"id":"w1","name":"sub1","bird":"inko"}}}`
	if b != want {
		t.Errorf("got %s, want %s", b, want)
	}
}
