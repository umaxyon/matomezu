package storage

import (
	"path/filepath"
	"testing"
)

// storyPrefix を持たないプロジェクトは S にし、もう値のある物とほかの種類は変えない。
// 種類の表と、伝えられる前の records の行の両方を直す
func TestStoryPrefixIsAdded(t *testing.T) {
	sqliteOnly(t)
	t.Parallel()
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 55,
		`INSERT INTO kinds (n, subject, spec) VALUES (2, '@matomezu/taskboard:project', '[]')`,
		`CREATE TABLE rec_2 (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL)`,
		`INSERT INTO rec_2 VALUES ('p1', '{"id":"p1","prefix":"M-"}', 1, 'x'), ('p2', '{"id":"p2","prefix":"T-","storyPrefix":"Q"}', 1, 'x')`,
		`INSERT INTO records VALUES ('@matomezu/taskboard:project', 'p3', '{"id":"p3","prefix":"X"}', 1, 'x'), ('other', 'o1', '{"id":"o1"}', 1, 'x')`,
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
		`SELECT body FROM rec_2 WHERE id = 'p1'`:   `{"id":"p1","prefix":"M-","storyPrefix":"S"}`,
		`SELECT body FROM rec_2 WHERE id = 'p2'`:   `{"id":"p2","prefix":"T-","storyPrefix":"Q"}`,
		`SELECT body FROM records WHERE id = 'p3'`: `{"id":"p3","prefix":"X","storyPrefix":"S"}`,
		`SELECT body FROM records WHERE id = 'o1'`: `{"id":"o1"}`,
	}
	for q, w := range want {
		if got := body(q); got != w {
			t.Errorf("%s: got %s, want %s", q, got, w)
		}
	}
}

// チケットプレフィクスが S（大文字小文字を分けない）のプロジェクトがあれば、どのチケットプレフィクスとも重ならない英字を A から選ぶ
func TestStoryPrefixAvoidsTicketPrefixes(t *testing.T) {
	sqliteOnly(t)
	t.Parallel()
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 55,
		`INSERT INTO kinds (n, subject, spec) VALUES (2, '@matomezu/taskboard:project', '[]')`,
		`CREATE TABLE rec_2 (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL)`,
		`INSERT INTO rec_2 VALUES ('p1', '{"id":"p1","prefix":"s"}', 1, 'x'), ('p2', '{"id":"p2","prefix":"A"}', 1, 'x')`,
	)
	db := open(t, path).(*sqlStorage).db.DB
	var b string
	if err := db.QueryRow(`SELECT body FROM rec_2 WHERE id = 'p1'`).Scan(&b); err != nil {
		t.Fatal(err)
	}
	if w := `{"id":"p1","prefix":"s","storyPrefix":"B"}`; b != w {
		t.Errorf("got %s, want %s", b, w)
	}
}
