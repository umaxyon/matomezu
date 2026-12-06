package storage

import (
	"database/sql"
	"encoding/json"
)

// sheetsHoldPageType は、アンサーシートに、クエスチョン（バインダ）のページのタイプ pageType を末尾に足す（答えが指す画像を、そのタイプで数えるため）。
// ほかのキーの順と値・版・書いた時刻は変えない。持っている物は変えない。バインダが無いか、ページのタイプを持たないシートは、答えられないので消す（そのアノテーションも）
func sheetsHoldPageType(tx *sql.Tx) error {
	folders, err := folderBodies(tx)
	if err != nil {
		return err
	}
	type sheet struct {
		id   string
		body []byte
	}
	var sheets []sheet
	if err := readBodies(tx, answerSheetKind, func(id string, body []byte) {
		sheets = append(sheets, sheet{id, body})
	}); err != nil {
		return err
	}
	if len(sheets) == 0 {
		return nil
	}
	table, err := kindTable(tx, answerSheetKind)
	if err != nil {
		return err
	}
	for _, s := range sheets {
		var head struct {
			Binder   string  `json:"binder"`
			PageType *string `json:"pageType"`
		}
		if json.Unmarshal(s.body, &head) != nil || head.PageType != nil {
			continue
		}
		var binder struct {
			PageType string `json:"pageType"`
		}
		_ = json.Unmarshal(folders[head.Binder], &binder)
		if binder.PageType == "" {
			if err := deleteRecord(tx, table, answerSheetKind, s.id); err != nil {
				return err
			}
			if _, err := tx.Exec(`DELETE FROM record_annotations WHERE subject = ? AND id = ?`, answerSheetKind, s.id); err != nil {
				return err
			}
			continue
		}
		value, err := json.Marshal(binder.PageType)
		if err != nil {
			return err
		}
		body, ok := withField(s.body, "pageType", value)
		if !ok {
			continue
		}
		if err := updateRecord(tx, table, answerSheetKind, s.id, body); err != nil {
			return err
		}
	}
	return nil
}
