package storage

import (
	"path/filepath"
	"testing"
)

// レコードの表 records と種類の表 rec_<番号> に列 def_version が足され、列の無かった行は版 1。足したあとは今の版の行として読める
func TestRecordDefVersionsAreAdded(t *testing.T) {
	sqliteOnly(t)
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 76,
		`INSERT INTO kinds (n, subject, spec) VALUES (2, '@ex/memo:memo', '[]')`,
		`CREATE TABLE rec_2 (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL)`,
		`INSERT INTO rec_2 VALUES ('m1', '{"id":"m1"}', 3, 'x')`,
		`INSERT INTO records VALUES ('@ex/other:other', 'o1', '{"id":"o1"}', 1, 'x')`,
	)
	s := open(t, path)
	db := s.(*sqlStorage).db.DB
	for _, q := range []string{`SELECT def_version FROM rec_2 WHERE id = 'm1'`, `SELECT def_version FROM records WHERE id = 'o1'`} {
		var v int
		if err := db.QueryRow(q).Scan(&v); err != nil {
			t.Fatal(err)
		}
		if v != 1 {
			t.Errorf("%s = %d, want 1", q, v)
		}
	}
	r, err := s.Record("@ex/memo:memo", "m1")
	if err != nil || r == nil || r.Version != 3 {
		t.Fatalf("Record = %+v, %v", r, err)
	}
}
