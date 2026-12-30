package storage

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
)

// kind は、レコードの種類 1 つの置き場所: 種類ごとの表の名前と、索引キーの宣言（i 番目の索引キーは列 k<i> に置く）。
// 表と列の名前は番号から作り、プラグインが決めた id や名前を SQL に入れない
type kind struct {
	table   string
	keys    []KeySpec
	version int // 今の対象の定義の版（SetKinds で伝えられた物。伝えられる前は 1）
}

func (k kind) column(name string) (string, string, bool) {
	for i, key := range k.keys {
		if key.Name == name {
			return fmt.Sprintf("k%d", i), key.Type, true
		}
	}
	return "", "", false
}

// columnType は、索引キーの型 t の列の型（PostgreSQL の文字は、SQLite と同じ並びになるよう、バイトの順で比べる）
func columnType(t string, pg bool) string {
	switch {
	case t == "number" && pg:
		return "DOUBLE PRECISION"
	case t == "number":
		return "REAL"
	case pg:
		return textPG
	}
	return "TEXT"
}

// textPG は、PostgreSQL の文字の列の型（並びと比べ方を SQLite と同じバイトの順にする）
const textPG = `TEXT COLLATE "C"`

// loadKinds は、種類の表の一覧を読む（開いたときと、SetKinds のあと）
func (s *sqlStorage) loadKinds() error {
	rows, err := s.db.Query(`SELECT n, subject, spec FROM kinds`)
	if err != nil {
		return err
	}
	defer rows.Close()
	kinds := map[string]kind{}
	for rows.Next() {
		var n int64
		var subject, spec string
		if err := rows.Scan(&n, &subject, &spec); err != nil {
			return err
		}
		var keys []KeySpec
		if err := json.Unmarshal([]byte(spec), &keys); err != nil {
			return err
		}
		kinds[subject] = kind{fmt.Sprintf("rec_%d", n), keys, max(1, s.defVersions[subject])}
	}
	s.kinds = kinds
	return rows.Err()
}

// createKind は、種類の表 table を作る（索引キーの列と、列ごとの索引も）
func createKind(tx *txn, table string, keys []KeySpec) error {
	cols := ""
	for i, k := range keys {
		cols += fmt.Sprintf(", k%d %s", i, columnType(k.Type, tx.pg))
	}
	text, integer := "TEXT", "INTEGER"
	if tx.pg {
		text, integer = textPG, "BIGINT"
	}
	if _, err := tx.Exec(`CREATE TABLE ` + table + ` (id ` + text + ` PRIMARY KEY, body ` + text + ` NOT NULL, version ` + integer + ` NOT NULL, def_version ` + integer + ` NOT NULL DEFAULT 1, updated_at ` + text + ` NOT NULL` + cols + `)`); err != nil {
		return err
	}
	for i := range keys {
		if _, err := tx.Exec(fmt.Sprintf(`CREATE INDEX %s_k%d ON %s (k%d)`, table, i, table, i)); err != nil {
			return err
		}
	}
	return nil
}

// insertKind は、種類の一覧に種類を足し、その番号を返す（PostgreSQL では、番号は今の最大の次）
func insertKind(tx *txn, subject, spec string) (int64, error) {
	if tx.pg {
		var n int64
		err := tx.QueryRow(`INSERT INTO kinds (n, subject, spec) VALUES ((SELECT COALESCE(MAX(n), 0) + 1 FROM kinds), ?, ?) RETURNING n`, subject, spec).Scan(&n)
		return n, err
	}
	res, err := tx.Exec(`INSERT INTO kinds (subject, spec) VALUES (?, ?)`, subject, spec)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

func (s *sqlStorage) SetKinds(specs []KindSpec) error {
	// 宣言が置いてある物と同じなら、書き始めない（書き始めると、毎日の分のあとに書いていない印が消える）
	if slices.ContainsFunc(specs, func(spec KindSpec) bool {
		have, known := s.kinds[spec.Subject]
		return !known || !slices.Equal(have.keys, spec.Keys)
	}) {
		if err := s.writeKinds(specs); err != nil {
			return err
		}
	}
	s.defVersions = map[string]int{}
	for _, spec := range specs {
		s.defVersions[spec.Subject] = max(1, spec.Version)
	}
	return s.loadKinds()
}

// writeKinds は、初めて伝えられた種類の表を作り、索引キーの宣言が変わった種類の表を作り直す
func (s *sqlStorage) writeKinds(specs []KindSpec) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, spec := range specs {
		keys := spec.Keys
		if keys == nil {
			keys = []KeySpec{}
		}
		body, err := json.Marshal(keys)
		if err != nil {
			return err
		}
		have, known := s.kinds[spec.Subject]
		switch {
		case !known:
			// 初めて伝えられた種類: 表を作り、中を解釈せずに置いていたレコードを移す
			n, err := insertKind(tx, spec.Subject, string(body))
			if err != nil {
				return err
			}
			table := fmt.Sprintf("rec_%d", n)
			if err := createKind(tx, table, keys); err != nil {
				return err
			}
			if _, err := tx.Exec(`INSERT INTO `+table+` (id, body, version, def_version, updated_at) SELECT id, body, version, def_version, updated_at FROM records WHERE subject = ?`, spec.Subject); err != nil {
				return err
			}
			if _, err := tx.Exec(`DELETE FROM records WHERE subject = ?`, spec.Subject); err != nil {
				return err
			}
		case !slices.Equal(have.keys, keys):
			// 索引キーの宣言が変わった種類: 表を作り直し、中身だけを移す（索引キーの値は FillKeys で入れ直す）
			old := have.table + "_old"
			if _, err := tx.Exec(`ALTER TABLE ` + have.table + ` RENAME TO ` + old); err != nil {
				return err
			}
			for i := range have.keys {
				if _, err := tx.Exec(fmt.Sprintf(`DROP INDEX IF EXISTS %s_k%d`, have.table, i)); err != nil {
					return err
				}
			}
			if err := createKind(tx, have.table, keys); err != nil {
				return err
			}
			if _, err := tx.Exec(`INSERT INTO ` + have.table + ` (id, body, version, def_version, updated_at) SELECT id, body, version, def_version, updated_at FROM ` + old); err != nil {
				return err
			}
			if _, err := tx.Exec(`DROP TABLE ` + old); err != nil {
				return err
			}
			if _, err := tx.Exec(`UPDATE kinds SET spec = ? WHERE subject = ?`, string(body), spec.Subject); err != nil {
				return err
			}
		}
	}
	return tx.Commit()
}

// keyArgs は、種類 k の索引キーの列に入れる値（宣言の順。値が無い・型が合わないキーは NULL）
func keyArgs(k kind, values map[string]any) []any {
	out := make([]any, len(k.keys))
	for i, key := range k.keys {
		switch v := values[key.Name].(type) {
		case string:
			if key.Type == "text" {
				out[i] = v
			}
		case float64:
			if key.Type == "number" {
				out[i] = v
			}
		case int64:
			if key.Type == "number" {
				out[i] = float64(v)
			}
		case int:
			if key.Type == "number" {
				out[i] = float64(v)
			}
		}
	}
	return out
}

func (s *sqlStorage) FillKeys(subject string, keys map[string]map[string]any) error {
	k, ok := s.kinds[subject]
	if !ok || len(k.keys) == 0 {
		return nil
	}
	changed, err := s.changedKeys(k, keys)
	if err != nil || len(changed) == 0 {
		return err
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	sets := make([]string, len(k.keys))
	for i := range k.keys {
		sets[i] = fmt.Sprintf("k%d = ?", i)
	}
	stmt, err := tx.Prepare(`UPDATE ` + k.table + ` SET ` + strings.Join(sets, ", ") + ` WHERE id = ?`)
	if err != nil {
		return err
	}
	defer stmt.Close()
	for id, args := range changed {
		if _, err := stmt.Exec(append(args, id)...); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// changedKeys は、種類 k の、索引キーの列に置いてある値が keys（レコードの id → 名前 → 値）と違うレコードの、入れる値（keyArgs）。
// keys に無いレコードは、値を全部消す（今の宣言で値を返さないレコード）
func (s *sqlStorage) changedKeys(k kind, keys map[string]map[string]any) (map[string][]any, error) {
	cols := make([]string, len(k.keys))
	for i := range k.keys {
		cols[i] = fmt.Sprintf("k%d", i)
	}
	rows, err := s.db.Query(`SELECT id, ` + strings.Join(cols, ", ") + ` FROM ` + k.table)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	changed := map[string][]any{}
	var id string
	texts, numbers := make([]sql.NullString, len(k.keys)), make([]sql.NullFloat64, len(k.keys))
	dest := []any{&id}
	for i, key := range k.keys {
		if key.Type == "number" {
			dest = append(dest, &numbers[i])
		} else {
			dest = append(dest, &texts[i])
		}
	}
	for rows.Next() {
		if err := rows.Scan(dest...); err != nil {
			return nil, err
		}
		args := keyArgs(k, keys[id])
		for i := range args {
			var have any
			if numbers[i].Valid {
				have = numbers[i].Float64
			} else if texts[i].Valid {
				have = texts[i].String
			}
			if have != args[i] {
				changed[id] = args
				break
			}
		}
	}
	return changed, rows.Err()
}

func (s *sqlStorage) Record(subject, id string) (*Record, error) {
	r := Record{Subject: subject, ID: id}
	var body string
	var err error
	if k, ok := s.kinds[subject]; ok {
		err = s.db.QueryRow(`SELECT body, version FROM `+k.table+` WHERE id = ? AND def_version = ?`, id, k.version).Scan(&body, &r.Version)
	} else {
		err = s.db.QueryRow(`SELECT body, version FROM records WHERE subject = ? AND id = ?`, subject, id).Scan(&body, &r.Version)
	}
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	r.Body = json.RawMessage(body)
	return &r, nil
}

func (s *sqlStorage) Find(subject string, q Query) ([]Found, error) {
	k, ok := s.kinds[subject]
	if !ok {
		// 伝えられたことの無い種類は索引キーを持たない
		if len(q.Where) > 0 || q.Order != nil {
			return nil, ErrUnknownKey
		}
		k = kind{table: "records"}
	}
	cols := "id, version"
	if !q.KeysOnly {
		cols += ", body"
	}
	for i := range k.keys {
		cols += fmt.Sprintf(", k%d", i)
	}
	var where []string
	var args []any
	if !ok {
		where = append(where, "subject = ?")
		args = append(args, subject)
	}
	conds, condArgs, err := condSQL(k, q.Where)
	if err != nil {
		return nil, err
	}
	where = append(where, conds...)
	args = append(args, condArgs...)
	query := `SELECT ` + cols + ` FROM ` + k.table
	if len(where) > 0 {
		query += ` WHERE ` + strings.Join(where, " AND ")
	}
	if q.Order != nil {
		col, _, has := k.column(q.Order.Key)
		if !has {
			return nil, ErrUnknownKey
		}
		dir := "ASC"
		if q.Order.Desc {
			dir = "DESC"
		}
		query += ` ORDER BY ` + col + ` IS NULL, ` + col + ` ` + dir + `, id`
	} else {
		query += ` ORDER BY id`
	}
	if q.Limit > 0 {
		query += fmt.Sprintf(` LIMIT %d`, q.Limit)
	}
	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Found{}
	for rows.Next() {
		f := Found{Keys: map[string]any{}}
		var body string
		texts := make([]sql.NullString, len(k.keys))
		nums := make([]sql.NullFloat64, len(k.keys))
		dest := []any{&f.ID, &f.Version}
		if !q.KeysOnly {
			dest = append(dest, &body)
		}
		for i, key := range k.keys {
			if key.Type == "number" {
				dest = append(dest, &nums[i])
			} else {
				dest = append(dest, &texts[i])
			}
		}
		if err := rows.Scan(dest...); err != nil {
			return nil, err
		}
		if !q.KeysOnly {
			f.Body = json.RawMessage(body)
		}
		for i, key := range k.keys {
			if key.Type == "number" && nums[i].Valid {
				f.Keys[key.Name] = nums[i].Float64
			} else if key.Type != "number" && texts[i].Valid {
				f.Keys[key.Name] = texts[i].String
			}
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

// condSQL は、種類 k の索引キーの条件 conds を、列への条件の文と引数にする（宣言に無いキーや、型の合わない値は ErrUnknownKey）
// 種類の表なら、今の定義の版で書いた行だけに絞る条件が先に入る
func condSQL(k kind, conds []Cond) ([]string, []any, error) {
	var where []string
	var args []any
	if k.table != "records" {
		where, args = []string{"def_version = ?"}, []any{k.version}
	}
	for _, c := range conds {
		col, typ, has := k.column(c.Key)
		if !has {
			return nil, nil, ErrUnknownKey
		}
		switch c.Op {
		case "absent":
			where = append(where, col+" IS NULL")
		case "present":
			where = append(where, col+" IS NOT NULL")
		case "eq", "lt", "gt":
			_, text := c.Value.(string)
			if text != (typ == "text") {
				return nil, nil, ErrUnknownKey
			}
			where = append(where, col+map[string]string{"eq": " = ?", "lt": " < ?", "gt": " > ?"}[c.Op])
			args = append(args, c.Value)
		default:
			return nil, nil, ErrUnknownKey
		}
	}
	return where, args, nil
}
