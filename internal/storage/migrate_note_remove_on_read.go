package storage

import (
	"database/sql"
	"encoding/json"
)

// addNoteRemoveOnRead は、ページとレコードのアノテーションの並びの伝言に、読んだら消すか（props の removeOnRead）を足す。
// 足す前に付けた伝言は、読まれても残り伝言期限で消えていたので、false にする
func addNoteRemoveOnRead(tx *sql.Tx) error {
	if err := fillNoteRemoveOnRead(tx, `SELECT page, body FROM page_annotations`, `UPDATE page_annotations SET body = ? WHERE page = ?`); err != nil {
		return err
	}
	return fillNoteRemoveOnRead(tx, `SELECT subject || char(0) || id, body FROM record_annotations`,
		`UPDATE record_annotations SET body = ? WHERE subject || char(0) || id = ?`)
}

// fillNoteRemoveOnRead は、query が返す行（鍵と並び）の伝言のうち removeOnRead を持たない物に false を足し、変えた並びを update（並びと鍵）で書く
func fillNoteRemoveOnRead(tx *sql.Tx, query, update string) error {
	rows, err := tx.Query(query)
	if err != nil {
		return err
	}
	type row struct{ key, body string }
	var all []row
	for rows.Next() {
		var r row
		if err := rows.Scan(&r.key, &r.body); err != nil {
			_ = rows.Close()
			return err
		}
		all = append(all, r)
	}
	if err := rows.Close(); err != nil {
		return err
	}
	for _, r := range all {
		var list []map[string]json.RawMessage
		if json.Unmarshal([]byte(r.body), &list) != nil {
			continue
		}
		changed := false
		for _, a := range list {
			var kind string
			if json.Unmarshal(a["annotation"], &kind) != nil || kind != "@matomezu/base:note" {
				continue
			}
			var props map[string]json.RawMessage
			if json.Unmarshal(a["props"], &props) != nil {
				continue
			}
			if _, ok := props["removeOnRead"]; ok {
				continue
			}
			props["removeOnRead"] = json.RawMessage(`false`)
			body, err := json.Marshal(props)
			if err != nil {
				return err
			}
			a["props"] = body
			changed = true
		}
		if !changed {
			continue
		}
		body, err := json.Marshal(list)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(update, string(body), r.key); err != nil {
			return err
		}
	}
	return nil
}
