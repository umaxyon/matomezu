package storage

import (
	"bytes"
	"database/sql"
	"encoding/json"
)

// addNoteRemoveOnRead は、ページとレコードのアノテーションの並びの伝言に、読んだら消すか（props の removeOnRead）を false で足す（読まれても残り、伝言期限で消える）
func addNoteRemoveOnRead(tx *sql.Tx) error {
	if err := fillNoteRemoveOnRead(tx, `SELECT page, body FROM page_annotations`, `UPDATE page_annotations SET body = ? WHERE page = ?`); err != nil {
		return err
	}
	return fillNoteRemoveOnRead(tx, `SELECT subject || char(0) || id, body FROM record_annotations`,
		`UPDATE record_annotations SET body = ? WHERE subject || char(0) || id = ?`)
}

// fillNoteRemoveOnRead は、query が返す行（鍵と並び）の伝言のうち removeOnRead を持たない物に false を足し、変えた並びを update（並びと鍵）で書く。
// キーの並びは変えず、props の末尾に足す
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
		var list []json.RawMessage
		if json.Unmarshal([]byte(r.body), &list) != nil {
			continue
		}
		changed := false
		for i, a := range list {
			var head struct {
				Annotation string                     `json:"annotation"`
				Props      map[string]json.RawMessage `json:"props"`
			}
			if json.Unmarshal(a, &head) != nil || head.Annotation != "@matomezu/base:note" || head.Props == nil {
				continue
			}
			if _, ok := head.Props["removeOnRead"]; ok {
				continue
			}
			var fields map[string]json.RawMessage
			if json.Unmarshal(a, &fields) != nil {
				continue
			}
			props := bytes.TrimSpace(fields["props"])
			filled := append(bytes.TrimSuffix(bytes.Clone(props), []byte("}")), []byte(`,"removeOnRead":false}`)...)
			if len(head.Props) == 0 {
				filled = []byte(`{"removeOnRead":false}`)
			}
			list[i] = bytes.Replace(a, props, filled, 1)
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
