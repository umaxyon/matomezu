package storage

import (
	"database/sql"
	"errors"
	neturl "net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// PostgreSQL の表の形は、最新まで移し替えた SQLite の表の形と同じ（表・列・主キー・索引の名前と列）
func TestPostgresSchemaMatchesSQLite(t *testing.T) {
	url := pgURL(t)
	if err := InitPostgres(url); err != nil {
		t.Fatal(err)
	}
	fresh, cleanup, err := freshSQLite(DataVersion(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer cleanup()
	_, want, err := pgSchema(fresh.db)
	if err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("pgx", url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	got, err := pgTables(&conn{DB: db, pg: true})
	if err != nil {
		t.Fatal(err)
	}
	want = append(want, metaTable)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Fatalf("tables:\n got %v\nwant %v", got, want)
	}
	for _, table := range want {
		if table == metaTable {
			continue
		}
		var sqliteCols, pgCols []string
		rows, _ := fresh.db.Query(`SELECT name FROM pragma_table_info(?) ORDER BY cid`, table)
		for rows.Next() {
			var n string
			rows.Scan(&n)
			sqliteCols = append(sqliteCols, n)
		}
		rows.Close()
		rows, _ = db.Query(`SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 ORDER BY ordinal_position`, table)
		for rows.Next() {
			var n string
			rows.Scan(&n)
			pgCols = append(pgCols, n)
		}
		rows.Close()
		if !slices.Equal(sqliteCols, pgCols) {
			t.Errorf("%s columns: SQLite %v, PostgreSQL %v", table, sqliteCols, pgCols)
		}
	}
}

// 表を作るのは、表の無い database だけ（matomezu の表があれば ErrSchemaExists、ほかの表があれば ErrForeignTables）
func TestInitPostgresOnlyIntoAnEmptyDatabase(t *testing.T) {
	url := pgURL(t)
	if err := InitPostgres(url); err != nil {
		t.Fatal(err)
	}
	if err := InitPostgres(url); !errors.Is(err, ErrSchemaExists) {
		t.Fatalf("init twice: %v", err)
	}
	other := pgURL(t)
	db, _ := sql.Open("pgx", other)
	defer db.Close()
	if _, err := db.Exec(`CREATE TABLE customers (id int)`); err != nil {
		t.Fatal(err)
	}
	if err := InitPostgres(other); !errors.Is(err, ErrForeignTables) {
		t.Fatalf("init beside other tables: %v", err)
	}
}

func TestOpenPostgresRefusesNewerData(t *testing.T) {
	url := pgURL(t)
	if err := InitPostgres(url); err != nil {
		t.Fatal(err)
	}
	db, _ := sql.Open("pgx", url)
	defer db.Close()
	if _, err := db.Exec(`UPDATE ` + metaTable + ` SET value = '9999' WHERE key = 'form'`); err != nil {
		t.Fatal(err)
	}
	if _, err := openPGForTest(t, url); !errors.Is(err, ErrNewerData) {
		t.Fatalf("open the data of a newer form: %v", err)
	}
}

// 開くのは matomezu の表があるデータベース（表が無ければ ErrNoSchema）。ほかの表があっても開け、
// 写す・移し替える・リストアするときも、ほかの表は触らない
func TestOpenPostgresBesideOtherTables(t *testing.T) {
	empty := pgURL(t)
	if _, err := openPGForTest(t, empty); !errors.Is(err, ErrNoSchema) {
		t.Fatalf("opened an empty database: %v", err)
	}
	url := pgURL(t)
	if err := InitPostgres(url); err != nil {
		t.Fatal(err)
	}
	db, _ := sql.Open("pgx", url)
	defer db.Close()
	if _, err := db.Exec(`CREATE TABLE customers (id int)`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO customers VALUES (7)`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`CREATE TABLE rec_99 (id int, version int)`); err != nil { // 種類の表と同じ名前の形の、ほかの表
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO rec_99 VALUES (9, 1)`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`CREATE TABLE notes (id int, version int)`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO notes VALUES (1, 1)`); err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	backups := filepath.Join(dir, "backups")
	opts := PostgresOptions{SearchPath: filepath.Join(dir, "search.db"), BackupsDir: backups, TempDir: t.TempDir()}
	s, err := OpenPostgres(url, opts)
	if err != nil {
		t.Fatalf("open beside other tables: %v", err)
	}
	src := fill(t, sqliteAt(t, filepath.Join(dir, "src.db")))
	if err := Copy(s, src); err != nil {
		t.Fatal(err)
	}
	back, err := OpenSQLite(filepath.Join(dir, "back.db"))
	if err != nil {
		t.Fatal(err)
	}
	if err := Copy(back, s); err != nil {
		t.Fatalf("copy out beside other tables: %v", err)
	}
	back.Close()
	s.Close()
	if _, err := RestorePostgres(url, opts, backups, filepath.Join(dir, "back.db"), time.Date(2026, 12, 12, 0, 0, 0, 0, time.UTC)); err != nil {
		t.Fatalf("restore beside other tables: %v", err)
	}
	fresh, cleanup, err := freshSQLite(DataVersion(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer cleanup()
	if err := rebuildPG(&conn{DB: db, pg: true}, fresh); err != nil { // 形の移し替えが表を作り直すところ
		t.Fatalf("rebuild beside other tables: %v", err)
	}
	var id, version int
	if err := db.QueryRow(`SELECT id FROM customers`).Scan(&id); err != nil || id != 7 {
		t.Fatalf("the other table after copy, restore and upgrade: %d, %v", id, err)
	}
	if err := db.QueryRow(`SELECT version FROM notes`).Scan(&version); err != nil || version != 1 {
		t.Fatalf("the version of the other table: %d, %v", version, err)
	}
	if err := db.QueryRow(`SELECT version FROM rec_99`).Scan(&version); err != nil || version != 1 {
		t.Fatalf("the other table named like a kind's: %d, %v", version, err)
	}
}

// init は、database もスキーマも、作る権限が無ければ、管理者に頼む SQL を添えて断る
func TestInitPostgresWithoutPrivilege(t *testing.T) {
	base := pgURL(t)
	admin, _ := sql.Open("pgx", base)
	defer admin.Close()
	if _, err := admin.Exec(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nopriv') THEN CREATE ROLE nopriv LOGIN; END IF; END $$`); err != nil {
		t.Fatal(err)
	}
	as := func(path, query string) string {
		u, err := neturl.Parse(base)
		if err != nil {
			t.Fatal(err)
		}
		u.User = neturl.User("nopriv")
		if path != "" {
			u.Path = "/" + path
		}
		if query != "" {
			u.RawQuery += "&" + query
		}
		return u.String()
	}
	err := InitPostgres(as("", "search_path=mine"))
	if !errors.Is(err, ErrNoPrivilege) || !strings.Contains(err.Error(), `CREATE SCHEMA "mine" AUTHORIZATION "nopriv"`) {
		t.Fatalf("make a schema without the privilege: %v", err)
	}
	err = InitPostgres(as("not_there_db", ""))
	if !errors.Is(err, ErrNoPrivilege) || !strings.Contains(err.Error(), `CREATE DATABASE "not_there_db" OWNER "nopriv"`) {
		t.Fatalf("make a database without the privilege: %v", err)
	}
}

// 1 つのスキーマを開けるのは 1 つの常駐だけ。閉じれば次が開ける
func TestOpenPostgresOneResident(t *testing.T) {
	url := pgURL(t)
	if err := InitPostgres(url); err != nil {
		t.Fatal(err)
	}
	first, err := openPGForTest(t, url)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := openPGForTest(t, url); !errors.Is(err, ErrInUse) {
		t.Fatalf("opened twice: %v", err)
	}
	first.Close()
	again, err := openPGForTest(t, url)
	if err != nil {
		t.Fatalf("open after close: %v", err)
	}
	again.Close()
}

// 1 つの database に、人ごとのスキーマ（search_path）でデータベースをいくつも置ける。init はスキーマが無ければ作る。
// 開くのはスキーマごとに 1 つの常駐。search_path のスキーマが無ければ、次のスキーマに落ちずに断る
func TestPostgresSchemaPerPerson(t *testing.T) {
	base := pgURL(t)
	alice, bob := base+"&search_path=alice", base+"&search_path=bob"
	if _, err := openPGForTest(t, alice); !errors.Is(err, ErrNoSearchSchema) {
		t.Fatalf("opened a schema that is not there: %v", err)
	}
	if _, err := openPGForTest(t, base+"&search_path=alice,public"); !errors.Is(err, ErrNoSearchSchema) {
		t.Fatalf("fell to public: %v", err)
	}
	for _, u := range []string{alice, bob} {
		if err := InitPostgres(u); err != nil {
			t.Fatal(err)
		}
	}
	a, err := openPGForTest(t, alice)
	if err != nil {
		t.Fatal(err)
	}
	defer a.Close()
	b, err := openPGForTest(t, bob)
	if err != nil {
		t.Fatalf("open the other schema: %v", err)
	}
	defer b.Close()
	if _, err := openPGForTest(t, alice); !errors.Is(err, ErrInUse) {
		t.Fatalf("opened one schema twice: %v", err)
	}
	fill(t, a)
	if ps, err := b.Pages(); err != nil || len(ps) != 0 {
		t.Fatalf("pages of the other schema: %+v, %v", ps, err)
	}
	db, _ := sql.Open("pgx", base)
	defer db.Close()
	var n int
	if err := db.QueryRow(`SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("tables in public: %d, %v", n, err)
	}
}

// init は、database が無ければ作る（名前がパスに在っても、引数の dbname に在っても）
func TestInitPostgresMakesTheDatabase(t *testing.T) {
	base := pgURL(t)
	u, err := neturl.Parse(base)
	if err != nil {
		t.Fatal(err)
	}
	name := strings.TrimPrefix(u.Path, "/") + "_made"
	u.Path = "/" + name
	admin, err := sql.Open("pgx", testPG.admin)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		admin.Exec(`DROP DATABASE IF EXISTS ` + name + ` WITH (FORCE)`)
		admin.Close()
	})
	byQuery := *u
	byQuery.Path = ""
	byQuery.RawQuery += "&dbname=" + name
	for _, url := range []string{u.String(), byQuery.String()} {
		if _, err := admin.Exec(`DROP DATABASE IF EXISTS ` + name + ` WITH (FORCE)`); err != nil {
			t.Fatal(err)
		}
		if err := InitPostgres(url); err != nil {
			t.Fatal(err)
		}
		s, err := openPGForTest(t, url)
		if err != nil {
			t.Fatal(err)
		}
		s.Close()
	}
}

// 接続文字列に database の名前が無ければ、サーバーがつなごうとする、利用者と同じ名前の database を作る
func TestInitPostgresMakesTheDatabaseNamedAfterTheUser(t *testing.T) {
	base := pgURL(t)
	admin, err := sql.Open("pgx", testPG.admin)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		admin.Exec(`DROP DATABASE IF EXISTS maker WITH (FORCE)`)
		admin.Exec(`DROP ROLE IF EXISTS maker`)
		admin.Close()
	})
	if _, err := admin.Exec(`CREATE ROLE maker LOGIN CREATEDB`); err != nil {
		t.Fatal(err)
	}
	u, err := neturl.Parse(base)
	if err != nil {
		t.Fatal(err)
	}
	u.User = neturl.User("maker")
	u.Path = ""
	if err := InitPostgres(u.String()); err != nil {
		t.Fatal(err)
	}
	s, err := openPGForTest(t, u.String())
	if err != nil {
		t.Fatal(err)
	}
	s.Close()
	var n int
	if err := admin.QueryRow(`SELECT count(*) FROM pg_database WHERE datname = 'maker'`).Scan(&n); err != nil || n != 1 {
		t.Fatalf("databases named after the user: %d, %v", n, err)
	}
}

// SQLite から PostgreSQL へ、PostgreSQL から SQLite へ写しても、行は同じ（版も時刻も）
func TestCopyBetweenSQLiteAndPostgres(t *testing.T) {
	dir := t.TempDir()
	src := fill(t, sqliteAt(t, filepath.Join(dir, "src.db")))
	url := pgURL(t)
	if err := InitPostgres(url); err != nil {
		t.Fatal(err)
	}
	pg, err := openPGForTest(t, url)
	if err != nil {
		t.Fatal(err)
	}
	defer pg.Close()
	if err := Copy(pg, src); err != nil {
		t.Fatal(err)
	}
	back, err := OpenSQLite(filepath.Join(dir, "back.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer back.Close()
	if err := Copy(back, pg); err != nil {
		t.Fatal(err)
	}
	want, got := tableRows(t, src), tableRows(t, back)
	for n, rows := range want {
		if !slices.Equal(rows, got[n]) {
			t.Errorf("%s:\n got %v\nwant %v", n, got[n], rows)
		}
	}
	found, err := pg.Find("x:ticket", Query{Where: []Cond{{Key: "lane", Op: "eq", Value: "l1"}}})
	if err != nil || len(found) != 1 {
		t.Fatalf("find in PostgreSQL: %+v, %v", found, err)
	}
}

// PostgreSQL のデータベースのバックアップは、SQLite の 1 ファイル（開くと同じ行がある）
func TestPostgresBackupIsAnSQLiteFile(t *testing.T) {
	dir := t.TempDir()
	src := fill(t, sqliteAt(t, filepath.Join(dir, "src.db")))
	url := pgURL(t)
	if err := InitPostgres(url); err != nil {
		t.Fatal(err)
	}
	pg, err := openPGForTest(t, url)
	if err != nil {
		t.Fatal(err)
	}
	defer pg.Close()
	if err := Copy(pg, src); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "backup.db")
	if err := pg.BackupTo(path); err != nil {
		t.Fatal(err)
	}
	if f, err := FormOf(path); err != nil || f != DataVersion() {
		t.Fatalf("form of the backup: %d, %v", f, err)
	}
	b, err := OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	defer b.Close()
	want, got := tableRows(t, src), tableRows(t, b)
	for n, rows := range want {
		if !slices.Equal(rows, got[n]) {
			t.Errorf("%s:\n got %v\nwant %v", n, got[n], rows)
		}
	}
}

// 形の古い PostgreSQL のデータベースは、開くときに最新の形に移し替わる（データは残る。前のデータはバックアップに）
func TestOpenPostgresUpgradesAnOldForm(t *testing.T) {
	checkPostgresUpgrade(t, DataVersion()-1)
	if DataVersion()-1 != beforeDropOpened {
		checkPostgresUpgrade(t, beforeDropOpened)
	}
}

func checkPostgresUpgrade(t *testing.T, form int) {
	t.Helper()
	url := pgURL(t)
	old, cleanup, err := freshSQLite(form, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer cleanup()
	if form == beforeDropOpened {
		if _, err := old.db.Exec(`INSERT INTO opened VALUES ('b1', 'recent')`); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := old.db.Exec(`INSERT INTO pages (id, body, version, updated_at) VALUES ('p1', '{"id":"p1"}', 3, '2026-12-12T00:00:00.000Z')`); err != nil {
		t.Fatal(err)
	}
	db, _ := sql.Open("pgx", url)
	defer db.Close()
	c := &conn{DB: db, pg: true}
	if err := rebuildPG(c, old); err != nil {
		t.Fatal(err)
	}
	backups := t.TempDir()
	tmp := t.TempDir()
	s, err := OpenPostgres(url, PostgresOptions{SearchPath: filepath.Join(t.TempDir(), "s.db"), BackupsDir: backups, TempDir: tmp})
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if f, err := pgForm(c); err != nil || f != DataVersion() {
		t.Fatalf("form after open: %d, %v", f, err)
	}
	var dropped bool
	if err := c.QueryRow(`SELECT to_regclass('opened') IS NULL`).Scan(&dropped); err != nil || !dropped {
		t.Fatalf("opened dropped = %v, %v", dropped, err)
	}
	ps, err := s.Pages()
	if err != nil || len(ps) != 1 || ps[0].Version != 3 {
		t.Fatalf("pages after the upgrade: %+v, %v", ps, err)
	}
	es, err := ListBackups(backups)
	if err != nil || len(es) != 1 || es[0].Kind != BackupBeforeForm {
		t.Fatalf("backups: %+v, %v", es, err)
	}
	if left, err := os.ReadDir(tmp); err != nil || len(left) != 0 {
		t.Fatalf("temp after the upgrade: %v, %v", left, err)
	}
}

// ロックを持つつなぎが切れたら Lost が閉じる
func TestPostgresLostWhenTheConnectionDies(t *testing.T) {
	url := pgURL(t)
	if err := InitPostgres(url); err != nil {
		t.Fatal(err)
	}
	s, err := openPGForTest(t, url)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	lost := s.(*sqlStorage).Lost()
	db, _ := sql.Open("pgx", url)
	defer db.Close()
	if _, err := db.Exec(`SELECT pg_terminate_backend(pid) FROM pg_locks WHERE locktype = 'advisory' AND classid = $1`, pgLockClass); err != nil {
		t.Fatal(err)
	}
	<-lost
}

// PostgreSQL へのリストア: 中身はバックアップの物になり、版は前のデータのどの版よりも大きく、前のデータは「戻す前」のバックアップに残る
func TestRestorePostgres(t *testing.T) {
	dir := t.TempDir()
	backups := filepath.Join(dir, "backups")
	url := pgURL(t)
	if err := InitPostgres(url); err != nil {
		t.Fatal(err)
	}
	tmp := t.TempDir()
	opts := PostgresOptions{SearchPath: filepath.Join(dir, "search.db"), TempDir: tmp}
	s, err := OpenPostgres(url, opts)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Apply(Batch{Pages: []RowWrite{row("p1", 0, `{"id":"p1","v":"old"}`)}}); err != nil {
		t.Fatal(err)
	}
	e, err := TakeBackup(s, backups, BackupManual, t0)
	if err != nil {
		t.Fatal(err)
	}
	for base := int64(1); base <= 3; base++ {
		if err := s.Apply(Batch{Pages: []RowWrite{row("p1", base, `{"id":"p1","v":"new"}`)}}); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.Apply(Batch{Pages: []RowWrite{row("p2", 0, `{"id":"p2"}`)}}); err != nil {
		t.Fatal(err)
	}
	s.Close()
	before, err := RestorePostgres(url, opts, backups, filepath.Join(backups, e.Name), t0.Add(time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	s, err = OpenPostgres(url, opts)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	ps, _ := s.Pages()
	if len(ps) != 1 || string(ps[0].Body) != `{"id":"p1","v":"old"}` || ps[0].Version <= 4 {
		t.Fatalf("restored pages: %+v", ps)
	}
	b, err := OpenSQLite(before)
	if err != nil {
		t.Fatal(err)
	}
	defer b.Close()
	if ps, _ := b.Pages(); len(ps) != 2 || string(ps[0].Body) != `{"id":"p1","v":"new"}` {
		t.Fatalf("before restore: %+v", ps)
	}
	// 前のデータにだけ在ったページを同じ id で作り直すと、版はその続きから
	if gone, err := s.GoneVersions([]string{"p2"}); err != nil || gone["p2"] != 1 {
		t.Fatalf("last version of the page made after the backup: %v, %v", gone, err)
	}
	if left, err := os.ReadDir(tmp); err != nil || len(left) != 0 {
		t.Fatalf("temp after restore: %v, %v", left, err)
	}
}

// sqliteAt は、PostgreSQL で流していても SQLite のファイルを開く（テストの終わりに閉じる）
func sqliteAt(t *testing.T, path string) Storage {
	t.Helper()
	s, err := OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}

// openFreshPG は、表を作った空の database を、テストのホストのデータベースとして開く（テストの終わりに閉じる）
func openFreshPG(t *testing.T) Storage {
	t.Helper()
	url := pgURL(t)
	if err := InitPostgres(url); err != nil {
		t.Fatal(err)
	}
	s, err := openPGForTest(t, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}

// 文字の並びは SQLite と同じ（バイトの順。PostgreSQL の既定の照合順序なら "a" が "B" より前に来る）
func TestPostgresSortsTextLikeSQLite(t *testing.T) {
	pg := openFreshPG(t)
	lite := sqliteAt(t, filepath.Join(t.TempDir(), "data.db"))
	ids := []string{"a", "B", "あ", "_", "Z1", "z"}
	for _, s := range []Storage{pg, lite} {
		var b Batch
		for _, id := range ids {
			b.Pages = append(b.Pages, row(id, 0, `{"id":"`+id+`"}`))
		}
		if err := s.Apply(b); err != nil {
			t.Fatal(err)
		}
	}
	order := func(s Storage) []string {
		rows, err := s.(*sqlStorage).db.Query(`SELECT id FROM pages WHERE id > ? ORDER BY id`, "A")
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		var out []string
		for rows.Next() {
			var id string
			rows.Scan(&id)
			out = append(out, id)
		}
		return out
	}
	if got, want := order(pg), order(lite); !slices.Equal(got, want) {
		t.Fatalf("postgres %q, sqlite %q", got, want)
	}
}

// バックアップは、取り始めた時点の写し: 写す口を開いたあとに常駐が書いても、写しには入らず、常駐の書き込みも待たない
func TestPostgresBackupReadsOneMoment(t *testing.T) {
	pg := openFreshPG(t)
	s := pg.(*sqlStorage)
	if err := pg.Apply(Batch{Pages: []RowWrite{row("p1", 0, `{"id":"p1"}`)}}); err != nil {
		t.Fatal(err)
	}
	from, done, err := s.snapshot()
	if err != nil {
		t.Fatal(err)
	}
	defer done()
	var before int
	if err := from.(*txn).QueryRow(`SELECT COUNT(*) FROM pages`).Scan(&before); err != nil {
		t.Fatal(err)
	}
	wrote := make(chan error, 1)
	go func() {
		wrote <- pg.Apply(Batch{Pages: []RowWrite{row("p2", 0, `{"id":"p2"}`)}, Folders: []RowWrite{row("b1", 0, `{"folderRole":"book","id":"b1","lineup":[{"kind":"page","id":"p2"}]}`)}})
	}()
	select {
	case err := <-wrote:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("the write waited for the backup")
	}
	var pages, books int
	from.(*txn).QueryRow(`SELECT COUNT(*) FROM pages`).Scan(&pages)
	from.(*txn).QueryRow(`SELECT COUNT(*) FROM folders WHERE id = 'b1'`).Scan(&books)
	if pages != before || books != 0 {
		t.Fatalf("the backup saw the later write: pages %d (was %d), b1 %d", pages, before, books)
	}
}
