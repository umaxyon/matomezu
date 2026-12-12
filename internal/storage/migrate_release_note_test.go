package storage

import (
	"path/filepath"
	"testing"
)

// 完了のレーンにあって完了の行を持つチケットだけを未記入にする。完了の行の無い物・完了のレーンに無い物・もう持つ物は変えない
func TestReleaseNotePendingIsAdded(t *testing.T) {
	sqliteOnly(t)
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 58,
		`INSERT INTO kinds (n, subject, spec) VALUES (2, '@matomezu/taskboard:ticket', '[]')`,
		`CREATE TABLE rec_2 (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL)`,
		`INSERT INTO rec_2 VALUES
			('t1', '{"id":"t1","project":"p1","lane":"done"}', 1, 'x'),
			('t2', '{"id":"t2","project":"p1","lane":"done"}', 1, 'x'),
			('t3', '{"id":"t3","project":"p1","lane":"todo"}', 1, 'x'),
			('t4', '{"id":"t4","project":"p1","lane":"done","releaseNote":{"state":"written","text":"x"}}', 1, 'x')`,
		`INSERT INTO records VALUES
			('@matomezu/taskboard:project', 'p1', '{"id":"p1","doneLane":"done"}', 1, 'x'),
			('@matomezu/taskboard:ticket-history', 'h1', '{"ticket":"t1","topic":"@matomezu/taskboard:topic-complete"}', 1, 'x'),
			('@matomezu/taskboard:ticket-history', 'h3', '{"ticket":"t3","topic":"@matomezu/taskboard:topic-complete"}', 1, 'x'),
			('@matomezu/taskboard:ticket-history', 'h4', '{"ticket":"t4","topic":"@matomezu/taskboard:topic-complete"}', 1, 'x'),
			('@matomezu/taskboard:ticket-history', 'h2', '{"ticket":"t2","topic":"@matomezu/taskboard:topic-status"}', 1, 'x')`,
	)
	db := open(t, path).(*sqlStorage).db.DB
	want := map[string]string{
		"t1": `{"id":"t1","lane":"done","project":"p1","releaseNote":{"state":"pending"}}`,
		"t2": `{"id":"t2","project":"p1","lane":"done"}`,
		"t3": `{"id":"t3","project":"p1","lane":"todo"}`,
		"t4": `{"id":"t4","project":"p1","lane":"done","releaseNote":{"state":"written","text":"x"}}`,
	}
	for id, w := range want {
		var b string
		if err := db.QueryRow(`SELECT body FROM rec_2 WHERE id = ?`, id).Scan(&b); err != nil {
			t.Fatal(err)
		}
		if b != w {
			t.Errorf("%s: got %s, want %s", id, b, w)
		}
	}
}
