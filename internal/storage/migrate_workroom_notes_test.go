package storage

import (
	"encoding/json"
	"path/filepath"
	"testing"
)

// ワークルーム自身のワーカーブックの先頭に、無いノートのページだけを利用者の言語の名前で足す。ブックが無いワークルームには、ノートのページだけのブックを作る。
// 在るノートのページ・チケットのブックは変えない
func TestWorkroomNotesAreAdded(t *testing.T) {
	sqliteOnly(t)
	path := filepath.Join(t.TempDir(), "data.db")
	yard := "library-backyard-@matomezu/base:tickets-history"
	beforeMigration(t, path, 62,
		`INSERT INTO records VALUES ('@matomezu/base:workroom', 'r1', '{"id":"r1","name":"r1"}', 1, 'x'), ('@matomezu/base:workroom', 'r2', '{"id":"r2","name":"r2"}', 1, 'x'),
			('@matomezu/base:workroom', 'r3', '{"id":"r3","name":"三"}', 1, 'x')`,
		`INSERT INTO settings (user, body, updated_at) VALUES ('me', '{"@matomezu/base:lang":"matomezu:ja"}', 'x')`,
		`INSERT INTO folders (id, body, version, updated_at) VALUES
			('`+yard+`', '{"folderRole":"backyard","id":"`+yard+`","backyard":"@matomezu/base:tickets-history","lineup":[{"kind":"book","id":"b1","workKey":{"subject":"@matomezu/base:workroom","id":"r1"}},{"kind":"book","id":"b2","workKey":{"subject":"@matomezu/base:workroom","id":"r2"}},{"kind":"book","id":"b3","workKey":{"subject":"@matomezu/taskboard:ticket","id":"t1"}}]}', 1, 'x'),
			('b1', '{"id":"b1","title":"r1","folderRole":"book","lineup":[{"kind":"page","id":"p1"}]}', 1, 'x'),
			('b2', '{"id":"b2","title":"r2","folderRole":"book","lineup":[{"kind":"page","id":"n1"}]}', 1, 'x'),
			('b3', '{"id":"b3","title":"M-0001","folderRole":"book","lineup":[{"kind":"page","id":"p3"}]}', 1, 'x')`,
		`INSERT INTO pages (id, body, version, updated_at) VALUES
			('p1', '{"kind":"page","id":"p1","type":"@matomezu/markdown:markdown","title":"a"}', 1, 'x'),
			('n1', '{"kind":"page","id":"n1","type":"@matomezu/workroom-note:workroom-note","title":"ワークルームノート","which":"workroom"}', 1, 'x'),
			('p3', '{"kind":"page","id":"p3","type":"@matomezu/markdown:markdown","title":"c"}', 1, 'x')`,
		`INSERT INTO entries (id, folder) VALUES ('b1', '`+yard+`'), ('b2', '`+yard+`'), ('b3', '`+yard+`'), ('p1', 'b1'), ('n1', 'b2'), ('p3', 'b3')`,
	)
	db := open(t, path).(*sqlStorage).db.DB
	lineupOf := func(book string) ([]string, int) {
		var body string
		var version int
		if err := db.QueryRow(`SELECT body, version FROM folders WHERE id = ?`, book).Scan(&body, &version); err != nil {
			t.Fatal(err)
		}
		var b struct{ Lineup []struct{ ID string } }
		if err := json.Unmarshal([]byte(body), &b); err != nil {
			t.Fatal(err)
		}
		ids := []string{}
		for _, e := range b.Lineup {
			ids = append(ids, e.ID)
		}
		return ids, version
	}
	note := func(id string) (title, which, folder string) {
		var body string
		if err := db.QueryRow(`SELECT p.body, e.folder FROM pages p JOIN entries e ON e.id = p.id WHERE p.id = ?`, id).Scan(&body, &folder); err != nil {
			t.Fatal(err)
		}
		var p struct{ Type, Title, Which, Paper string }
		if err := json.Unmarshal([]byte(body), &p); err != nil {
			t.Fatal(err)
		}
		if p.Type != workroomNoteType || p.Paper != "@matomezu/base:a4" {
			t.Errorf("%s: %s", id, body)
		}
		return p.Title, p.Which, folder
	}
	b1, v1 := lineupOf("b1")
	if len(b1) != 3 || b1[2] != "p1" || v1 != 2 {
		t.Fatalf("b1: %v (version %d)", b1, v1)
	}
	for i, want := range [][2]string{{"ワークルームノート", "workroom"}, {"運用ノート", "operations"}} {
		if title, which, folder := note(b1[i]); title != want[0] || which != want[1] || folder != "b1" {
			t.Errorf("b1[%d]: %s %s %s", i, title, which, folder)
		}
	}
	b2, _ := lineupOf("b2")
	if len(b2) != 2 || b2[1] != "n1" {
		t.Fatalf("b2: %v", b2)
	}
	if title, which, _ := note(b2[0]); title != "運用ノート" || which != "operations" {
		t.Errorf("b2[0]: %s %s", title, which)
	}
	yard = "library-backyard-" + workerBooksYard // 最後の形まで開くので、renameWorkerBooksYard のあとの id
	var yardBody string
	if err := db.QueryRow(`SELECT body FROM folders WHERE id = ?`, yard).Scan(&yardBody); err != nil {
		t.Fatal(err)
	}
	var y struct {
		Lineup []struct {
			ID      string
			WorkKey struct{ Subject, ID string }
		}
	}
	if err := json.Unmarshal([]byte(yardBody), &y); err != nil || len(y.Lineup) != 4 || y.Lineup[3].WorkKey.ID != "r3" {
		t.Fatalf("backyard: %s", yardBody)
	}
	b4 := y.Lineup[3].ID
	var title, folder string
	if err := db.QueryRow(`SELECT json_extract(f.body, '$.title'), e.folder FROM folders f JOIN entries e ON e.id = f.id WHERE f.id = ?`, b4).Scan(&title, &folder); err != nil || title != "三" || folder != yard {
		t.Errorf("made book: %s %s %v", title, folder, err)
	}
	if made, _ := lineupOf(b4); len(made) != 2 {
		t.Errorf("made book: %v", made)
	}
	if b3, v3 := lineupOf("b3"); len(b3) != 1 || v3 != 1 {
		t.Errorf("b3: %v (version %d)", b3, v3)
	}
}
