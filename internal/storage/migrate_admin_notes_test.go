package storage

import (
	"encoding/json"
	"path/filepath"
	"testing"
)

// 管理者の印が在れば管理者のブックを作り、プロジェクトごとに、プロジェクト情報のブックの先頭にプロジェクトの管理者ノートを足す（ブックが無ければ作る）。
// 在るノートのページは足さず、バックヤードの行が無ければ作る
func TestAdminNotesAreAdded(t *testing.T) {
	sqliteOnly(t)
	path := filepath.Join(t.TempDir(), "data.db")
	info := "library-backyard-" + projectInfoYard
	beforeMigration(t, path, 68,
		`INSERT INTO records VALUES ('@matomezu/base:admin-mark', 'admin', '{"id":"admin","workroom":"r1"}', 1, 'x'),
			('@matomezu/taskboard:project', 'j1', '{"id":"j1","name":"一"}', 1, 'x'), ('@matomezu/taskboard:project', 'j2', '{"id":"j2","name":"二"}', 1, 'x'),
			('@matomezu/taskboard:project', 'j3', '{"id":"j3","name":"三"}', 1, 'x')`,
		`INSERT INTO settings (user, body, updated_at) VALUES ('me', '{"@matomezu/base:lang":"matomezu:ja"}', 'x')`,
		`INSERT INTO folders (id, body, version, updated_at) VALUES
			('`+info+`', '{"folderRole":"backyard","id":"`+info+`","backyard":"`+projectInfoYard+`","lineup":[{"kind":"book","id":"b1","workKey":{"subject":"@matomezu/taskboard:project","id":"j1"}},{"kind":"book","id":"b2","workKey":{"subject":"@matomezu/taskboard:project","id":"j2"}}]}', 1, 'x'),
			('b1', '{"id":"b1","title":"一","folderRole":"book","lineup":[{"kind":"page","id":"r1"}]}', 1, 'x'),
			('b2', '{"id":"b2","title":"二","folderRole":"book","lineup":[{"kind":"page","id":"n2"}]}', 1, 'x')`,
		`INSERT INTO pages (id, body, version, updated_at) VALUES
			('r1', '{"kind":"page","id":"r1","type":"@matomezu/release-notes:release-notes","title":"リリースノート"}', 1, 'x'),
			('n2', '{"kind":"page","id":"n2","type":"@matomezu/workroom-note:workroom-note","title":"管理者ノート","which":"project-admin"}', 1, 'x')`,
		`INSERT INTO entries (id, folder) VALUES ('b1', '`+info+`'), ('b2', '`+info+`'), ('r1', 'b1'), ('n2', 'b2')`,
	)
	db := open(t, path).(*sqlStorage).db.DB
	folder := func(id string) (title string, lineup []json.RawMessage, version int) {
		var body string
		if err := db.QueryRow(`SELECT body, version FROM folders WHERE id = ?`, id).Scan(&body, &version); err != nil {
			t.Fatalf("folder %s: %v", id, err)
		}
		var b struct {
			Title  string
			Lineup []json.RawMessage
		}
		if err := json.Unmarshal([]byte(body), &b); err != nil {
			t.Fatal(err)
		}
		return b.Title, b.Lineup, version
	}
	page := func(ref json.RawMessage) (id, which, title string) {
		var e struct{ ID string }
		_ = json.Unmarshal(ref, &e)
		var body string
		if err := db.QueryRow(`SELECT body FROM pages WHERE id = ?`, e.ID).Scan(&body); err != nil {
			t.Fatalf("page %s: %v", e.ID, err)
		}
		var p struct{ Which, Title string }
		_ = json.Unmarshal([]byte(body), &p)
		return e.ID, p.Which, p.Title
	}
	books := func(yard string) map[string]string {
		_, lineup, _ := folder(yard)
		out := map[string]string{}
		for _, r := range lineup {
			var e struct {
				ID      string
				WorkKey struct{ ID string }
			}
			_ = json.Unmarshal(r, &e)
			out[e.WorkKey.ID] = e.ID
		}
		return out
	}
	// b1 の先頭に足し、b2 は在るので変えない。j3 にはブックを作る
	// （あとの移し替え addProjectGlossaries が、どのブックにも管理者ノートの後ろに用語集のページを足し、版を 1 上げる）
	if _, lineup, v := folder("b1"); len(lineup) != 3 || v != 3 {
		t.Fatalf("b1 = %s (version %d)", lineup, v)
	} else if _, which, title := page(lineup[0]); which != "project-admin" || title != "管理者ノート" {
		t.Fatalf("b1's first page = %s %s", which, title)
	}
	if _, lineup, v := folder("b2"); len(lineup) != 2 || v != 2 {
		t.Fatalf("b2 = %s (version %d)", lineup, v)
	}
	infoBooks := books(info)
	if title, lineup, _ := folder(infoBooks["j3"]); len(infoBooks) != 3 || title != "三" || len(lineup) != 2 {
		t.Fatalf("j3's book = %s %s", title, lineup)
	}
	// 管理者のバックヤードの行を作り、管理者ノートだけのブックを置く
	admin := books("library-backyard-" + adminBookYard)
	title, lineup, _ := folder(admin["admin"])
	if len(admin) != 1 || title != "管理者" || len(lineup) != 1 {
		t.Fatalf("the administrator's book = %s %s", title, lineup)
	}
	if _, which, title := page(lineup[0]); which != "admin" || title != "管理者ノート" {
		t.Fatalf("the administrator's note = %s %s", which, title)
	}
	var parent string
	if err := db.QueryRow(`SELECT folder FROM entries WHERE id = ?`, admin["admin"]).Scan(&parent); err != nil || parent != "library-backyard-"+adminBookYard {
		t.Fatalf("the administrator's book is in %q (%v)", parent, err)
	}
}

// 管理者の印もプロジェクトも無ければ、何も足さない
func TestAdminNotesNeedTheMark(t *testing.T) {
	sqliteOnly(t)
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 68)
	db := open(t, path).(*sqlStorage).db.DB
	var n int
	if err := db.QueryRow(`SELECT COUNT(*) FROM folders WHERE id LIKE 'library-backyard-%'`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("backyards = %d (%v)", n, err)
	}
}
