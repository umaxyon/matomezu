package storage

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
)

// ErrFormMismatch は、写す元と先とで、データの形の番号が違うこと
var ErrFormMismatch = errors.New("the storages keep different data formats")

// Copy は、置き場 dst のデータ全体を、src のデータ全体で、版も時刻もそのまま置き換える（1 回の書き込みで。途中で失敗すれば dst は変わらない）。
// 探す文字の索引は写さず、dst の索引を空にする（常駐の起動のときに SyncSearch で入れ直す）。種類の表は、種類の一覧と一緒に作り直して写す。
// 版を上げるのはリストアの側（Copy は版を変えない）
func Copy(dst, src Storage) error {
	d, ok := dst.(*sqliteStorage)
	if !ok {
		return fmt.Errorf("copy into %T is not supported", dst)
	}
	s, ok := src.(*sqliteStorage)
	if !ok {
		return fmt.Errorf("copy from %T is not supported", src)
	}
	sf, err := userVersion(s.db)
	if err != nil {
		return err
	}
	df, err := userVersion(d.db)
	if err != nil {
		return err
	}
	if sf != df {
		return ErrFormMismatch
	}
	tables, err := copiedTables(s.db)
	if err != nil {
		return err
	}
	tx, err := d.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := clearAll(tx, d); err != nil {
		return err
	}
	for _, t := range tables {
		if err := copyTable(tx, s.db, t); err != nil {
			return fmt.Errorf("copy %s: %w", t, err)
		}
	}
	if err := copyKinds(tx, s.db); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	return d.loadKinds()
}

func userVersion(db *sql.DB) (int, error) {
	var v int
	err := db.QueryRow(`PRAGMA user_version`).Scan(&v)
	return v, err
}

// copiedTables は、写す表の一覧（探す文字の表・種類の一覧と種類の表・SQLite 自身の表を除く全部）。
// 一覧を名指しで持たないので、移し替えで表が増えても写し漏れない
func copiedTables(db querier) ([]string, error) {
	rows, err := db.Query(`SELECT name FROM sqlite_master WHERE type = 'table'`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var n string
		if err := rows.Scan(&n); err != nil {
			return nil, err
		}
		if !copied(n) {
			continue
		}
		out = append(out, n)
	}
	sort.Strings(out)
	return out, rows.Err()
}

// copied は、表 name を Copy が表ごと写すか（種類の表は copyKinds が写す）
func copied(name string) bool {
	switch {
	case strings.HasPrefix(name, "sqlite_"), strings.HasPrefix(name, "search_"), strings.HasPrefix(name, "rec_"), name == "kinds":
		return false
	}
	return true
}

// clearAll は、置き場 d の写す表の行と、種類の一覧・種類の表と、探す文字の索引を消す
func clearAll(tx *sql.Tx, d *sqliteStorage) error {
	tables, err := copiedTables(tx) // 写す先のつなぎは 1 本なので、書き込みの中で読む
	if err != nil {
		return err
	}
	for _, n := range tables {
		if _, err := tx.Exec(`DELETE FROM ` + quoteIdent(n)); err != nil {
			return err
		}
	}
	for _, k := range d.kinds {
		if _, err := tx.Exec(`DROP TABLE ` + k.table); err != nil {
			return err
		}
	}
	for _, q := range []string{`DELETE FROM kinds`, `DELETE FROM search_docs`, `DELETE FROM search_fts`} {
		if _, err := tx.Exec(q); err != nil {
			return err
		}
	}
	return nil
}

// copyTable は、表 table の行を全部、同じ名前の列に写す
func copyTable(tx *sql.Tx, src *sql.DB, table string) error {
	rows, err := src.Query(`SELECT * FROM ` + quoteIdent(table))
	if err != nil {
		return err
	}
	defer rows.Close()
	cols, err := rows.Columns()
	if err != nil {
		return err
	}
	quoted := make([]string, len(cols))
	marks := make([]string, len(cols))
	for i, c := range cols {
		quoted[i] = quoteIdent(c)
		marks[i] = "?"
	}
	ins, err := tx.Prepare(`INSERT INTO ` + quoteIdent(table) + ` (` + strings.Join(quoted, ", ") + `) VALUES (` + strings.Join(marks, ", ") + `)`)
	if err != nil {
		return err
	}
	defer ins.Close()
	vals := make([]any, len(cols))
	ptrs := make([]any, len(cols))
	for i := range vals {
		ptrs[i] = &vals[i]
	}
	for rows.Next() {
		if err := rows.Scan(ptrs...); err != nil {
			return err
		}
		if _, err := ins.Exec(vals...); err != nil {
			return err
		}
	}
	return rows.Err()
}

// copyKinds は、種類の一覧を同じ番号で写し、種類の表を作って中身（索引キーの列も）を写す
func copyKinds(tx *sql.Tx, src *sql.DB) error {
	type row struct {
		n             int64
		subject, spec string
	}
	rows, err := src.Query(`SELECT n, subject, spec FROM kinds ORDER BY n`)
	if err != nil {
		return err
	}
	var kinds []row
	for rows.Next() {
		var r row
		if err := rows.Scan(&r.n, &r.subject, &r.spec); err != nil {
			rows.Close()
			return err
		}
		kinds = append(kinds, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, k := range kinds {
		if _, err := tx.Exec(`INSERT INTO kinds (n, subject, spec) VALUES (?, ?, ?)`, k.n, k.subject, k.spec); err != nil {
			return err
		}
		var keys []KeySpec
		if err := json.Unmarshal([]byte(k.spec), &keys); err != nil {
			return err
		}
		table := fmt.Sprintf("rec_%d", k.n)
		if err := createKind(tx, table, keys); err != nil {
			return err
		}
		if err := copyTable(tx, src, table); err != nil {
			return fmt.Errorf("copy %s: %w", table, err)
		}
	}
	return nil
}

// querier は、*sql.DB と *sql.Tx のどちらからも読むための口
type querier interface {
	Query(query string, args ...any) (*sql.Rows, error)
}

// quoteIdent は、表や列の名前を SQL の名前として囲む（user のような予約語の列があるため）
func quoteIdent(name string) string { return `"` + strings.ReplaceAll(name, `"`, `""`) + `"` }
