package storage

import (
	"path/filepath"
	"testing"
)

// 無いワークルームをチケットの担当から、無いストーリーをチケットから外し、無いワークルームのカレントワークを消し、
// 無いワークルームを指す管理者の印を後任待ちにする。在る物・none・ほかの種類は変えない。種類の表と records の行の両方を見る
func TestGoneTargetsAreDropped(t *testing.T) {
	sqliteOnly(t)
	t.Parallel()
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 71,
		`INSERT INTO kinds (n, subject, spec) VALUES (2, '@matomezu/taskboard:ticket', '[]'), (3, '@matomezu/base:workroom', '[]'), (4, '@matomezu/taskboard:current-work', '[]')`,
		`CREATE TABLE rec_2 (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL)`,
		`CREATE TABLE rec_3 (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL)`,
		`CREATE TABLE rec_4 (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL)`,
		`INSERT INTO rec_3 VALUES ('w1', '{"id":"w1"}', 1, 'x')`,
		`INSERT INTO records VALUES ('@matomezu/base:workroom', 'w2', '{"id":"w2"}', 1, 'x'), ('@matomezu/taskboard:story', 's1', '{"id":"s1"}', 1, 'x')`,
		`INSERT INTO rec_2 VALUES ('t1', '{"id":"t1","assignees":["w1","gone","w2"],"story":"s1"}', 1, 'x'), ('t2', '{"id":"t2","assignees":["w1"],"story":"gone","locked":true}', 1, 'x'), ('t3', '{"id":"t3","assignees":[]}', 1, 'x')`,
		`INSERT INTO rec_4 VALUES ('w1', '{"id":"w1","ticket":"t1"}', 1, 'x'), ('gone', '{"id":"gone","ticket":"t1"}', 1, 'x')`,
		`INSERT INTO records VALUES ('@matomezu/taskboard:current-work', 'gone2', '{"id":"gone2"}', 1, 'x'), ('@matomezu/base:admin-mark', 'admin', '{"id":"admin","workroom":"gone","by":"user"}', 1, 'x'), ('other', 'gone', '{"id":"gone"}', 1, 'x')`,
	)
	db := open(t, path).(*sqlStorage).db.DB
	want := map[string]string{
		`SELECT body FROM rec_2 WHERE id = 't1'`:                                                           `{"assignees":["w1","w2"],"id":"t1","story":"s1"}`,
		`SELECT body FROM rec_2 WHERE id = 't2'`:                                                           `{"assignees":["w1"],"id":"t2","locked":true}`,
		`SELECT body FROM rec_2 WHERE id = 't3'`:                                                           `{"id":"t3","assignees":[]}`,
		`SELECT body FROM rec_4 WHERE id = 'w1'`:                                                           `{"id":"w1","ticket":"t1"}`,
		`SELECT body FROM records WHERE subject = '@matomezu/base:admin-mark' AND id = 'admin'`:            `{"id":"admin","workroom":"successor"}`,
		`SELECT body FROM records WHERE subject = 'other' AND id = 'gone'`:                                 `{"id":"gone"}`,
		`SELECT count(*) FROM rec_4 WHERE id = 'gone'`:                                                     `0`,
		`SELECT count(*) FROM records WHERE subject = '@matomezu/taskboard:current-work' AND id = 'gone2'`: `0`,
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

// 利用者が選んだ none と、在るワークルームを指す管理者の印は変えない
func TestAdminMarkKeptWhenThere(t *testing.T) {
	sqliteOnly(t)
	t.Parallel()
	for _, w := range []string{"none", "w1", "successor"} {
		path := filepath.Join(t.TempDir(), "data.db")
		beforeMigration(t, path, 71,
			`INSERT INTO records VALUES ('@matomezu/base:workroom', 'w1', '{"id":"w1"}', 1, 'x'), ('@matomezu/base:admin-mark', 'admin', '{"id":"admin","workroom":"`+w+`"}', 1, 'x')`,
		)
		db := open(t, path).(*sqlStorage).db.DB
		var got string
		if err := db.QueryRow(`SELECT body FROM records WHERE subject = '@matomezu/base:admin-mark'`).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if want := `{"id":"admin","workroom":"` + w + `"}`; got != want {
			t.Errorf("%s: got %s, want %s", w, got, want)
		}
	}
}
