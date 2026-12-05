package storage

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"sort"
)

const (
	answerSheetKind   = "@matomezu/base:answer-sheet"
	answerReceiptKind = "@matomezu/base:answer-receipt"
	questionPageType  = "@matomezu/question:question"
)

// submittedSheetsToReceipts は、サブミットしたアンサーシート（state が submitted）を、同じ id のアンサー控えに替える（シートは消す）。
// 控えの title はクエスチョン（バインダ）の今の名前（無ければ空）、submittedAt はシートの settledAt（無ければ openedAt）。
// sent（問うたワークルームへ送った答え）は送った文を持っていないので、今のクエスチョンのページの順に、ページの名前と答えから作り直す。
// 答えを AI に送る形にする決まり（タイプの aiAnswer）は TS のプラグインが持つ物で、Go に写すのはこの 1 回だけの例外:
// クエスチョンのタイプ（web/src/plugins/page-types/question の aiAnswer）は、選んだ選択肢の id に今の文 label を添える。ほかのタイプは答えのまま。
// 今のバインダに無いページの答えは、その後ろに id の順で、名前を空にして足す
func submittedSheetsToReceipts(tx *sql.Tx) error {
	type sheet struct {
		ID        string                     `json:"id"`
		Book      string                     `json:"book"`
		Binder    string                     `json:"binder"`
		Workroom  string                     `json:"workroom"`
		State     string                     `json:"state"`
		Answers   map[string]json.RawMessage `json:"answers"`
		OpenedAt  string                     `json:"openedAt"`
		SettledAt string                     `json:"settledAt"`
	}
	var sheets []sheet
	if err := readBodies(tx, answerSheetKind, func(_ string, body []byte) {
		var s sheet
		if json.Unmarshal(body, &s) == nil && s.State == "submitted" && s.ID != "" {
			sheets = append(sheets, s)
		}
	}); err != nil {
		return err
	}
	if len(sheets) == 0 {
		return nil
	}
	folders, err := folderBodies(tx)
	if err != nil {
		return err
	}
	pages, err := pageBodies(tx)
	if err != nil {
		return err
	}
	sheetTable, err := kindTable(tx, answerSheetKind)
	if err != nil {
		return err
	}
	receiptTable, err := kindTable(tx, answerReceiptKind)
	if err != nil {
		return err
	}
	at := now()
	for _, s := range sheets {
		var binder struct {
			Title    string `json:"title"`
			PageType string `json:"pageType"`
			Lineup   []struct {
				Kind string `json:"kind"`
				ID   string `json:"id"`
			} `json:"lineup"`
		}
		_ = json.Unmarshal(folders[s.Binder], &binder)
		answers := s.Answers
		if answers == nil {
			answers = map[string]json.RawMessage{}
		}
		sent := []map[string]any{}
		inBinder := map[string]bool{}
		for _, ref := range binder.Lineup {
			body, ok := pages[ref.ID]
			if ref.Kind != KindPage || !ok {
				continue
			}
			inBinder[ref.ID] = true
			title, _ := titleIn(body)
			one := map[string]any{"page": ref.ID, "title": title}
			if a, ok := answers[ref.ID]; ok {
				one["answer"] = sentAnswer(binder.PageType, body, a)
			}
			sent = append(sent, one)
		}
		var gone []string
		for id := range answers {
			if !inBinder[id] {
				gone = append(gone, id)
			}
		}
		sort.Strings(gone)
		for _, id := range gone {
			sent = append(sent, map[string]any{"page": id, "title": "", "answer": answers[id]})
		}
		submittedAt := s.SettledAt
		if submittedAt == "" {
			submittedAt = s.OpenedAt
		}
		body, err := json.Marshal(map[string]any{
			"id": s.ID, "book": s.Book, "binder": s.Binder, "title": binder.Title, "workroom": s.Workroom,
			"answers": answers, "sent": sent, "openedAt": s.OpenedAt, "submittedAt": submittedAt,
		})
		if err != nil {
			return err
		}
		if err := insertRecord(tx, receiptTable, answerReceiptKind, s.ID, body, at); err != nil {
			return err
		}
		if err := deleteRecord(tx, sheetTable, answerSheetKind, s.ID); err != nil {
			return err
		}
	}
	return nil
}

// sentAnswer は、タイプ pageType のページ page の答え answer を AI に送る形にした物（クエスチョンのタイプだけ選択肢の文を添える）
func sentAnswer(pageType string, page, answer json.RawMessage) any {
	if pageType != questionPageType {
		return answer
	}
	var a struct {
		Chosen []string         `json:"chosen"`
		Text   *json.RawMessage `json:"text"`
	}
	if json.Unmarshal(answer, &a) != nil {
		return answer
	}
	var p struct {
		Choices struct {
			Options []struct {
				ID    string `json:"id"`
				Label string `json:"label"`
			} `json:"options"`
		} `json:"choices"`
	}
	_ = json.Unmarshal(page, &p)
	out := map[string]any{}
	if a.Chosen != nil {
		chosen := make([]map[string]any, 0, len(a.Chosen))
		for _, id := range a.Chosen {
			one := map[string]any{"id": id}
			for _, o := range p.Choices.Options {
				if o.ID == id {
					one["label"] = o.Label
					break
				}
			}
			chosen = append(chosen, one)
		}
		out["chosen"] = chosen
	}
	if a.Text != nil {
		out["text"] = a.Text
	}
	return out
}

// kindTable は、種類 subject の表の名前（まだ伝えられていない種類なら空。そのレコードは表 records に在る）
func kindTable(tx *sql.Tx, subject string) (string, error) {
	var n int
	switch err := tx.QueryRow(`SELECT n FROM kinds WHERE subject = ?`, subject).Scan(&n); err {
	case nil:
		return fmt.Sprintf("rec_%d", n), nil
	case sql.ErrNoRows:
		return "", nil
	default:
		return "", err
	}
}

// insertRecord は、種類 subject のレコードを足す（種類の表 table が空なら表 records に）
func insertRecord(tx *sql.Tx, table, subject, id string, body []byte, at string) error {
	if table == "" {
		_, err := tx.Exec(`INSERT INTO records (subject, id, body, version, updated_at) VALUES (?, ?, ?, 1, ?)`, subject, id, string(body), at)
		return err
	}
	_, err := tx.Exec(`INSERT INTO `+table+` (id, body, version, updated_at) VALUES (?, ?, 1, ?)`, id, string(body), at)
	return err
}

// deleteRecord は、種類 subject のレコードを消す（種類の表 table と、伝えられる前の表 records から）
func deleteRecord(tx *sql.Tx, table, subject, id string) error {
	if table != "" {
		if _, err := tx.Exec(`DELETE FROM `+table+` WHERE id = ?`, id); err != nil {
			return err
		}
	}
	_, err := tx.Exec(`DELETE FROM records WHERE subject = ? AND id = ?`, subject, id)
	return err
}
