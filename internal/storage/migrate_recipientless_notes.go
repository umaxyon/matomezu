package storage

import (
	"database/sql"
	"encoding/json"
)

// recipientlessKinds は、送り先（props の workroom）を持つようになった base のアノテーションの種類（伝言とマーク）
var recipientlessKinds = map[string]bool{"@matomezu/base:note": true, "@matomezu/base:mark": true}

// dropRecipientlessAnnotations は、送り先のワークルームを持たない伝言とマークを、ページごとのアノテーションの並びから外す（並びが空になったページの行は消す）。
// 送り先を選んで付けるようになる前の物で、どの AI に送るかが分からないため
func dropRecipientlessAnnotations(tx *sql.Tx) error {
	rows, err := tx.Query(`SELECT page, body FROM page_annotations`)
	if err != nil {
		return err
	}
	type page struct{ id, body string }
	var pages []page
	for rows.Next() {
		var p page
		if err := rows.Scan(&p.id, &p.body); err != nil {
			_ = rows.Close()
			return err
		}
		pages = append(pages, p)
	}
	if err := rows.Close(); err != nil {
		return err
	}
	for _, p := range pages {
		var list []json.RawMessage
		if json.Unmarshal([]byte(p.body), &list) != nil {
			continue
		}
		kept := make([]json.RawMessage, 0, len(list))
		for _, a := range list {
			var head struct {
				Annotation string `json:"annotation"`
				Props      struct {
					Workroom *string `json:"workroom"`
				} `json:"props"`
			}
			if json.Unmarshal(a, &head) == nil && recipientlessKinds[head.Annotation] && head.Props.Workroom == nil {
				continue
			}
			kept = append(kept, a)
		}
		if len(kept) == len(list) {
			continue
		}
		if len(kept) == 0 {
			if _, err := tx.Exec(`DELETE FROM page_annotations WHERE page = ?`, p.id); err != nil {
				return err
			}
			continue
		}
		body, err := json.Marshal(kept)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE page_annotations SET body = ? WHERE page = ?`, string(body), p.id); err != nil {
			return err
		}
	}
	return nil
}
