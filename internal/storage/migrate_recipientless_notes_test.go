package storage

import (
	"path/filepath"
	"testing"
)

// 送り先の無い伝言とマークを外し、送り先の有る物とほかの種類は残す。全部外れたページの行は消す
func TestRecipientlessNotesAreDropped(t *testing.T) {
	sqliteOnly(t)
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 54,
		`INSERT INTO page_annotations VALUES
			('p1', '[{"id":"a","annotation":"@matomezu/base:note","anchors":["x"],"props":{"text":"t"}},`+
			`{"id":"b","annotation":"@matomezu/base:note","anchors":["x"],"props":{"text":"t","workroom":"w1","removeOnRead":false}},`+
			`{"id":"c","annotation":"@ex/tag:tag","anchors":["x"],"props":{}}]', 'x'),
			('p2', '[{"id":"d","annotation":"@matomezu/base:mark","anchors":["x"],"props":{"kind":"look"}}]', 'x')`,
	)
	db := open(t, path).(*sqlStorage).db.DB
	var body string
	if err := db.QueryRow(`SELECT body FROM page_annotations WHERE page = 'p1'`).Scan(&body); err != nil {
		t.Fatal(err)
	}
	want := `[{"id":"b","annotation":"@matomezu/base:note","anchors":["x"],"props":{"text":"t","workroom":"w1","removeOnRead":false}},{"id":"c","annotation":"@ex/tag:tag","anchors":["x"],"props":{}}]`
	if body != want {
		t.Errorf("p1 = %s, want %s", body, want)
	}
	var n int
	if err := db.QueryRow(`SELECT count(*) FROM page_annotations WHERE page = 'p2'`).Scan(&n); err != nil || n != 0 {
		t.Errorf("p2 rows = %d (%v), want 0", n, err)
	}
}
