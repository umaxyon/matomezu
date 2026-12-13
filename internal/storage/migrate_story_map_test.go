package storage

import (
	"path/filepath"
	"strconv"
	"testing"
)

// 位置の無いストーリーは、プロジェクトごとに番号の順に、位置を持つストーリーの目を避けて左上から行の順に置き、links の無い物には空の並びを足す。
// もう値のある物とほかの種類は変えない。種類の表と、伝えられる前の records の行の両方を直す
// （あとの addStoryPrompt が、どのストーリーにも空の prompt を足す）
func TestStoryMapPlacesAreAdded(t *testing.T) {
	sqliteOnly(t)
	t.Parallel()
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 56,
		`INSERT INTO kinds (n, subject, spec) VALUES (2, '@matomezu/taskboard:story', '[]')`,
		`CREATE TABLE rec_2 (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL)`,
		`INSERT INTO rec_2 VALUES
			('a2', '{"id":"a2","project":"p","number":2}', 1, 'x'),
			('a1', '{"id":"a1","project":"p","number":1,"pos":{"x":0,"y":0},"links":["a2"]}', 1, 'x'),
			('a3', '{"id":"a3","project":"p","number":3}', 1, 'x'),
			('b1', '{"id":"b1","project":"q","number":1}', 1, 'x')`,
		`INSERT INTO records VALUES ('@matomezu/taskboard:story', 'c1', '{"id":"c1","project":"r","number":1}', 1, 'x'), ('other', 'o1', '{"id":"o1"}', 1, 'x')`,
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
		`SELECT body FROM rec_2 WHERE id = 'a1'`:   `{"id":"a1","links":["a2"],"number":1,"pos":{"x":0,"y":0},"project":"p","prompt":""}`,
		`SELECT body FROM rec_2 WHERE id = 'a2'`:   `{"id":"a2","links":[],"number":2,"pos":{"x":1,"y":0},"project":"p","prompt":""}`,
		`SELECT body FROM rec_2 WHERE id = 'a3'`:   `{"id":"a3","links":[],"number":3,"pos":{"x":2,"y":0},"project":"p","prompt":""}`,
		`SELECT body FROM rec_2 WHERE id = 'b1'`:   `{"id":"b1","links":[],"number":1,"pos":{"x":0,"y":0},"project":"q","prompt":""}`,
		`SELECT body FROM records WHERE id = 'c1'`: `{"id":"c1","links":[],"number":1,"pos":{"x":0,"y":0},"project":"r","prompt":""}`,
		`SELECT body FROM records WHERE id = 'o1'`: `{"id":"o1"}`,
	}
	for q, w := range want {
		if got := body(q); got != w {
			t.Errorf("%s: got %s, want %s", q, got, w)
		}
	}
}

// 13 本目は 2 行目の左端（格子の列の数は 12）
func TestStoryMapPlacesWrapRows(t *testing.T) {
	sqliteOnly(t)
	t.Parallel()
	path := filepath.Join(t.TempDir(), "data.db")
	stmts := []string{
		`INSERT INTO kinds (n, subject, spec) VALUES (2, '@matomezu/taskboard:story', '[]')`,
		`CREATE TABLE rec_2 (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL)`,
	}
	for i := 1; i <= 13; i++ {
		stmts = append(stmts, `INSERT INTO rec_2 VALUES ('s`+strconv.Itoa(i)+`', '{"id":"s`+strconv.Itoa(i)+`","project":"p","number":`+strconv.Itoa(i)+`}', 1, 'x')`)
	}
	beforeMigration(t, path, 56, stmts...)
	db := open(t, path).(*sqlStorage).db.DB
	var b string
	if err := db.QueryRow(`SELECT body FROM rec_2 WHERE id = 's13'`).Scan(&b); err != nil {
		t.Fatal(err)
	}
	if w := `{"id":"s13","links":[],"number":13,"pos":{"x":0,"y":1},"project":"p","prompt":""}`; b != w {
		t.Errorf("got %s, want %s", b, w)
	}
}
