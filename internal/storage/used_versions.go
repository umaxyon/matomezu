package storage

import (
	"database/sql"
	"slices"
)

// usedVersions は、データが使った版の番号。リストアで入れ替えたデータが、その続きから振るのに使う
// （前のデータで答えた版と同じ番号が、別の中身に付かないように）
type usedVersions struct {
	top  int64            // 版を持つ表（レコードなども）の一番大きな番号
	rows map[string]int64 // ページ・フォルダ（消した物も）の id → 最後の版
}

// rowVersionTables は、id を作り直したときに続きから版を振る物の表（txPutRow が書く表と、消した物の版の表）
var rowVersionTables = []string{"pages", "folders", "gone_versions"}

// usedVersionsIn は、db が使った版。古い形のデータに無い表は飛ばす
func usedVersionsIn(db querier) (usedVersions, error) {
	used := usedVersions{rows: map[string]int64{}}
	tables, err := versionTablesIn(db)
	if err != nil {
		return used, err
	}
	for _, t := range tables {
		top, err := topVersion(db, t)
		if err != nil {
			return used, err
		}
		used.top = max(used.top, top)
		if slices.Contains(rowVersionTables, t) {
			if err := readRowVersions(db, t, used.rows); err != nil {
				return used, err
			}
		}
	}
	return used, nil
}

func topVersion(db querier, table string) (int64, error) {
	rows, err := db.Query(`SELECT MAX(version) FROM ` + quoteIdent(table))
	if err != nil {
		return 0, err
	}
	defer rows.Close()
	var v sql.NullInt64
	for rows.Next() {
		if err := rows.Scan(&v); err != nil {
			return 0, err
		}
	}
	return v.Int64, rows.Err()
}

func readRowVersions(db querier, table string, into map[string]int64) error {
	rows, err := db.Query(`SELECT id, version FROM ` + quoteIdent(table))
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var v int64
		if err := rows.Scan(&id, &v); err != nil {
			return err
		}
		into[id] = max(into[id], v)
	}
	return rows.Err()
}

// usedVersionsOf は、閉じている SQLite のファイル path が使った版
func usedVersionsOf(path string) (usedVersions, error) {
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return usedVersions{}, err
	}
	defer db.Close()
	return usedVersionsIn(&conn{DB: db})
}

// continueFrom は、入れ替えたデータ tx の版を、前のデータが使った版 used の続きにする: 在る物の版はどれも、前のデータと tx が使ったどの版よりも大きい番号にし、
// 前のデータにだけ在ったページ・フォルダは、消した物として最後の版を覚える（同じ id で作り直したら、その続きから振る）
func continueFrom(tx *txn, used usedVersions) error {
	tables, err := versionTablesIn(tx)
	if err != nil {
		return err
	}
	if used.top > 0 {
		next := used.top
		for _, t := range tables {
			top, err := topVersion(tx, t)
			if err != nil {
				return err
			}
			next = max(next, top)
		}
		next++
		for _, t := range tables {
			if _, err := tx.Exec(`UPDATE `+quoteIdent(t)+` SET version = ?`, next); err != nil {
				return err
			}
		}
	}
	have := map[string]int64{}
	for _, t := range tables {
		if slices.Contains(rowVersionTables, t) {
			if err := readRowVersions(tx, t, have); err != nil {
				return err
			}
		}
	}
	if !slices.Contains(tables, "gone_versions") { // この表ができる前の形のデータ（移し替えは、在れば作らない）
		if _, err := tx.Exec(createGoneVersions); err != nil {
			return err
		}
	}
	for id, v := range used.rows {
		if _, ok := have[id]; ok {
			continue
		}
		if _, err := tx.Exec(`INSERT INTO gone_versions (id, version) VALUES (?, ?)`, id, v); err != nil {
			return err
		}
	}
	return nil
}

// continueFileFrom は、閉じている SQLite のファイル path に continueFrom を行う
func continueFileFrom(path string, used usedVersions) error {
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return err
	}
	defer db.Close()
	tx, err := (&conn{DB: db}).Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := continueFrom(tx, used); err != nil {
		return err
	}
	return tx.Commit()
}
