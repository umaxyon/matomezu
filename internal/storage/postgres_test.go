package storage

import (
	"database/sql"
	"errors"
	"path/filepath"
	"slices"
	"testing"
	"time"
)

// PostgreSQL の表の形は、最新まで移し替えた SQLite の表の形と同じ（表・列・主キー・索引の名前と列）
func TestPostgresSchemaMatchesSQLite(t *testing.T) {
	url := pgURL(t)
	if err := InitPostgres(url); err != nil {
		t.Fatal(err)
	}
	fresh, cleanup, err := freshSQLite(DataVersion())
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

// 開くのは matomezu の表だけの database（表が無ければ ErrNoSchema、ほかの表があれば ErrForeignTables）
func TestOpenPostgresRefusesOtherDatabases(t *testing.T) {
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
	if _, err := openPGForTest(t, url); !errors.Is(err, ErrForeignTables) {
		t.Fatalf("opened a database with other tables: %v", err)
	}
}

// 1 つの database を開けるのは 1 つの常駐だけ。閉じれば次が開ける。ほかのホストの常駐は開けない
func TestOpenPostgresOneResidentOneHost(t *testing.T) {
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
	if _, err := OpenPostgres(url, PostgresOptions{Host: "other-host", SearchPath: filepath.Join(t.TempDir(), "s.db")}); !errors.Is(err, ErrOtherHost) {
		t.Fatalf("opened by another host: %v", err)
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

// PostgreSQL の置き場のバックアップは、SQLite の 1 ファイル（開くと同じ行がある）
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

// 形の古い PostgreSQL の置き場は、開くときに最新の形に移し替わる（データは残り、持ち主も残る。前のデータはバックアップに）
func TestOpenPostgresUpgradesAnOldForm(t *testing.T) {
	url := pgURL(t)
	old, cleanup, err := freshSQLite(DataVersion() - 1)
	if err != nil {
		t.Fatal(err)
	}
	defer cleanup()
	if _, err := old.db.Exec(`INSERT INTO pages (id, body, version, updated_at) VALUES ('p1', '{"id":"p1"}', 3, '2026-12-12T00:00:00.000Z')`); err != nil {
		t.Fatal(err)
	}
	db, _ := sql.Open("pgx", url)
	defer db.Close()
	c := &conn{DB: db, pg: true}
	if err := rebuildPG(c, old); err != nil {
		t.Fatal(err)
	}
	if err := checkOwner(c, testHost); err != nil {
		t.Fatal(err)
	}
	backups := t.TempDir()
	s, err := OpenPostgres(url, PostgresOptions{Host: testHost, SearchPath: filepath.Join(t.TempDir(), "s.db"), BackupsDir: backups})
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if f, err := pgForm(c); err != nil || f != DataVersion() {
		t.Fatalf("form after open: %d, %v", f, err)
	}
	ps, err := s.Pages()
	if err != nil || len(ps) != 1 || ps[0].Version != 3 {
		t.Fatalf("pages after the upgrade: %+v, %v", ps, err)
	}
	if owner, _ := ownerOf(c); owner != testHost {
		t.Fatalf("owner after the upgrade: %q", owner)
	}
	es, err := ListBackups(backups)
	if err != nil || len(es) != 1 || es[0].Kind != BackupBeforeForm {
		t.Fatalf("backups: %+v, %v", es, err)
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
	if _, err := db.Exec(`SELECT pg_terminate_backend(pid) FROM pg_locks WHERE locktype = 'advisory' AND objid = $1`, int64(uint32(pgLockKey&0xffffffff))); err != nil {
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
	opts := PostgresOptions{Host: testHost, SearchPath: filepath.Join(dir, "search.db")}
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
	if ps, _ := b.Pages(); len(ps) != 1 || string(ps[0].Body) != `{"id":"p1","v":"new"}` {
		t.Fatalf("before restore: %+v", ps)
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

// openFreshPG は、表を作った空の database を、テストのホストの置き場として開く（テストの終わりに閉じる）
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

// 毎日の分は、PostgreSQL でも、前の分のあとに書いたときだけ取る（立つときに書かれた印で見る）
func TestPostgresWrittenSinceBackup(t *testing.T) {
	dir := t.TempDir()
	url := pgURL(t)
	if err := InitPostgres(url); err != nil {
		t.Fatal(err)
	}
	opts := PostgresOptions{Host: testHost, SearchPath: filepath.Join(dir, "search.db")}
	reopen := func() Storage {
		s, err := OpenPostgres(url, opts)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	s := reopen()
	if dirty, err := WrittenSinceBackup(s, dir); err != nil || !dirty {
		t.Fatalf("no backups yet: %v %v", dirty, err)
	}
	if _, err := TakeBackup(s, dir, BackupDaily, time.Now()); err != nil {
		t.Fatal(err)
	}
	s.Close()
	s = reopen()
	if dirty, err := WrittenSinceBackup(s, dir); err != nil || dirty {
		t.Fatalf("nothing written after the backup: %v %v", dirty, err)
	}
	time.Sleep(1100 * time.Millisecond) // 時刻の比べ方は SQLite と同じく 1 秒の余裕を持つ
	if err := s.Apply(Batch{Pages: []RowWrite{row("p1", 0, `{"id":"p1"}`)}}); err != nil {
		t.Fatal(err)
	}
	s.Close()
	s = reopen()
	defer s.Close()
	if dirty, err := WrittenSinceBackup(s, dir); err != nil || !dirty {
		t.Fatalf("written after the backup: %v %v", dirty, err)
	}
}
