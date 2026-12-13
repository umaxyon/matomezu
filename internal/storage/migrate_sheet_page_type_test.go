package storage

import (
	"path/filepath"
	"testing"
)

// アンサーシートに、バインダのページのタイプを末尾に足す。持っている物は変えず、バインダの無いシートはアノテーションごと消す
func TestSheetsHoldPageType(t *testing.T) {
	sqliteOnly(t)
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 67,
		`INSERT INTO kinds (n, subject, spec) VALUES (2, '@matomezu/base:answer-sheet', '[]')`,
		`CREATE TABLE rec_2 (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL)`,
		`INSERT INTO rec_2 VALUES
			('s1', '{"id":"s1","book":"b1","binder":"q","workroom":"w1","state":"answering","answers":{}}', 3, 'x'),
			('s2', '{"id":"s2","book":"b1","binder":"q","pageType":"@foo/kept:kept","workroom":"w1","state":"cancelled","answers":{}}', 1, 'x'),
			('s3', '{"id":"s3","book":"b1","binder":"gone","workroom":"w1","state":"answering","answers":{}}', 1, 'x')`,
		`INSERT INTO record_annotations VALUES ('@matomezu/base:answer-sheet', 's3', '[{"id":"n1"}]', 'x')`,
		`INSERT INTO folders VALUES
			('q', '{"folderRole":"binder","id":"q","title":"配置の相談","pageType":"@matomezu/question:question","lineup":[]}', 1, 'x')`,
	)
	db := open(t, path).(*sqlStorage).db.DB
	body := func(id string) string {
		var b string
		if err := db.QueryRow(`SELECT body FROM rec_2 WHERE id = ?`, id).Scan(&b); err != nil {
			return ""
		}
		return b
	}
	if got, want := body("s1"), `{"id":"s1","book":"b1","binder":"q","workroom":"w1","state":"answering","answers":{},"pageType":"@matomezu/question:question"}`; got != want {
		t.Errorf("s1 = %s, want %s", got, want)
	}
	if got, want := body("s2"), `{"id":"s2","book":"b1","binder":"q","pageType":"@foo/kept:kept","workroom":"w1","state":"cancelled","answers":{}}`; got != want {
		t.Errorf("s2 = %s, want %s", got, want)
	}
	if got := body("s3"); got != "" {
		t.Errorf("s3 is kept: %s", got)
	}
	var n int
	if err := db.QueryRow(`SELECT count(*) FROM record_annotations WHERE id = 's3'`).Scan(&n); err != nil || n != 0 {
		t.Errorf("notes of s3 = %d %v", n, err)
	}
}
