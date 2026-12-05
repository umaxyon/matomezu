package storage

import (
	"database/sql"
	"encoding/json"
	"maps"
	"slices"
)

// questionMailKind は、クエスチョン郵便の種類
const questionMailKind = "@matomezu/base:question-mail"

// receiptsHoldQuestionPages は、アンサー控えに、クエスチョン（バインダ）のページの写しを持たせ、答え中でないクエスチョンを消す:
//   - 控えの binder を外し、末尾に pages（そのバインダの並びの順の、在るページの本文をそのまま）を足す。バインダが無ければ pages は空。ほかのキーの順と値・版・書いた時刻は変えない
//   - 控えの在るバインダのうち、答え中（state が answering）のアンサーシートの無い物を消す: 入っていたフォルダの並びから外し（そのフォルダの版を 1 上げる）、
//     バインダとそのページの行・表 entries の行・ページのアノテーションを消し、そのバインダを指すアンサーシート（どの状態も）とそのアノテーションを消す
//   - 答え中のシートの在るバインダは残す
//   - 残さなかったバインダの控えの、クエスチョン郵便（props.sheet が控えの id）から行き先 to を外す（サブミットでクエスチョンと一緒に外すのと同じ）
func receiptsHoldQuestionPages(tx *sql.Tx) error {
	folders, err := folderBodies(tx)
	if err != nil {
		return err
	}
	pages, err := pageBodies(tx)
	if err != nil {
		return err
	}
	type rewrite struct {
		id   string
		body json.RawMessage
	}
	var receipts []rewrite
	asked := map[string]bool{}
	binderOf := map[string]string{} // 控えの id → そのバインダ
	if err := readBodies(tx, answerReceiptKind, func(id string, body []byte) {
		var head struct {
			Binder *string `json:"binder"`
		}
		if json.Unmarshal(body, &head) != nil || head.Binder == nil {
			return
		}
		binder := *head.Binder
		binderOf[id] = binder
		if binder != "" {
			asked[binder] = true
		}
		next, ok := withField(body, "binder", nil)
		if ok {
			next, ok = withField(next, "pages", joinArray(binderPages(folders[binder], pages)))
		}
		if ok {
			receipts = append(receipts, rewrite{id, next})
		}
	}); err != nil {
		return err
	}
	receiptTable, err := kindTable(tx, answerReceiptKind)
	if err != nil {
		return err
	}
	for _, r := range receipts {
		if err := updateRecord(tx, receiptTable, answerReceiptKind, r.id, r.body); err != nil {
			return err
		}
	}
	if len(receipts) == 0 {
		return nil
	}
	type sheet struct {
		Binder string `json:"binder"`
		State  string `json:"state"`
	}
	answering := map[string]bool{}
	sheetsOf := map[string][]string{}
	if err := readBodies(tx, answerSheetKind, func(id string, body []byte) {
		var s sheet
		if json.Unmarshal(body, &s) != nil {
			return
		}
		sheetsOf[s.Binder] = append(sheetsOf[s.Binder], id)
		if s.State == "answering" {
			answering[s.Binder] = true
		}
	}); err != nil {
		return err
	}
	sheetTable, err := kindTable(tx, answerSheetKind)
	if err != nil {
		return err
	}
	for _, binder := range slices.Sorted(maps.Keys(asked)) {
		body, ok := folders[binder]
		if !ok || RoleOf(body) != RoleBinder || answering[binder] {
			continue
		}
		if err := removeBinder(tx, folders, binder); err != nil {
			return err
		}
		for _, id := range sheetsOf[binder] {
			if err := deleteRecord(tx, sheetTable, answerSheetKind, id); err != nil {
				return err
			}
			if _, err := tx.Exec(`DELETE FROM record_annotations WHERE subject = ? AND id = ?`, answerSheetKind, id); err != nil {
				return err
			}
		}
	}
	gone := map[string]bool{}
	for id, binder := range binderOf {
		if !answering[binder] {
			gone[id] = true
		}
	}
	return questionMailsPointNowhere(tx, gone)
}

// questionMailsPointNowhere は、控えの id の集まり sheets のどれかを props.sheet に持つクエスチョン郵便から、行き先 to を外す
func questionMailsPointNowhere(tx *sql.Tx, sheets map[string]bool) error {
	var mails []struct {
		id   string
		body json.RawMessage
	}
	if err := readBodies(tx, mailKind, func(id string, body []byte) {
		var m struct {
			Mail  string           `json:"mail"`
			To    *json.RawMessage `json:"to"`
			Props struct {
				Sheet string `json:"sheet"`
			} `json:"props"`
		}
		if json.Unmarshal(body, &m) != nil || m.Mail != questionMailKind || m.To == nil || !sheets[m.Props.Sheet] {
			return
		}
		if next, ok := withField(body, "to", nil); ok {
			mails = append(mails, struct {
				id   string
				body json.RawMessage
			}{id, next})
		}
	}); err != nil {
		return err
	}
	table, err := kindTable(tx, mailKind)
	if err != nil {
		return err
	}
	for _, m := range mails {
		if err := updateRecord(tx, table, mailKind, m.id, m.body); err != nil {
			return err
		}
	}
	return nil
}

// updateRecord は、種類 subject のレコードの本文を body にする（種類の表 table と、伝えられる前の表 records の在る方を。版と書いた時刻は変えない）
func updateRecord(tx *sql.Tx, table, subject, id string, body []byte) error {
	if table != "" {
		if _, err := tx.Exec(`UPDATE `+table+` SET body = ? WHERE id = ?`, string(body), id); err != nil {
			return err
		}
	}
	_, err := tx.Exec(`UPDATE records SET body = ? WHERE subject = ? AND id = ?`, string(body), subject, id)
	return err
}

// binderPages は、バインダの本文 binder の並びの順の、在るページの本文（pages は id → 本文）
func binderPages(binder json.RawMessage, pages map[string]json.RawMessage) []json.RawMessage {
	out := []json.RawMessage{}
	for _, e := range lineupIn(binder) {
		var ref struct {
			Kind string `json:"kind"`
			ID   string `json:"id"`
		}
		if json.Unmarshal(e, &ref) != nil || ref.Kind != KindPage {
			continue
		}
		if body, ok := pages[ref.ID]; ok {
			out = append(out, body)
		}
	}
	return out
}

// removeBinder は、バインダ binder を消す: 入っていたフォルダの並びから外し（folders の本文も直す）、バインダとその中のページの行・表 entries の行・ページのアノテーションを消す
func removeBinder(tx *sql.Tx, folders map[string]json.RawMessage, binder string) error {
	inside := map[string]bool{}
	for _, e := range lineupIn(folders[binder]) {
		if id := refID(e); id != "" {
			inside[id] = true
		}
	}
	rows, err := tx.Query(`SELECT id FROM entries WHERE folder = ?`, binder)
	if err != nil {
		return err
	}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		inside[id] = true
	}
	if err := rows.Close(); err != nil {
		return err
	}
	var parent string
	switch err := tx.QueryRow(`SELECT folder FROM entries WHERE id = ?`, binder).Scan(&parent); err {
	case nil, sql.ErrNoRows:
	default:
		return err
	}
	if body, ok := folders[parent]; ok {
		var kept []json.RawMessage
		for _, e := range lineupIn(body) {
			if refID(e) != binder {
				kept = append(kept, e)
			}
		}
		if next, ok := withField(body, "lineup", joinArray(kept)); ok {
			if _, err := tx.Exec(`UPDATE folders SET body = ?, version = version + 1 WHERE id = ?`, string(next), parent); err != nil {
				return err
			}
			folders[parent] = next
		}
	}
	for _, id := range slices.Sorted(maps.Keys(inside)) {
		for _, q := range []string{`DELETE FROM pages WHERE id = ?`, `DELETE FROM entries WHERE id = ?`, `DELETE FROM page_annotations WHERE page = ?`} {
			if _, err := tx.Exec(q, id); err != nil {
				return err
			}
		}
	}
	for _, q := range []string{`DELETE FROM folders WHERE id = ?`, `DELETE FROM entries WHERE id = ?`} {
		if _, err := tx.Exec(q, binder); err != nil {
			return err
		}
	}
	delete(folders, binder)
	return nil
}
