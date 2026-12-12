package storage

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib" // PostgreSQL のドライバ（名前 pgx）
)

// PostgreSQL の置き場の決まり:
// - 表の形は、最新まで移し替えた SQLite の表の形から作る（pgSchema）。移し替えは SQLite の物だけを持ち、
//   形の古い PostgreSQL は、SQLite に写して移し替え、表を作り直して戻す（upgradePG）
// - データの形の番号と、持ち主のホストは、表 matomezu_meta に持つ
// - 1 つの database を使う常駐は 1 つ（アドバイザリーロック）。持ち主でないホストの常駐は断る
// - 探す文字の索引は、常駐の手元の SQLite に置く（起動のたびに SyncSearch で入れ直す物なので）

// metaTable は、PostgreSQL の置き場の、形の番号と持ち主を持つ表
const metaTable = "matomezu_meta"

// MinPostgres は、使える PostgreSQL の版のいちばん古い物（server_version_num）
const MinPostgres = 150000

// pgLockKey は、1 つの database を 1 つの常駐だけが使うためのアドバイザリーロックの鍵（"matomezu" のバイト）
const pgLockKey int64 = 0x6d61746f6d657a75

var (
	// ErrNoSchema は、database に matomezu の表が無いこと（matomezu db init で作る）
	ErrNoSchema = errors.New("the database has no matomezu tables")
	// ErrForeignTables は、database に matomezu の物でない表があること
	ErrForeignTables = errors.New("the database has tables that are not matomezu's")
	// ErrSchemaExists は、表を作ろうとした database に、もう matomezu の表があること
	ErrSchemaExists = errors.New("the database has matomezu tables already")
	// ErrInUse は、ほかの常駐がその database を使っていること
	ErrInUse = errors.New("another matomezu is using the database")
	// ErrOtherHost は、その database がほかのホストの物であること
	ErrOtherHost = errors.New("the database belongs to another matomezu host")
	// ErrOldPostgres は、PostgreSQL の版が古いこと
	ErrOldPostgres = errors.New("the PostgreSQL server is older than 15")
)

// PostgresOptions は、常駐が PostgreSQL を開くときに渡す物
type PostgresOptions struct {
	// Host は、このホストの id（database の持ち主として書き、ほかのホストの物なら断る）
	Host string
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

// InitPostgres は、接続文字列 url の database に matomezu の表を作る（空の database だけ。最新の形で、書庫ホームなどの最初の行も）
func InitPostgres(url string) error {
	db, err := openPG(url)
	if err != nil {
		return err
	}
	defer db.Close()
	c := &conn{DB: db, pg: true}
	tables, err := pgTables(c)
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

// OpenPostgres は、接続文字列 url の PostgreSQL の置き場を開く（形が古ければ移し替える）。
// 返す置き場は、つながりが切れたら Lost を閉じる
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
	var got bool
	if err := lock.QueryRowContext(context.Background(), `SELECT pg_try_advisory_lock($1)`, pgLockKey).Scan(&got); err != nil {
		return failLocked(err)
	}
	if !got {
		return failLocked(ErrInUse)
	}
	c := &conn{DB: db, pg: true}
	if err := checkPGTables(c); err != nil {
		return failLocked(err)
	}
	form, err := pgForm(c)
	if err != nil {
		return failLocked(err)
	}
	if form > DataVersion() {
		return failLocked(fmt.Errorf("the data was written by a newer matomezu (form %d, this one knows %d)", form, DataVersion()))
	}
	if err := checkOwner(c, o.Host); err != nil {
		return failLocked(err)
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

// pgParts は、PostgreSQL の置き場だけが持つ物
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

// Lost は、PostgreSQL の置き場で、つながりが切れたときに閉じる（SQLite の置き場は nil で、閉じない）
func (s *sqlStorage) Lost() <-chan struct{} {
	if s.pg == nil {
		return nil
	}
	return s.pg.lost
}

// closePG は、PostgreSQL の置き場だけが持つ物を閉じる（ロックも放す）
func (s *sqlStorage) closePG() {
	p := s.pg
	p.closeOnce.Do(func() {
		close(p.done)
		p.lock.Close()
		p.lockDB.Close()
		p.searchStore.Close()
	})
}

// pgForm は、PostgreSQL の置き場のデータの形の番号
func pgForm(c *conn) (int, error) {
	var v string
	if err := c.QueryRow(`SELECT value FROM ` + metaTable + ` WHERE key = 'form'`).Scan(&v); err != nil {
		return 0, err
	}
	return strconv.Atoi(v)
}

// checkOwner は、database の持ち主が host か確かめる（まだ無ければ host を持ち主にする）
func checkOwner(c *conn, host string) error {
	var owner string
	err := c.QueryRow(`SELECT value FROM ` + metaTable + ` WHERE key = 'host'`).Scan(&owner)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		_, err := c.Exec(`INSERT INTO `+metaTable+` (key, value) VALUES ('host', ?)`, host)
		return err
	case err != nil:
		return err
	case owner != host:
		return ErrOtherHost
	}
	return nil
}

// pgTables は、つないだスキーマの表の名前
func pgTables(c querier) ([]string, error) {
	rows, err := c.Query(tablesSQL(c))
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

// checkPGTables は、つないだスキーマに matomezu の表があり、ほかの表が無いか確かめる。
// matomezu の表は、matomezu_meta と、種類の表（rec_<番号>）と、最新か前の形の表（表の名前が一つも無ければ ErrNoSchema）
func checkPGTables(c *conn) error {
	tables, err := pgTables(c)
	if err != nil {
		return err
	}
	if !slices.Contains(tables, metaTable) {
		if len(tables) == 0 {
			return ErrNoSchema
		}
		return ErrForeignTables
	}
	own, err := pgOwnTables(c)
	if err != nil {
		return err
	}
	for _, t := range tables {
		if !own[t] && !isKindTable(t) {
			return fmt.Errorf("%w: %s", ErrForeignTables, t)
		}
	}
	return nil
}

// pgOwnTables は、matomezu_meta に書いた、表を作ったときの表の名前（種類の表を除く）
func pgOwnTables(c *conn) (map[string]bool, error) {
	var v string
	if err := c.QueryRow(`SELECT value FROM ` + metaTable + ` WHERE key = 'tables'`).Scan(&v); err != nil {
		return nil, err
	}
	own := map[string]bool{metaTable: true}
	for _, t := range strings.Split(v, ",") {
		own[t] = true
	}
	return own, nil
}

func isKindTable(name string) bool {
	n, ok := strings.CutPrefix(name, "rec_")
	if !ok {
		return false
	}
	_, err := strconv.Atoi(n)
	return err == nil
}

// freshSQLite は、作ったばかりの、形 form の SQLite の置き場（一時のファイル。cleanup で消す）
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
// matomezu_meta の形の番号と表の一覧のほかの行（持ち主・書かれた時刻）は、同じ書き込みの中で残す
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

// upgradePG は、形 form の PostgreSQL の置き場を、手元の SQLite に写して最新の形に移し替え、表を作り直して戻す。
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

func ownerOf(c *conn) (string, error) {
	var owner string
	err := c.QueryRow(`SELECT value FROM ` + metaTable + ` WHERE key = 'host'`).Scan(&owner)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return owner, err
}

// pgSchema は、SQLite の置き場 db の表の形（探す文字の表と種類の表を除く）を、PostgreSQL の CREATE の文にした物と、表の名前。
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

// WrittenSinceBackup は、PostgreSQL の置き場 store が、dir の最後の毎日の分（今すぐ取った物も）より後に書かれたか（ChangedSinceBackup の PostgreSQL の物）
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
