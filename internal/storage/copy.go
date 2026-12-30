package storage

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"sort"
	"strings"
)

// ErrFormMismatch は、写す元と先とで、データの形の番号が違うこと
var ErrFormMismatch = errors.New("the storages keep different data formats")

// Copy は、データベース dst のデータ全体を、src のデータ全体で、版も時刻もそのまま置き換える（1 回の書き込みで。途中で失敗すれば dst は変わらない）。
// 探す文字の索引は写さず、dst の索引を空にする（常駐の起動のときに SyncSearch で入れ直す）。種類の表は、種類の一覧と一緒に作り直して写す。
// 版を上げるのはリストアの側（Copy は版を変えない）
func Copy(dst, src Storage) error { return copyRaising(dst, src, 0) }

// copyRaising は Copy に、写した物の版をどれも by だけ進めることを、同じ書き込みの中で足した物（リストアが使う）
func copyRaising(dst, src Storage, by int64) error {
	d, ok := dst.(*sqlStorage)
	if !ok {
		return fmt.Errorf("copy into %T is not supported", dst)
	}
	s, ok := src.(*sqlStorage)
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
	from, done, err := s.snapshot()
	if err != nil {
		return err
	}
	defer done()
	tables, err := copiedTables(from)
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
		if err := copyTable(tx, from, t); err != nil {
			return fmt.Errorf("copy %s: %w", t, err)
		}
	}
	if err := copyKinds(tx, from); err != nil {
		return err
	}
	if by > 0 {
		if err := raiseVersionsIn(tx, by); err != nil {
			return err
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	if d.search != d.db {
		stx, err := d.search.Begin()
		if err != nil {
			return err
		}
		defer stx.Rollback()
		if err := clearSearch(stx); err != nil {
			return err
		}
		if err := stx.Commit(); err != nil {
			return err
		}
	}
	return d.loadKinds()
}

// snapshot は、データベースを一つの時点で読む口と、読み終えたら呼ぶ物。PostgreSQL では、常駐の書き込みのつなぎを塞がないよう、
// ロックのつなぎの元から別のつなぎを取り、読むだけの REPEATABLE READ の書き込みを張る（写す間に常駐が書いても、表どうしが合う）。
// SQLite はつなぎが 1 本で、写す間は常駐の書き込みが待つので、そのまま読む
func (s *sqlStorage) snapshot() (querier, func(), error) {
	if s.pg == nil {
		return s.db, func() {}, nil
	}
	tx, err := s.pg.lockDB.BeginTx(context.Background(), &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		return nil, nil, err
	}
	return &txn{Tx: tx, pg: true}, func() { tx.Rollback() }, nil
}

// userVersion は、データベースのデータの形の番号（SQLite は PRAGMA user_version、PostgreSQL は matomezu_meta の form）
func userVersion(db *conn) (int, error) {
	if db.pg {
		return pgForm(db)
	}
	var v int
	err := db.QueryRow(`PRAGMA user_version`).Scan(&v)
	return v, err
}

// copiedTables は、写す表の一覧（探す文字の表・種類の一覧と種類の表・SQLite 自身の表を除く全部）。
// 一覧を名指しで持たないので、移し替えで表が増えても写し漏れない
func copiedTables(db querier) ([]string, error) {
	all, err := tablesIn(db)
	if err != nil {
		return nil, err
	}
	var out []string
	for _, n := range all {
		if copied(n) {
			out = append(out, n)
		}
	}
	return out, nil
}

// tablesIn は、データベースの表の名前（PostgreSQL は、つないだスキーマの matomezu の表だけ）
func tablesIn(db querier) ([]string, error) {
	if isPG(db) {
		return pgTables(db)
	}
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
		out = append(out, n)
	}
	sort.Strings(out)
	return out, rows.Err()
}

// copied は、表 name を Copy が表ごと写すか（種類の表は copyKinds が写す）
func copied(name string) bool {
	switch {
	case strings.HasPrefix(name, "sqlite_"), strings.HasPrefix(name, "search_"), strings.HasPrefix(name, "rec_"), name == "kinds", name == metaTable:
		return false
	}
	return true
}

// clearAll は、データベース d の写す表の行と、種類の一覧・種類の表と、探す文字の索引を消す
func clearAll(tx *txn, d *sqlStorage) error {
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
	if _, err := tx.Exec(`DELETE FROM kinds`); err != nil {
		return err
	}
	if d.search != d.db {
		return nil // 別の データベースの索引は、書けたあとに Copy が消す
	}
	return clearSearch(tx)
}

func clearSearch(tx *txn) error {
	for _, q := range []string{`DELETE FROM search_docs`, `DELETE FROM search_fts`} {
		if _, err := tx.Exec(q); err != nil {
			return err
		}
	}
	return nil
}

func isPG(db querier) bool {
	switch d := db.(type) {
	case *conn:
		return d.pg
	case *txn:
		return d.pg
	}
	return false
}

// copyTable は、表 table の行を全部、同じ名前の列に写す
func copyTable(tx *txn, src querier, table string) error {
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
	head := `INSERT INTO ` + quoteIdent(table) + ` (` + strings.Join(quoted, ", ") + `) VALUES `
	one := `(` + strings.Join(marks, ", ") + `)`
	// 何行かを 1 つの INSERT にまとめる（PostgreSQL では 1 行ごとに往復すると、行の多い表で遅い）
	per := max(1, min(copyBatchRows, copyBatchArgs/len(cols)))
	var batch []any
	n, size := 0, 0
	flush := func() error {
		if n == 0 {
			return nil
		}
		_, err := tx.Exec(head+strings.Repeat(one+", ", n-1)+one, batch...)
		batch, n, size = batch[:0], 0, 0
		return err
	}
	ptrs := make([]any, len(cols))
	for rows.Next() {
		vals := make([]any, len(cols))
		for i := range vals {
			ptrs[i] = &vals[i]
		}
		if err := rows.Scan(ptrs...); err != nil {
			return err
		}
		batch = append(batch, vals...)
		for _, v := range vals {
			switch v := v.(type) {
			case []byte:
				size += len(v)
			case string:
				size += len(v)
			}
		}
		if n++; n == per || size >= copyBatchBytes {
			if err := flush(); err != nil {
				return err
			}
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	return flush()
}

// copyBatchRows・copyBatchArgs・copyBatchBytes は、copyTable が 1 つの INSERT にまとめる行の数・引数の数・値のバイトの上限
// （引数は SQLite の上限 32766 と PostgreSQL の 65535 の内。バイトは、画像〈1 件 25MB まで〉の多い表で 1 文が大きくなりすぎないよう）。
// テストが小さく差す
var (
	copyBatchRows  = 500
	copyBatchArgs  = 30000
	copyBatchBytes = 32 << 20
)

// copyKinds は、種類の一覧を同じ番号で写し、種類の表を作って中身（索引キーの列も）を写す
func copyKinds(tx *txn, src querier) error {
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

// versionTablesIn は、版の列 version を持つ表の名前
func versionTablesIn(db querier) ([]string, error) {
	q := `SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) c WHERE m.type = 'table' AND c.name = 'version'`
	var own []string
	if isPG(db) {
		q = `SELECT table_name FROM information_schema.columns WHERE table_schema = current_schema() AND column_name = 'version'`
		var err error
		if own, err = pgTables(db); err != nil {
			return nil, err
		}
	}
	rows, err := db.Query(q)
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
		if isPG(db) && !slices.Contains(own, n) {
			continue // スキーマのほかの表
		}
		out = append(out, n)
	}
	return out, rows.Err()
}

// raiseVersionsIn は、版を、どれも by だけ進める
func raiseVersionsIn(tx interface {
	querier
	Exec(query string, args ...any) (sql.Result, error)
}, by int64) error {
	tables, err := versionTablesIn(tx)
	if err != nil {
		return err
	}
	for _, t := range tables {
		if _, err := tx.Exec(`UPDATE `+quoteIdent(t)+` SET version = version + ?`, by); err != nil {
			return err
		}
	}
	return nil
}

// maxVersionIn は、版の一番大きな番号
func maxVersionIn(db interface {
	querier
	QueryRow(query string, args ...any) *sql.Row
}) (int64, error) {
	tables, err := versionTablesIn(db)
	if err != nil {
		return 0, err
	}
	var top int64
	for _, t := range tables {
		var v sql.NullInt64
		if err := db.QueryRow(`SELECT MAX(version) FROM ` + quoteIdent(t)).Scan(&v); err != nil {
			return 0, err
		}
		top = max(top, v.Int64)
	}
	return top, nil
}
