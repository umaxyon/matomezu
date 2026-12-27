package storage

import (
	"database/sql"
	"regexp"
)

// workerBooksYard は、ワーカーブックを置くバックヤードの、renameWorkerBooksYard が ticketsHistory から変えた先の id
const workerBooksYard = "@matomezu/base:worker-books"

// ticketsHistoryToken は、本文の JSON の中の、ticketsHistory の印か行の id と丸ごと同じ文字 1 つ（キーか値。前に区切りがあり、文の中の \" で囲んだ物は当たらない）
var ticketsHistoryToken = regexp.MustCompile(`([{\[,:\s])"(library-backyard-)?` + regexp.QuoteMeta(ticketsHistory) + `"`)

// renameWorkerBooksYard は、ワーカーブックを置くバックヤードの id を ticketsHistory から workerBooksYard に変える:
//   - 行の id（folders）と、中のブックの置き場所（entries）
//   - folders と ai_edit_tickets の本文の JSON の中の、印か行の id と丸ごと同じ文字（読めない物のフォルダが覚えている、在った所も）
//
// 文の中に混ざった id は変えない。folders は、変えた行の版を 1 上げる
func renameWorkerBooksYard(tx *sql.Tx) error {
	const row = "library-backyard-"
	if _, err := tx.Exec(`UPDATE entries SET folder = ? WHERE folder = ?`, row+workerBooksYard, row+ticketsHistory); err != nil {
		return err
	}
	if _, err := tx.Exec(`UPDATE folders SET id = ? WHERE id = ?`, row+workerBooksYard, row+ticketsHistory); err != nil {
		return err
	}
	for _, t := range []struct{ table, set string }{
		{"folders", `UPDATE folders SET body = ?, version = version + 1 WHERE rowid = ?`},
		{"ai_edit_tickets", `UPDATE ai_edit_tickets SET body = ? WHERE rowid = ?`},
	} {
		changed := map[int64]string{}
		rows, err := tx.Query(`SELECT rowid, body FROM `+t.table+` WHERE instr(body, ?) > 0`, ticketsHistory+`"`)
		if err != nil {
			return err
		}
		for rows.Next() {
			var id int64
			var body string
			if err := rows.Scan(&id, &body); err != nil {
				rows.Close()
				return err
			}
			if next := ticketsHistoryToken.ReplaceAllString(body, `${1}"${2}`+workerBooksYard+`"`); next != body {
				changed[id] = next
			}
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		for id, body := range changed {
			if _, err := tx.Exec(t.set, body, id); err != nil {
				return err
			}
		}
	}
	return nil
}
