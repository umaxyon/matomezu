package storage

import (
	"path/filepath"
	"testing"
)

// ページとレコードの伝言に removeOnRead: false を足す（キーの並びは変えない）。もう持つ伝言と、伝言でないアノテーションは変えない
func TestNoteRemoveOnReadIsAdded(t *testing.T) {
	sqliteOnly(t)
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 61,
		`INSERT INTO page_annotations (page, body, updated_at) VALUES
			('p1', '[{"id":"n1","annotation":"@matomezu/base:note","anchors":["a"],"props":{"workroom":"w","text":"x","bubble":true,"addedAt":"t"}},{"id":"m1","annotation":"@matomezu/base:mark","anchors":["a"],"props":{"workroom":"w","addedAt":"t"}}]', 'x'),
			('p2', '[{"id":"n2","annotation":"@matomezu/base:note","anchors":["a"],"props":{"removeOnRead":true}}]', 'x')`,
		`INSERT INTO record_annotations (subject, id, body, updated_at) VALUES
			('@matomezu/taskboard:ticket', 't1', '[{"id":"n3","annotation":"@matomezu/base:note","anchors":["a"],"props":{"text":"y"}}]', 'x')`,
	)
	db := open(t, path).(*sqlStorage).db.DB
	want := map[string]string{
		`SELECT body FROM page_annotations WHERE page = 'p1'`: `[{"id":"n1","annotation":"@matomezu/base:note","anchors":["a"],"props":{"workroom":"w","text":"x","bubble":true,"addedAt":"t","removeOnRead":false}},{"id":"m1","annotation":"@matomezu/base:mark","anchors":["a"],"props":{"workroom":"w","addedAt":"t"}}]`,
		`SELECT body FROM page_annotations WHERE page = 'p2'`: `[{"id":"n2","annotation":"@matomezu/base:note","anchors":["a"],"props":{"removeOnRead":true}}]`,
		`SELECT body FROM record_annotations WHERE id = 't1'`: `[{"id":"n3","annotation":"@matomezu/base:note","anchors":["a"],"props":{"text":"y","removeOnRead":false}}]`,
	}
	for q, w := range want {
		var b string
		if err := db.QueryRow(q).Scan(&b); err != nil {
			t.Fatal(err)
		}
		if b != w {
			t.Errorf("%s: got %s, want %s", q, b, w)
		}
	}
}
