package storage

import (
	"encoding/json"
	"path/filepath"
	"reflect"
	"testing"
)

// プロジェクト情報のブックのうち、用語集のページ（隠しページも、バインダの中も数える）の無い物にだけ、隠しページで 1 枚を、
// プロジェクトの管理者ノートのすぐ後ろ（無ければ先頭）に足し、ブックの版を上げる
func TestProjectGlossariesAreAdded(t *testing.T) {
	sqliteOnly(t)
	path := filepath.Join(t.TempDir(), "data.db")
	info := "library-backyard-" + projectInfoYard
	book := func(id string) string {
		return `{"kind":"book","id":"` + id + `","workKey":{"subject":"@matomezu/taskboard:project","id":"j` + id + `"}}`
	}
	beforeMigration(t, path, 70,
		`INSERT INTO settings (user, body, updated_at) VALUES ('me', '{"@matomezu/base:lang":"matomezu:ja"}', 'x')`,
		`INSERT INTO folders (id, body, version, updated_at) VALUES
			('`+info+`', '{"folderRole":"backyard","id":"`+info+`","backyard":"`+projectInfoYard+`","lineup":[`+book("b1")+`,`+book("b2")+`,`+book("b3")+`,`+book("b4")+`]}', 1, 'x'),
			('b1', '{"id":"b1","title":"一","folderRole":"book","lineup":[{"kind":"page","id":"n1"},{"kind":"page","id":"r1"}]}', 1, 'x'),
			('b2', '{"id":"b2","title":"二","folderRole":"book","lineup":[{"kind":"page","id":"n2"},{"kind":"page","id":"g2"}]}', 1, 'x'),
			('b3', '{"id":"b3","title":"三","folderRole":"book","lineup":[{"kind":"binder","id":"d3"}]}', 1, 'x'),
			('d3', '{"id":"d3","title":"束","folderRole":"binder","pageType":"`+projectGlossaryType+`","lineup":[{"kind":"page","id":"g3"}]}', 1, 'x'),
			('b4', '{"id":"b4","title":"四","folderRole":"book","lineup":[{"kind":"page","id":"r4"}]}', 1, 'x')`,
		`INSERT INTO pages (id, body, version, updated_at) VALUES
			('n1', '{"kind":"page","id":"n1","type":"`+workroomNoteType+`","title":"管理者ノート","which":"project-admin"}', 1, 'x'),
			('r1', '{"kind":"page","id":"r1","type":"@matomezu/taskboard:release-notes","title":"リリースノート"}', 1, 'x'),
			('n2', '{"kind":"page","id":"n2","type":"`+workroomNoteType+`","title":"管理者ノート","which":"project-admin"}', 1, 'x'),
			('g2', '{"kind":"page","id":"g2","type":"`+projectGlossaryType+`","title":"用語集","hidden":true}', 1, 'x'),
			('g3', '{"kind":"page","id":"g3","type":"`+projectGlossaryType+`","title":"用語集"}', 1, 'x'),
			('r4', '{"kind":"page","id":"r4","type":"@matomezu/taskboard:release-notes","title":"リリースノート"}', 1, 'x')`,
		`INSERT INTO entries (id, folder) VALUES ('b1', '`+info+`'), ('b2', '`+info+`'), ('b3', '`+info+`'), ('b4', '`+info+`'),
			('n1', 'b1'), ('r1', 'b1'), ('n2', 'b2'), ('g2', 'b2'), ('d3', 'b3'), ('g3', 'd3'), ('r4', 'b4')`,
	)
	db := open(t, path).(*sqlStorage).db.DB
	lineup := func(id string) (ids []string, version int) {
		var body string
		if err := db.QueryRow(`SELECT body, version FROM folders WHERE id = ?`, id).Scan(&body, &version); err != nil {
			t.Fatalf("folder %s: %v", id, err)
		}
		var b struct{ Lineup []struct{ ID string } }
		if err := json.Unmarshal([]byte(body), &b); err != nil {
			t.Fatal(err)
		}
		for _, e := range b.Lineup {
			ids = append(ids, e.ID)
		}
		return ids, version
	}
	glossary := func(id string) map[string]any {
		var body, folder string
		if err := db.QueryRow(`SELECT p.body, e.folder FROM pages p JOIN entries e ON e.id = p.id WHERE p.id = ?`, id).Scan(&body, &folder); err != nil {
			t.Fatalf("page %s: %v", id, err)
		}
		var p map[string]any
		if err := json.Unmarshal([]byte(body), &p); err != nil {
			t.Fatal(err)
		}
		if p["id"] != id {
			t.Fatalf("page %s has id %v", id, p["id"])
		}
		delete(p, "id")
		return p
	}
	// 新しいプロジェクトに、エンジン（taskboard のフォローステップの pageAddedTo と、生まれながら隠す仲介）が作るページと同じ形
	// （test/plugins/project-glossary/glossary.test.ts が、エンジンの側で同じ形を確かめる）
	want := map[string]any{"kind": "page", "type": projectGlossaryType, "title": "プロジェクト用語集",
		"paper": "@matomezu/base:a4", "orientation": "portrait", "hidden": true}
	ids, version := lineup("b1")
	if len(ids) != 3 || ids[0] != "n1" || ids[2] != "r1" || version != 2 {
		t.Fatalf("b1 = %v (version %d), want n1, the glossary, r1", ids, version)
	}
	if got := glossary(ids[1]); !reflect.DeepEqual(got, want) {
		t.Fatalf("added page = %v, want %v", got, want)
	}
	ids, version = lineup("b4")
	if len(ids) != 2 || ids[1] != "r4" || version != 2 {
		t.Fatalf("b4 = %v (version %d), want the glossary at the head", ids, version)
	}
	glossary(ids[0])
	for _, id := range []string{"b2", "b3"} {
		if _, version := lineup(id); version != 1 {
			t.Fatalf("%s was changed though it holds a glossary", id)
		}
	}
}
