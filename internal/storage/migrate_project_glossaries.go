package storage

import (
	"database/sql"
	"encoding/json"
	"fmt"
)

const projectGlossaryType = "@matomezu/project-glossary:project-glossary"

// addProjectGlossaries は、バックヤード project-info の各ブックに、プロジェクト用語集のページ（隠しページも数える。ブックの中のバインダの中も見る）が無ければ、
// 隠しページ（hidden）で 1 枚を、プロジェクトの管理者ノートのすぐ後ろ（無ければ先頭）に足す。web/src の taskboard の FOLLOW_PROJECT_INFO が新しいプロジェクトに作る物と同じ形と所。
// 名前は利用者の設定の言語（日本語でなければ英語）。変えたブックは版を 1 上げる
func addProjectGlossaries(tx *sql.Tx) error {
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
	title := "Project glossary"
	if lang == "matomezu:ja" {
		title = "プロジェクト用語集"
	}
	y := yardOf(folders, projectInfoYard)
	for _, ref := range y.lineup {
		var e struct{ Kind, ID string }
		if json.Unmarshal(ref, &e) != nil || e.Kind != "book" {
			continue
		}
		if err := glossaryIn(tx, folders, pages, e.ID, title); err != nil {
			return err
		}
	}
	return nil
}

type lineupRef struct{ Kind, ID string }

func lineupOf(body json.RawMessage) ([]json.RawMessage, bool) {
	var b struct {
		Lineup []json.RawMessage `json:"lineup"`
	}
	if json.Unmarshal(body, &b) != nil {
		return nil, false
	}
	return b.Lineup, true
}

// pageTypeIn は、ページの行の本文 body のタイプと区分 which
func pageTypeIn(body json.RawMessage) (typ, which string) {
	var p struct{ Type, Which string }
	_ = json.Unmarshal(body, &p)
	return p.Type, p.Which
}

// holdsGlossary は、並び lineup（とその中のバインダの並び）に、プロジェクト用語集のページが在るか
func holdsGlossary(folders, pages map[string]json.RawMessage, lineup []json.RawMessage) bool {
	for _, ref := range lineup {
		var e lineupRef
		if json.Unmarshal(ref, &e) != nil {
			continue
		}
		switch e.Kind {
		case "page":
			if typ, _ := pageTypeIn(pages[e.ID]); typ == projectGlossaryType {
				return true
			}
		case "binder":
			if inner, ok := lineupOf(folders[e.ID]); ok && holdsGlossary(folders, pages, inner) {
				return true
			}
		}
	}
	return false
}

// glossaryIn は、ブック book に用語集のページが無ければ、名前 title の隠しページで足す
func glossaryIn(tx *sql.Tx, folders, pages map[string]json.RawMessage, book, title string) error {
	lineup, ok := lineupOf(folders[book])
	if !ok || holdsGlossary(folders, pages, lineup) {
		return nil
	}
	at := 0
	for i, ref := range lineup {
		var e lineupRef
		if json.Unmarshal(ref, &e) != nil || e.Kind != "page" {
			continue
		}
		if typ, which := pageTypeIn(pages[e.ID]); typ == workroomNoteType && which == "project-admin" {
			at = i + 1
			break
		}
	}
	id := newUUID()
	page := marshal(map[string]any{"kind": "page", "id": id, "type": projectGlossaryType, "title": title,
		"paper": "@matomezu/base:a4", "orientation": "portrait", "hidden": true})
	stamp := now()
	if _, err := tx.Exec(`INSERT INTO pages (id, body, version, updated_at) VALUES (?, ?, 1, ?)`, id, string(page), stamp); err != nil {
		return err
	}
	if _, err := tx.Exec(`INSERT INTO entries (id, folder) VALUES (?, ?)`, id, book); err != nil {
		return err
	}
	pages[id] = page
	next := make([]json.RawMessage, 0, len(lineup)+1)
	next = append(append(append(next, lineup[:at]...), refOf("page", id)), lineup[at:]...)
	body, ok := withField(folders[book], "lineup", marshal(next))
	if !ok {
		return fmt.Errorf("the book %s could not be rewritten", book)
	}
	folders[book] = body
	_, err := tx.Exec(`UPDATE folders SET body = ?, version = version + 1, updated_at = ? WHERE id = ?`, string(body), stamp, book)
	return err
}
