package storage

import (
	"database/sql"
	"encoding/json"
	"fmt"
)

const (
	adminMarkKind   = "@matomezu/base:admin-mark"
	adminBookYard   = "@matomezu/base:admin-book"
	projectInfoYard = "@matomezu/taskboard:project-info"
)

// addAdminNotes は、管理者の印が在れば、バックヤード admin-book に、管理者ノートのページだけのブック（workKey は管理者の印）を作り、
// プロジェクトごとに、バックヤード project-info のブック（workKey はそのプロジェクト）の先頭に、無いプロジェクトの管理者ノートのページを足す
// （ブックが無ければ、プロジェクトの名前でそのページだけのブックを作る）。web/src の base の FOLLOW_ADMIN_BOOK と taskboard の FOLLOW_PROJECT_INFO が作る物と同じ。
// バックヤードの行が無ければ空の行を作る。名前は利用者の設定の言語（日本語でなければ英語）。変えたブックとバックヤードの行は版を 1 上げる
func addAdminNotes(tx *sql.Tx) error {
	folders, err := folderBodies(tx)
	if err != nil {
		return err
	}
	pages, err := pageBodies(tx)
	if err != nil {
		return err
	}
	var lang string
	if err := tx.QueryRow(`SELECT COALESCE(json_extract(body, '$."@matomezu/base:lang"'), '') FROM settings ORDER BY user LIMIT 1`).Scan(&lang); err != nil && err != sql.ErrNoRows {
		return err
	}
	ja := lang == "matomezu:ja"
	pick := func(en, jp string) string {
		if ja {
			return jp
		}
		return en
	}
	noteTitle := pick("Administrator's note", "管理者ノート")
	marked := false
	if err := readBodies(tx, adminMarkKind, func(id string, _ []byte) { marked = marked || id == "admin" }); err != nil {
		return err
	}
	if marked {
		y := yardOf(folders, adminBookYard)
		if err := y.noteIn(tx, folders, pages, workKeyOf(adminMarkKind, "admin"), pick("Administrator", "管理者"), "admin", noteTitle); err != nil {
			return err
		}
		if err := y.save(tx, folders); err != nil {
			return err
		}
	}
	type project struct{ id, name string }
	var projects []project
	if err := readBodies(tx, projectKind, func(id string, body []byte) {
		var p struct {
			Name string `json:"name"`
		}
		if json.Unmarshal(body, &p) == nil && p.Name != "" {
			projects = append(projects, project{id, p.Name})
		}
	}); err != nil {
		return err
	}
	if len(projects) == 0 {
		return nil
	}
	y := yardOf(folders, projectInfoYard)
	for _, p := range projects {
		if err := y.noteIn(tx, folders, pages, workKeyOf(projectKind, p.id), p.name, "project-admin", noteTitle); err != nil {
			return err
		}
	}
	return y.save(tx, folders)
}

// noteYard は、移しの間のバックヤード 1 つ: 行の id と本文（無ければ nil）と、並び、変えたか
type noteYard struct {
	id      string
	body    json.RawMessage
	lineup  []json.RawMessage
	changed bool
}

func workKeyOf(subject, id string) json.RawMessage {
	return marshal(map[string]string{"subject": subject, "id": id})
}

// yardOf は、印 mark のバックヤード（行が無ければ、空の並びで、保存のときに作る）
func yardOf(folders map[string]json.RawMessage, mark string) *noteYard {
	y := &noteYard{id: "library-backyard-" + mark}
	if body, ok := folders[y.id]; ok {
		y.body = body
		var b struct {
			Lineup []json.RawMessage `json:"lineup"`
		}
		if json.Unmarshal(body, &b) == nil {
			y.lineup = b.Lineup
		}
	}
	return y
}

// bookOf は、並びの中の、workKey が key のブックの id（無ければ空）
func (y *noteYard) bookOf(key json.RawMessage) string {
	var want struct{ Subject, ID string }
	_ = json.Unmarshal(key, &want)
	for _, ref := range y.lineup {
		var e struct {
			Kind    string                        `json:"kind"`
			ID      string                        `json:"id"`
			WorkKey *struct{ Subject, ID string } `json:"workKey"`
		}
		if json.Unmarshal(ref, &e) == nil && e.Kind == "book" && e.WorkKey != nil && *e.WorkKey == want {
			return e.ID
		}
	}
	return ""
}

// noteIn は、workKey が key のブックの先頭に、区分 which のノートのページが無ければ名前 noteTitle で足す（ブックが無ければ、名前 title でそのページだけのブックを作る）
func (y *noteYard) noteIn(tx *sql.Tx, folders, pages map[string]json.RawMessage, key json.RawMessage, title, which, noteTitle string) error {
	at := now()
	book := y.bookOf(key)
	var lineup []json.RawMessage
	if book != "" {
		var b struct {
			Lineup []json.RawMessage `json:"lineup"`
		}
		if json.Unmarshal(folders[book], &b) != nil {
			return nil
		}
		lineup = b.Lineup
		for _, ref := range lineup {
			var e struct{ Kind, ID string }
			if json.Unmarshal(ref, &e) != nil || e.Kind != "page" {
				continue
			}
			var p struct{ Type, Which string }
			if json.Unmarshal(pages[e.ID], &p) == nil && p.Type == workroomNoteType && p.Which == which {
				return nil
			}
		}
	}
	had := book != ""
	if !had {
		book = newUUID()
	}
	id := newUUID()
	page := marshal(map[string]string{"kind": "page", "id": id, "type": workroomNoteType, "title": noteTitle,
		"paper": "@matomezu/base:a4", "orientation": "portrait", "which": which})
	if _, err := tx.Exec(`INSERT INTO pages (id, body, version, updated_at) VALUES (?, ?, 1, ?)`, id, string(page), at); err != nil {
		return err
	}
	if _, err := tx.Exec(`INSERT INTO entries (id, folder) VALUES (?, ?)`, id, book); err != nil {
		return err
	}
	next := marshal(append([]json.RawMessage{refOf("page", id)}, lineup...))
	if had {
		body, ok := withField(folders[book], "lineup", next)
		if !ok {
			return fmt.Errorf("the book %s could not be rewritten", book)
		}
		folders[book] = body
		_, err := tx.Exec(`UPDATE folders SET body = ?, version = version + 1, updated_at = ? WHERE id = ?`, string(body), at, book)
		return err
	}
	body := fmt.Sprintf(`{"id":%s,"title":%s,"folderRole":"book","lineup":%s}`, jsonString(book), jsonString(title), next)
	folders[book] = json.RawMessage(body)
	if _, err := tx.Exec(`INSERT INTO folders (id, body, version, updated_at) VALUES (?, ?, 1, ?)`, book, body, at); err != nil {
		return err
	}
	if _, err := tx.Exec(`INSERT INTO entries (id, folder) VALUES (?, ?)`, book, y.id); err != nil {
		return err
	}
	y.lineup = append(y.lineup, json.RawMessage(fmt.Sprintf(`{"kind":"book","id":%s,"workKey":%s}`, jsonString(book), key)))
	y.changed = true
	return nil
}

// save は、並びを変えたバックヤードの行を書く（行が無ければ作る）
func (y *noteYard) save(tx *sql.Tx, folders map[string]json.RawMessage) error {
	if !y.changed {
		return nil
	}
	refs := marshal(y.lineup)
	at := now()
	if y.body == nil {
		mark := y.id[len("library-backyard-"):]
		body := fmt.Sprintf(`{"folderRole":"backyard","id":%s,"backyard":%s,"lineup":%s}`, jsonString(y.id), jsonString(mark), refs)
		folders[y.id] = json.RawMessage(body)
		_, err := tx.Exec(`INSERT INTO folders (id, body, version, updated_at) VALUES (?, ?, 1, ?)`, y.id, body, at)
		return err
	}
	body, ok := withField(y.body, "lineup", refs)
	if !ok {
		return fmt.Errorf("the backyard %s could not be rewritten", y.id)
	}
	folders[y.id] = body
	_, err := tx.Exec(`UPDATE folders SET body = ?, version = version + 1, updated_at = ? WHERE id = ?`, string(body), at, y.id)
	return err
}
