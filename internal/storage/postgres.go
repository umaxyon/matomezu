package storage

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	_ "github.com/jackc/pgx/v5/stdlib" // PostgreSQL のドライバ（名前 pgx）
)

// PostgreSQL のデータベースの決まり:
// - 表の形は、最新まで移し替えた SQLite の表の形から作る（pgSchema）。移し替えは SQLite の物だけを持ち、
//   形の古い PostgreSQL は、SQLite に写して移し替え、表を作り直して戻す（upgradePG）
// - データベースは、つないだスキーマ（search_path の最初の物）。人ごとにスキーマを分けて、1 つの database に置ける
// - データの形の番号と、作った表の一覧は、表 matomezu_meta に持つ。スキーマにほかの表があっても、触るのは matomezu の表だけ（pgTables）
// - 1 つのスキーマを使う常駐は 1 つ（アドバイザリーロック）
// - 探す文字の索引は、常駐の手元の SQLite に置く（起動のたびに SyncSearch で入れ直す物なので）

// metaTable は、PostgreSQL のデータベースの、形の番号と作った表の一覧を持つ表
const metaTable = "matomezu_meta"

// MinPostgres は、使える PostgreSQL の版のいちばん古い物（server_version_num）
const MinPostgres = 150000

// pgLockClass は、1 つのスキーマを 1 つの常駐だけが使うためのアドバイザリーロックの 1 つ目の鍵（"mato" のバイト）。
// 2 つ目の鍵はスキーマの oid（アドバイザリーロックは database ごとなので、database の中で決まる番号で足りる）
const pgLockClass int32 = 0x6d61746f

var (
	// ErrNoSchema は、スキーマに matomezu の表が無いこと（matomezu db init で作る）
	ErrNoSchema = errors.New("the database has no matomezu tables")
	// ErrForeignTables は、表を作ろうとしたスキーマに、matomezu の物でない表があること
	ErrForeignTables = errors.New("the database has tables that are not matomezu's")
	// ErrSchemaExists は、表を作ろうとしたスキーマに、もう matomezu の表があること
	ErrSchemaExists = errors.New("the database has matomezu tables already")
	// ErrInUse は、ほかの常駐がそのスキーマを使っていること
	ErrInUse = errors.New("another matomezu is using the schema")
	// ErrNoSearchSchema は、接続文字列の search_path の最初のスキーマが database に無いこと
	ErrNoSearchSchema = errors.New("the schema of search_path is not in the database")
	// ErrNoPrivilege は、database かスキーマを作る権限が無いこと
	ErrNoPrivilege = errors.New("no privilege to make it")
	// ErrOldPostgres は、PostgreSQL の版が古いこと
	ErrOldPostgres = errors.New("the PostgreSQL server is older than 15")
)

// PostgresOptions は、常駐が PostgreSQL を開くときに渡す物
type PostgresOptions struct {
	// SearchPath は、探す文字の索引を置く手元の SQLite のファイル
	SearchPath string
	// BackupsDir は、データの形を移し替える前のバックアップを置くフォルダ（空なら取らない）
	BackupsDir string
}

// openPG は、接続文字列 url の PostgreSQL につなぎ、版を確かめる
func openPG(url string) (*sql.DB, error) {
	db, err := sql.Open("pgx", url)
	if err != nil {
		return nil, err
	}
	var v int
	if err := db.QueryRow(`SELECT current_setting('server_version_num')::int`).Scan(&v); err != nil {
		db.Close()
		return nil, err
	}
	if v < MinPostgres {
		db.Close()
		return nil, ErrOldPostgres
	}
	return db, nil
}

// InitPostgres は、接続文字列 url のデータベース（database と、search_path の最初のスキーマ）に matomezu の表を作る。
// database とスキーマが無ければ作り（作る権限が無ければ、管理者に頼む SQL を添えた ErrNoPrivilege）、表のあるデータベースは断る。
// 表は最新の形で、書庫ホームなどの最初の行も
func InitPostgres(dsn string) error {
	db, err := openPG(dsn)
	if missingDatabase(err) {
		if err := createDatabase(dsn); err != nil {
			return err
		}
		db, err = openPG(dsn)
	}
	if err != nil {
		return err
	}
	defer db.Close()
	if err := ensureSearchSchema(db); err != nil {
		return err
	}
	c := &conn{DB: db, pg: true}
	tables, err := pgAllTables(c)
	if err != nil {
		return err
	}
	if len(tables) > 0 {
		if slices.Contains(tables, metaTable) {
			return ErrSchemaExists
		}
		return ErrForeignTables
	}
	fresh, cleanup, err := freshSQLite(DataVersion())
	if err != nil {
		return err
	}
	defer cleanup()
	return rebuildPG(c, fresh)
}

// missingDatabase は、err が、つなぐ database が無いことか
func missingDatabase(err error) bool {
	var pe *pgconn.PgError
	return errors.As(err, &pe) && pe.Code == "3D000"
}

// noPrivilege は、err が、権限の無いことか
func noPrivilege(err error) bool {
	var pe *pgconn.PgError
	return errors.As(err, &pe) && pe.Code == "42501"
}

// createDatabase は、接続文字列 dsn の database を作る（同じサーバーの保守用の database〈postgres、だめなら template1〉につないで）
func createDatabase(dsn string) error {
	u, err := url.Parse(dsn)
	if err != nil {
		return err
	}
	name := strings.TrimPrefix(u.Path, "/")
	owner := u.User.Username()
	var last error
	for _, maint := range []string{"postgres", "template1"} {
		m := *u
		m.Path = "/" + maint
		db, err := openPG(m.String())
		if err != nil {
			last = err
			continue
		}
		q := `CREATE DATABASE ` + quoteIdent(name)
		_, err = db.Exec(q) // CREATE DATABASE は書き込みの中では流せないので、そのまま
		db.Close()
		if noPrivilege(err) {
			if owner != "" {
				q += ` OWNER ` + quoteIdent(owner)
			}
			return fmt.Errorf("%w: ask an administrator of the server to run %s;", ErrNoPrivilege, q)
		}
		return err
	}
	return last
}

// ensureSearchSchema は、search_path の最初のスキーマが無ければ作る（作る権限が無ければ ErrNoPrivilege）
func ensureSearchSchema(db *sql.DB) error {
	_, first, cur, err := searchSchema(db)
	if err != nil {
		return err
	}
	if first == "" || first == cur {
		return checkSearchSchema(db)
	}
	q := `CREATE SCHEMA IF NOT EXISTS ` + quoteIdent(first)
	if _, err := db.Exec(q); noPrivilege(err) {
		var user string
		if err := db.QueryRow(`SELECT current_user`).Scan(&user); err != nil {
			return err
		}
		return fmt.Errorf("%w: ask an administrator of the database to run CREATE SCHEMA %s AUTHORIZATION %s;", ErrNoPrivilege, quoteIdent(first), quoteIdent(user))
	} else if err != nil {
		return err
	}
	return checkSearchSchema(db)
}

// OpenPostgres は、接続文字列 url の PostgreSQL のデータベースを開く（形が古ければ移し替える）。
// 返すデータベースは、つながりが切れたら Lost を閉じる
func OpenPostgres(url string, o PostgresOptions) (Storage, error) {
	db, err := openPG(url)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1) // 書くのは常駐 1 つ。つなぎを 1 本にして、書く順を 1 列にする
	fail := func(err error) (Storage, error) {
		db.Close()
		return nil, err
	}
	lockDB, err := sql.Open("pgx", url)
	if err != nil {
		return fail(err)
	}
	lock, err := lockDB.Conn(context.Background()) // ロックはつなぎに付くので、この 1 本を持ち続ける
	if err != nil {
		lockDB.Close()
		return fail(err)
	}
	failLocked := func(err error) (Storage, error) {
		lock.Close()
		lockDB.Close()
		return fail(err)
	}
	if err := checkSearchSchema(lock); err != nil {
		return failLocked(err)
	}
	var got bool
	if err := lock.QueryRowContext(context.Background(), `SELECT pg_try_advisory_lock($1, current_schema()::regnamespace::oid::int4)`, pgLockClass).Scan(&got); err != nil {
		return failLocked(err)
	}
	if !got {
		return failLocked(ErrInUse)
	}
	c := &conn{DB: db, pg: true}
	if err := checkPGSchema(c); err != nil {
		return failLocked(err)
	}
	form, err := pgForm(c)
	if err != nil {
		return failLocked(err)
	}
	if form > DataVersion() {
		return failLocked(fmt.Errorf("the data was written by a newer matomezu (form %d, this one knows %d)", form, DataVersion()))
	}
	if form < DataVersion() {
		if err := upgradePG(c, form, o.BackupsDir); err != nil {
			return failLocked(fmt.Errorf("change the form of the data: %w", err))
		}
	}
	search, err := OpenSQLite(o.SearchPath)
	if err != nil {
		return failLocked(fmt.Errorf("open the search index: %w", err))
	}
	s := &sqlStorage{db: c, search: search.(*sqlStorage).db, pg: &pgParts{searchStore: search, lockDB: lockDB, lock: lock, lost: make(chan struct{}), done: make(chan struct{})}}
	if err := s.loadKinds(); err != nil {
		search.Close()
		return failLocked(err)
	}
	s.pg.unmarked.Store(true)
	c.afterWrite = s.markWritten
	go s.watchLock()
	return s, nil
}

// pgParts は、PostgreSQL のデータベースだけが持つ物
type pgParts struct {
	searchStore Storage   // 探す文字の索引を置く手元の SQLite
	lockDB      *sql.DB   // ロックを持つつなぎの元
	lock        *sql.Conn // アドバイザリーロックを持つつなぎ
	// unmarked は、バックアップの時点（と開いた時）のあとに、書かれた印（matomezu_meta の written_at）をまだ残していないこと
	unmarked  atomic.Bool
	lost      chan struct{}
	loseOnce  sync.Once
	done      chan struct{}
	closeOnce sync.Once
}

// watchLock は、ロックを持つつなぎを見張り、切れたら（ロックも失う）lost を閉じる
func (s *sqlStorage) watchLock() {
	p := s.pg
	t := time.NewTicker(5 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-p.done:
			return
		case <-t.C:
		}
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		var held bool
		err := p.lock.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid() AND granted)`).Scan(&held)
		cancel()
		if err != nil || !held {
			p.loseOnce.Do(func() { close(p.lost) })
			return
		}
	}
}

// Lost は、PostgreSQL のデータベースで、つながりが切れたときに閉じる（SQLite のデータベースは nil で、閉じない）
func (s *sqlStorage) Lost() <-chan struct{} {
	if s.pg == nil {
		return nil
	}
	return s.pg.lost
}

// closePG は、PostgreSQL のデータベースだけが持つ物を閉じる（ロックも放す）
func (s *sqlStorage) closePG() {
	p := s.pg
	p.closeOnce.Do(func() {
		close(p.done)
		p.lock.Close()
		p.lockDB.Close()
		p.searchStore.Close()
	})
}

// pgForm は、PostgreSQL のデータベースのデータの形の番号
func pgForm(c *conn) (int, error) {
	var v string
	if err := c.QueryRow(`SELECT value FROM ` + metaTable + ` WHERE key = 'form'`).Scan(&v); err != nil {
		return 0, err
	}
	return strconv.Atoi(v)
}

// pgAllTables は、つないだスキーマの表の名前（matomezu の物でない表も）
func pgAllTables(c querier) ([]string, error) {
	rows, err := c.Query(`SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'`)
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

// pgTables は、つないだスキーマの matomezu の表の名前（matomezu_meta と、そこに書いた、表を作ったときの表と、種類の一覧にある種類の表 rec_<番号>）。
// 同じスキーマにほかの表があっても、写す・消す・版を進めるのはこの表だけ
func pgTables(c querier) ([]string, error) {
	all, err := pgAllTables(c)
	if err != nil || !slices.Contains(all, metaTable) {
		return nil, err
	}
	rows, err := c.Query(`SELECT value FROM ` + metaTable + ` WHERE key = 'tables'`)
	if err != nil {
		return nil, err
	}
	own := map[string]bool{metaTable: true}
	for rows.Next() {
		var v string
		if err := rows.Scan(&v); err != nil {
			rows.Close()
			return nil, err
		}
		for _, t := range strings.Split(v, ",") {
			own[t] = true
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if own["kinds"] && slices.Contains(all, "kinds") { // 種類の表は、名前の形でなく種類の一覧の番号で見分ける（ほかの rec_<番号> の表に触らない）
		krows, err := c.Query(`SELECT n FROM kinds`)
		if err != nil {
			return nil, err
		}
		for krows.Next() {
			var n int64
			if err := krows.Scan(&n); err != nil {
				krows.Close()
				return nil, err
			}
			own[fmt.Sprintf("rec_%d", n)] = true
		}
		krows.Close()
		if err := krows.Err(); err != nil {
			return nil, err
		}
	}
	var out []string
	for _, t := range all {
		if own[t] {
			out = append(out, t)
		}
	}
	return out, nil
}

// checkPGSchema は、つないだスキーマに matomezu の表があるか確かめる（無ければ ErrNoSchema）
func checkPGSchema(c *conn) error {
	all, err := pgAllTables(c)
	if err != nil {
		return err
	}
	if !slices.Contains(all, metaTable) {
		return ErrNoSchema
	}
	return nil
}

// rowQuerier は、つなぎ（*sql.DB・*sql.Conn）から 1 行を読む口
type rowQuerier interface {
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

// searchSchema は、つないだ search_path の値と、その最初のスキーマの名前（"$user" のときは空）と、current_schema()（search_path のスキーマが一つも無ければ空）
func searchSchema(c rowQuerier) (path, first, current string, err error) {
	var cur sql.NullString
	if err := c.QueryRowContext(context.Background(), `SELECT current_setting('search_path'), current_schema()`).Scan(&path, &cur); err != nil {
		return "", "", "", err
	}
	first = firstOfSearchPath(path)
	if first == "$user" {
		first = ""
	}
	return path, first, cur.String, nil
}

// checkSearchSchema は、search_path の最初のスキーマが database にあり、表をそこで探すか確かめる
// （無いと、search_path の次のスキーマ〈public など〉に黙って落ちるため）
func checkSearchSchema(c rowQuerier) error {
	path, first, cur, err := searchSchema(c)
	if err != nil {
		return err
	}
	if cur == "" || (first != "" && first != cur) {
		return fmt.Errorf("%w (search_path is %s)", ErrNoSearchSchema, path)
	}
	return nil
}

// firstOfSearchPath は、search_path の値（"$user", public のような）の最初の名前（"" で囲んだ物は外して）
func firstOfSearchPath(path string) string {
	path = strings.TrimSpace(path)
	if !strings.HasPrefix(path, `"`) {
		name, _, _ := strings.Cut(path, ",")
		return strings.TrimSpace(name)
	}
	var b strings.Builder
	for i := 1; i < len(path); i++ {
		if path[i] == '"' {
			if i+1 < len(path) && path[i+1] == '"' {
				b.WriteByte('"')
				i++
				continue
			}
			break
		}
		b.WriteByte(path[i])
	}
	return b.String()
}

func isKindTable(name string) bool {
	n, ok := strings.CutPrefix(name, "rec_")
	if !ok {
		return false
	}
	_, err := strconv.Atoi(n)
	return err == nil
}

// freshSQLite は、作ったばかりの、形 form の SQLite のデータベース（一時のファイル。cleanup で消す）
func freshSQLite(form int) (*sqlStorage, func(), error) {
	dir, err := os.MkdirTemp("", "matomezu-schema-")
	if err != nil {
		return nil, nil, err
	}
	s, err := openSQLiteAt(filepath.Join(dir, "data.db"), form, "")
	if err != nil {
		os.RemoveAll(dir)
		return nil, nil, err
	}
	return s, func() { s.Close(); os.RemoveAll(dir) }, nil
}

// rebuildPG は、PostgreSQL の matomezu の表を消し、src（SQLite）の形で作り直して、src のデータを写す（1 回の書き込みで）。
// matomezu_meta の形の番号と表の一覧のほかの行（書かれた時刻など）は、同じ書き込みの中で残す。スキーマのほかの表は触らない
func rebuildPG(c *conn, src *sqlStorage) error {
	form, err := userVersion(src.db)
	if err != nil {
		return err
	}
	schema, tables, err := pgSchema(src.db)
	if err != nil {
		return err
	}
	tx, err := c.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	have, err := pgTables(tx)
	if err != nil {
		return err
	}
	var kept [][2]string
	if slices.Contains(have, metaTable) {
		rows, err := tx.Query(`SELECT key, value FROM ` + metaTable + ` WHERE key NOT IN ('form', 'tables') ORDER BY key`)
		if err != nil {
			return err
		}
		for rows.Next() {
			var kv [2]string
			if err := rows.Scan(&kv[0], &kv[1]); err != nil {
				rows.Close()
				return err
			}
			kept = append(kept, kv)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
	}
	for _, t := range have {
		if _, err := tx.Exec(`DROP TABLE ` + quoteIdent(t)); err != nil {
			return err
		}
	}
	for _, q := range schema {
		if _, err := tx.Exec(q); err != nil {
			return fmt.Errorf("%s: %w", q, err)
		}
	}
	if _, err := tx.Exec(`CREATE TABLE ` + metaTable + ` (key ` + textPG + ` PRIMARY KEY, value ` + textPG + ` NOT NULL)`); err != nil {
		return err
	}
	if _, err := tx.Exec(`INSERT INTO `+metaTable+` (key, value) VALUES ('form', ?), ('tables', ?)`, strconv.Itoa(form), strings.Join(tables, ",")); err != nil {
		return err
	}
	for _, kv := range kept {
		if _, err := tx.Exec(`INSERT INTO `+metaTable+` (key, value) VALUES (?, ?)`, kv[0], kv[1]); err != nil {
			return err
		}
	}
	for _, t := range tables {
		if !copied(t) {
			continue
		}
		if err := copyTable(tx, src.db, t); err != nil {
			return fmt.Errorf("copy %s: %w", t, err)
		}
	}
	if err := copyKinds(tx, src.db); err != nil {
		return err
	}
	return tx.Commit()
}

// upgradePG は、形 form の PostgreSQL のデータベースを、手元の SQLite に写して最新の形に移し替え、表を作り直して戻す。
// backups が空でなければ、移し替える前のデータを、そこにバックアップ（データの形が変わる前）として残す
func upgradePG(c *conn, form int, backups string) error {
	tmp, cleanup, err := freshSQLite(form)
	if err != nil {
		return err
	}
	defer cleanup()
	pg := &sqlStorage{db: c, search: c}
	if err := pg.loadKinds(); err != nil {
		return err
	}
	if err := Copy(tmp, pg); err != nil {
		return err
	}
	if err := migrateTo(tmp.db.DB, backups, DataVersion()); err != nil {
		return err
	}
	if err := tmp.loadKinds(); err != nil {
		return err
	}
	return rebuildPG(c, tmp)
}

// pgSchema は、SQLite のデータベース db の表の形（探す文字の表と種類の表を除く）を、PostgreSQL の CREATE の文にした物と、表の名前。
// 列の型は INTEGER・REAL・TEXT・BLOB だけを読み、ほかの型は誤りにする（移し替えで足した型を黙って読み違えない）
func pgSchema(db *conn) ([]string, []string, error) {
	rows, err := db.Query(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)
	if err != nil {
		return nil, nil, err
	}
	var tables []string
	for rows.Next() {
		var n string
		if err := rows.Scan(&n); err != nil {
			rows.Close()
			return nil, nil, err
		}
		if strings.HasPrefix(n, "sqlite_") || strings.HasPrefix(n, "search_") || isKindTable(n) {
			continue
		}
		tables = append(tables, n)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, nil, err
	}
	var out []string
	for _, t := range tables {
		stmts, err := pgTable(db, t)
		if err != nil {
			return nil, nil, fmt.Errorf("table %s: %w", t, err)
		}
		out = append(out, stmts...)
	}
	return out, tables, nil
}

// pgTable は、SQLite の表 t を作る PostgreSQL の文（表と、その索引）
func pgTable(db *conn, t string) ([]string, error) {
	type col struct {
		name, typ string
		notNull   bool
		pk        int
	}
	rows, err := db.Query(`SELECT name, type, "notnull", pk FROM pragma_table_info(?) ORDER BY cid`, t)
	if err != nil {
		return nil, err
	}
	var cols []col
	for rows.Next() {
		var c col
		if err := rows.Scan(&c.name, &c.typ, &c.notNull, &c.pk); err != nil {
			rows.Close()
			return nil, err
		}
		cols = append(cols, c)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	var defs []string
	var pk []string
	pkAt := map[int]string{}
	for _, c := range cols {
		typ, err := pgType(c.typ)
		if err != nil {
			return nil, fmt.Errorf("column %s: %w", c.name, err)
		}
		d := quoteIdent(c.name) + " " + typ
		if c.notNull {
			d += " NOT NULL"
		}
		defs = append(defs, d)
		if c.pk > 0 {
			pkAt[c.pk] = quoteIdent(c.name)
		}
	}
	for i := 1; i <= len(pkAt); i++ {
		pk = append(pk, pkAt[i])
	}
	if len(pk) > 0 {
		defs = append(defs, "PRIMARY KEY ("+strings.Join(pk, ", ")+")")
	}
	stmts := []string{`CREATE TABLE ` + quoteIdent(t) + ` (` + strings.Join(defs, ", ") + `)`}

	irows, err := db.Query(`SELECT name, "unique", origin FROM pragma_index_list(?) ORDER BY name`, t)
	if err != nil {
		return nil, err
	}
	type index struct {
		name   string
		unique bool
		origin string
	}
	var indexes []index
	for irows.Next() {
		var ix index
		if err := irows.Scan(&ix.name, &ix.unique, &ix.origin); err != nil {
			irows.Close()
			return nil, err
		}
		indexes = append(indexes, ix)
	}
	irows.Close()
	if err := irows.Err(); err != nil {
		return nil, err
	}
	for i, ix := range indexes {
		if ix.origin == "pk" {
			continue
		}
		crows, err := db.Query(`SELECT name FROM pragma_index_info(?) ORDER BY seqno`, ix.name)
		if err != nil {
			return nil, err
		}
		var names []string
		for crows.Next() {
			var n string
			if err := crows.Scan(&n); err != nil {
				crows.Close()
				return nil, err
			}
			names = append(names, quoteIdent(n))
		}
		crows.Close()
		if err := crows.Err(); err != nil {
			return nil, err
		}
		name := ix.name
		if ix.origin != "c" {
			name = fmt.Sprintf("%s_u%d", t, i) // SQLite が名付けた索引（sqlite_autoindex_…）の名前は使わない
		}
		unique := ""
		if ix.unique {
			unique = "UNIQUE "
		}
		stmts = append(stmts, `CREATE `+unique+`INDEX `+quoteIdent(name)+` ON `+quoteIdent(t)+` (`+strings.Join(names, ", ")+`)`)
	}
	return stmts, nil
}

// pgType は、SQLite の列の型を、PostgreSQL の列の型にする
func pgType(t string) (string, error) {
	switch strings.ToUpper(t) {
	case "INTEGER":
		return "BIGINT", nil
	case "REAL":
		return "DOUBLE PRECISION", nil
	case "TEXT":
		return textPG, nil
	case "BLOB":
		return "BYTEA", nil
	}
	return "", fmt.Errorf("type %q has no PostgreSQL type", t)
}

// markWritten は、バックアップの時点のあとの最初の書き込みで、書かれた時刻を matomezu_meta の written_at に残す
// （常駐が立つときに、前の毎日の分のあとに書かれたかを見る。SQLite はファイルの時刻で見る）
func (s *sqlStorage) markWritten() {
	if !s.pg.unmarked.CompareAndSwap(true, false) {
		return
	}
	at := time.Now().UTC().Format(time.RFC3339Nano)
	if _, err := s.db.DB.Exec(`INSERT INTO `+metaTable+` (key, value) VALUES ('written_at', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, at); err != nil {
		s.pg.unmarked.Store(true)
	}
}

// WrittenSinceBackup は、PostgreSQL のデータベース store が、dir の最後の毎日の分（今すぐ取った物も）より後に書かれたか（ChangedSinceBackup の PostgreSQL の物）
func WrittenSinceBackup(store Storage, dir string) (bool, error) {
	last, err := lastDailyBackup(dir)
	if err != nil || last.IsZero() {
		return true, err
	}
	s, ok := store.(*sqlStorage)
	if !ok || s.pg == nil {
		return true, nil
	}
	var v string
	if err := s.db.QueryRow(`SELECT value FROM ` + metaTable + ` WHERE key = 'written_at'`).Scan(&v); errors.Is(err, sql.ErrNoRows) {
		return false, nil // 表を作ってから書いていない
	} else if err != nil {
		return true, err
	}
	at, err := time.Parse(time.RFC3339Nano, v)
	if err != nil {
		return true, nil
	}
	return at.After(last.Add(time.Second)), nil
}
