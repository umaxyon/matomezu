package storage

import (
	"path/filepath"
	"testing"
)

// ワーカーブックを置くバックヤードの id を、行・中のブックの置き場所・本文の中の丸ごと同じ値で変え、本文を変えたフォルダの版を 1 上げる。
// 読めない物のフォルダが覚えている在った所も変え、文の中の id と、ほかのバックヤードは変えない
func TestWorkerBooksYardIsRenamed(t *testing.T) {
	path := filepath.Join(t.TempDir(), "data.db")
	const was, now = "@matomezu/base:tickets-history", "@matomezu/base:worker-books"
	const row, admin = "library-backyard-", "@matomezu/base:admin-book"
	beforeMigration(t, path, 80,
		`INSERT OR REPLACE INTO folders VALUES
			('`+row+was+`', '{"folderRole":"backyard","id":"`+row+was+`","backyard":"`+was+`","lineup":[{"kind":"book","id":"b1","workKey":{"subject":"s","id":"k"}}]}', 7, 'x'),
			('`+row+admin+`', '{"folderRole":"backyard","id":"`+row+admin+`","backyard":"`+admin+`","lineup":[]}', 2, 'x'),
			('library-unreadable', '{"folderRole":"unreadable","id":"library-unreadable","lineup":[{"entry":{"kind":"book","id":"b2","workKey":{"subject":"s","id":"l"}},"from":["`+row+was+`"]}]}', 3, 'x'),
			('b1', '{"id":"b1","title":"\"`+was+`\" と \"`+was+`","folderRole":"book","lineup":[]}', 4, 'x')`,
		`INSERT INTO entries (id, folder) VALUES ('b1', '`+row+was+`'), ('b2', 'library-unreadable')`,
		`INSERT OR REPLACE INTO ai_edit_tickets (id, body, updated_at) VALUES (1, '[{"act":"a","unseen":["`+row+was+`","b1"]}]', 'x')`,
	)
	db := open(t, path).(*sqlStorage).db.DB
	for _, c := range []struct {
		id, body string
		version  int
	}{
		{row + now, `{"folderRole":"backyard","id":"` + row + now + `","backyard":"` + now + `","lineup":[{"kind":"book","id":"b1","workKey":{"subject":"s","id":"k"}}]}`, 8},
		{row + admin, `{"folderRole":"backyard","id":"` + row + admin + `","backyard":"` + admin + `","lineup":[]}`, 2},
		{"library-unreadable", `{"folderRole":"unreadable","id":"library-unreadable","lineup":[{"entry":{"kind":"book","id":"b2","workKey":{"subject":"s","id":"l"}},"from":["` + row + now + `"]}]}`, 4},
		{"b1", `{"id":"b1","title":"\"` + was + `\" と \"` + was + `","folderRole":"book","lineup":[]}`, 4},
	} {
		var body string
		var version int
		if err := db.QueryRow(`SELECT body, version FROM folders WHERE id = ?`, c.id).Scan(&body, &version); err != nil {
			t.Errorf("%s: %v", c.id, err)
		} else if body != c.body || version != c.version {
			t.Errorf("%s: %s (version %d), want %s (version %d)", c.id, body, version, c.body, c.version)
		}
	}
	var n int
	if err := db.QueryRow(`SELECT count(*) FROM folders WHERE id = ?`, row+was).Scan(&n); err != nil || n != 0 {
		t.Errorf("the old row is kept: %d %v", n, err)
	}
	var folder, ticket string
	if err := db.QueryRow(`SELECT folder FROM entries WHERE id = 'b1'`).Scan(&folder); err != nil || folder != row+now {
		t.Errorf("b1 is in %s %v", folder, err)
	}
	if err := db.QueryRow(`SELECT body FROM ai_edit_tickets WHERE id = 1`).Scan(&ticket); err != nil || ticket != `[{"act":"a","unseen":["`+row+now+`","b1"]}]` {
		t.Errorf("ai edit ticket: %s %v", ticket, err)
	}
}
