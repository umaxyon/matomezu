package storage

import (
	"database/sql"
	"encoding/json"
	"fmt"
)

const workroomNoteType = "@matomezu/workroom-note:workroom-note"

// workroomNotes は、ワークルーム自身のワーカーブックにいつも置くノートのページ（ページのフィールド which の値と、利用者の言語ごとの名前。並びの順）。
// web/src/plugins/page-types/workroom-note の workroomPages と同じ
var workroomNotes = []struct {
	which  string
	en, ja string
}{
	{"workroom", "Workroom note", "ワークルームノート"},
	{"operations", "Operations note", "運用ノート"},
}

// addWorkroomNotes は、ワークルーム自身のワーカーブック（バックヤード tickets-history の中の、workKey がそのワークルームのブック）の先頭に、
// 無いノートのページ（ワークルームノート・運用ノート）を足す。ブックが無ければ、ワークルームの名前でノートのページだけのブックを作って、バックヤードの最後に置く。
// ページの名前は利用者の設定の言語（日本語でなければ英語）。在るノートのページと、ほかのページは変えない。変えたブックとバックヤードの行は版を 1 上げる
func addWorkroomNotes(tx *sql.Tx) error {
	folders, err := folderBodies(tx)
	if err != nil {
		return err
	}
	pages, err := pageBodies(tx)
	if err != nil {
		return err
	}
	yardID := "library-backyard-" + ticketsHistory
	yardBody, ok := folders[yardID]
	if !ok {
		return nil
	}
	var yard struct {
		Lineup []json.RawMessage `json:"lineup"`
	}
	if json.Unmarshal(yardBody, &yard) != nil {
		return fmt.Errorf("the backyard %s could not be read", yardID)
	}
	books := map[string]string{}
	for _, ref := range yard.Lineup {
		var e struct {
			Kind    string `json:"kind"`
			ID      string `json:"id"`
			WorkKey *struct {
				Subject string `json:"subject"`
				ID      string `json:"id"`
			} `json:"workKey"`
		}
		if json.Unmarshal(ref, &e) == nil && e.Kind == "book" && e.WorkKey != nil && e.WorkKey.Subject == workroomKind {
			books[e.WorkKey.ID] = e.ID
		}
	}
	var lang string
	if err := tx.QueryRow(`SELECT COALESCE(json_extract(body, '$."@matomezu/base:lang"'), '') FROM settings ORDER BY user LIMIT 1`).Scan(&lang); err != nil && err != sql.ErrNoRows {
		return err
	}
	ja := lang == "matomezu:ja"
	type room struct{ id, name string }
	var rooms []room
	if err := readBodies(tx, workroomKind, func(id string, body []byte) {
		var w struct {
			Name string `json:"name"`
		}
		if json.Unmarshal(body, &w) == nil && w.Name != "" {
			rooms = append(rooms, room{id, w.Name})
		}
	}); err != nil {
		return err
	}
	at := now()
	yardChanged := false
	for _, r := range rooms {
		book, had := books[r.id]
		var lineup []json.RawMessage
		if had {
			var b struct {
				Lineup []json.RawMessage `json:"lineup"`
			}
			if json.Unmarshal(folders[book], &b) != nil {
				continue
			}
			lineup = b.Lineup
		} else {
			book = newUUID()
		}
		have := map[string]bool{}
		for _, ref := range lineup {
			var e struct{ Kind, ID string }
			if json.Unmarshal(ref, &e) != nil || e.Kind != "page" {
				continue
			}
			var p struct{ Type, Which string }
			if json.Unmarshal(pages[e.ID], &p) == nil && p.Type == workroomNoteType {
				have[p.Which] = true
			}
		}
		var added []json.RawMessage
		for _, n := range workroomNotes {
			if have[n.which] {
				continue
			}
			id := newUUID()
			title := n.en
			if ja {
				title = n.ja
			}
			page, err := json.Marshal(map[string]string{"kind": "page", "id": id, "type": workroomNoteType, "title": title,
				"paper": "@matomezu/base:a4", "orientation": "portrait", "which": n.which})
			if err != nil {
				return err
			}
			if _, err := tx.Exec(`INSERT INTO pages (id, body, version, updated_at) VALUES (?, ?, 1, ?)`, id, string(page), at); err != nil {
				return err
			}
			if _, err := tx.Exec(`INSERT INTO entries (id, folder) VALUES (?, ?)`, id, book); err != nil {
				return err
			}
			added = append(added, refOf("page", id))
		}
		if len(added) == 0 {
			continue
		}
		next, err := json.Marshal(append(added, lineup...))
		if err != nil {
			return err
		}
		if had {
			body, ok := withField(folders[book], "lineup", next)
			if !ok {
				return fmt.Errorf("the book %s could not be rewritten", book)
			}
			if _, err := tx.Exec(`UPDATE folders SET body = ?, version = version + 1, updated_at = ? WHERE id = ?`, string(body), at, book); err != nil {
				return err
			}
			continue
		}
		body := fmt.Sprintf(`{"id":%s,"title":%s,"folderRole":"book","lineup":%s}`, jsonString(book), jsonString(r.name), next)
		if _, err := tx.Exec(`INSERT INTO folders (id, body, version, updated_at) VALUES (?, ?, 1, ?)`, book, body, at); err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT INTO entries (id, folder) VALUES (?, ?)`, book, yardID); err != nil {
			return err
		}
		yard.Lineup = append(yard.Lineup, json.RawMessage(fmt.Sprintf(`{"kind":"book","id":%s,"workKey":{"subject":%s,"id":%s}}`,
			jsonString(book), jsonString(workroomKind), jsonString(r.id))))
		books[r.id] = book
		yardChanged = true
	}
	if !yardChanged {
		return nil
	}
	refs, err := json.Marshal(yard.Lineup)
	if err != nil {
		return err
	}
	body, ok := withField(yardBody, "lineup", refs)
	if !ok {
		return fmt.Errorf("the backyard %s could not be rewritten", yardID)
	}
	_, err = tx.Exec(`UPDATE folders SET body = ?, version = version + 1, updated_at = ? WHERE id = ?`, string(body), at, yardID)
	return err
}
