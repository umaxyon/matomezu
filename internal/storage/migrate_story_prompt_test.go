package storage

import (
	"path/filepath"
	"testing"
)

// ストーリーの prompt を外し、ほかの種類は変えない。種類の表と、伝えられる前の records の行の両方を直す
// （あとの addStoryPrompt が空の prompt を戻すので、書いてあった prompt が空になる）
func TestStoryPromptIsDropped(t *testing.T) {
	sqliteOnly(t)
	t.Parallel()
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 57,
		`INSERT INTO kinds (n, subject, spec) VALUES (2, '@matomezu/taskboard:story', '[]')`,
		`CREATE TABLE rec_2 (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL)`,
		`INSERT INTO rec_2 VALUES ('s1', '{"id":"s1","name":"a","prompt":"p"}', 1, 'x'), ('s2', '{"id":"s2","name":"b"}', 1, 'x')`,
		`INSERT INTO records VALUES ('@matomezu/taskboard:story', 's3', '{"id":"s3","prompt":""}', 1, 'x'), ('other', 'o1', '{"id":"o1","prompt":"q"}', 1, 'x')`,
	)
	db := open(t, path).(*sqlStorage).db.DB
	want := map[string]string{
		`SELECT body FROM rec_2 WHERE id = 's1'`:   `{"id":"s1","name":"a","prompt":""}`,
		`SELECT body FROM rec_2 WHERE id = 's2'`:   `{"id":"s2","name":"b","prompt":""}`,
		`SELECT body FROM records WHERE id = 's3'`: `{"id":"s3","prompt":""}`,
		`SELECT body FROM records WHERE id = 'o1'`: `{"id":"o1","prompt":"q"}`,
	}
	for q, w := range want {
		var got string
		if err := db.QueryRow(q).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != w {
			t.Errorf("%s: got %s, want %s", q, got, w)
		}
	}
}

// ストーリーに prompt を空で戻し、持っている物とほかの種類は変えない
func TestStoryPromptIsAdded(t *testing.T) {
	sqliteOnly(t)
	t.Parallel()
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 69,
		`INSERT INTO kinds (n, subject, spec) VALUES (2, '@matomezu/taskboard:story', '[]')`,
		`CREATE TABLE rec_2 (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL)`,
		`INSERT INTO rec_2 VALUES ('s1', '{"id":"s1","name":"a"}', 1, 'x'), ('s2', '{"id":"s2","prompt":"p"}', 1, 'x')`,
		`INSERT INTO records VALUES ('@matomezu/taskboard:story', 's3', '{"id":"s3"}', 1, 'x'), ('other', 'o1', '{"id":"o1"}', 1, 'x')`,
	)
	db := open(t, path).(*sqlStorage).db.DB
	want := map[string]string{
		`SELECT body FROM rec_2 WHERE id = 's1'`:   `{"id":"s1","name":"a","prompt":""}`,
		`SELECT body FROM rec_2 WHERE id = 's2'`:   `{"id":"s2","prompt":"p"}`,
		`SELECT body FROM records WHERE id = 's3'`: `{"id":"s3","prompt":""}`,
		`SELECT body FROM records WHERE id = 'o1'`: `{"id":"o1"}`,
	}
	for q, w := range want {
		var got string
		if err := db.QueryRow(q).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != w {
			t.Errorf("%s: got %s, want %s", q, got, w)
		}
	}
}
