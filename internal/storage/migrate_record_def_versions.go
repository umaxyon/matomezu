package storage

import (
	"database/sql"
	"fmt"
)

// addRecordDefVersions は、レコードの表 records と種類の表 rec_<番号> に、行を書いた対象の定義の版の列 def_version を足す（列の無かった行は版 1）。
// 列を持つ表（移し替えの途中で今の createKind が作った物）には足さない
func addRecordDefVersions(tx *sql.Tx) error {
	rows, err := tx.Query(`SELECT n FROM kinds`)
	if err != nil {
		return err
	}
	tables := []string{"records"}
	for rows.Next() {
		var n int64
		if err := rows.Scan(&n); err != nil {
			rows.Close()
			return err
		}
		tables = append(tables, fmt.Sprintf("rec_%d", n))
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, t := range tables {
		var has int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM pragma_table_info(?) WHERE name = 'def_version'`, t).Scan(&has); err != nil {
			return err
		}
		if has > 0 {
			continue
		}
		if _, err := tx.Exec(`ALTER TABLE ` + t + ` ADD COLUMN def_version INTEGER NOT NULL DEFAULT 1`); err != nil {
			return err
		}
	}
	return nil
}
