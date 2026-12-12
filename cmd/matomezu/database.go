package main

import (
	"errors"
	"fmt"

	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/storage"
)

// databaseOf は、保管庫フォルダの database.json が指すデータベース（無ければ内部の SQLite）
func databaseOf(h *home.Home) (storage.Database, error) {
	s, err := h.ReadDatabaseSettings()
	if err != nil {
		return storage.Database{}, err
	}
	db, err := storage.ParseDatabase(s.URL, h.DataPath())
	if err != nil {
		return storage.Database{}, fmt.Errorf("%s: %w", h.DatabaseSettingsPath(), err)
	}
	return db, nil
}

// postgresOptions は、このホストの常駐が PostgreSQL のデータベースを開くときに渡す物
func postgresOptions(h *home.Home) storage.PostgresOptions {
	return storage.PostgresOptions{SearchPath: h.SearchIndexPath(), BackupsDir: h.BackupsDir()}
}

// openStore は、常駐のデータベース db を開く。dirty は、前の毎日の分のあとに書き込みがあったか
func openStore(h *home.Home, db storage.Database) (store storage.Storage, dirty bool, err error) {
	if db.IsPostgres() {
		store, err := db.OpenPostgres(postgresOptions(h))
		if err != nil {
			return nil, false, fmt.Errorf("open the database %s: %w", db, err)
		}
		dirty, err := storage.WrittenSinceBackup(store, h.BackupsDir())
		if err != nil {
			store.Close()
			return nil, false, err
		}
		return store, dirty, nil
	}
	// 毎日の分を取るかは、開く前のファイルの時刻で見る（開くと整えるので変わる）
	dirty, err = storage.ChangedSinceBackup(db.SQLite, h.BackupsDir())
	if err != nil {
		return nil, false, err
	}
	store, err = storage.OpenSQLiteWith(db.SQLite, storage.OpenOptions{BackupsDir: h.BackupsDir(), Tidy: true})
	return store, dirty, err
}

// lostOf は、データベースがつながりを失ったときに閉じる（失うことの無いデータベースは nil）
func lostOf(store storage.Storage) <-chan struct{} {
	if l, ok := store.(interface{ Lost() <-chan struct{} }); ok {
		return l.Lost()
	}
	return nil
}

type dbCmd struct {
	Init dbInitCmd `cmd:"" help:"Make matomezu's tables in a PostgreSQL database (postgres://...), for the server to keep its data there. The database, and the schema of ?search_path=<schema>, are made when they are not there yet. Write the connection string in database.json in the vault folder to use it."`
}

type dbInitCmd struct {
	URL string `arg:"" name:"connection-string" help:"The database, such as postgres://matomezu@db.example.com:5432/matomezu (the password can also come from ~/.pgpass or PGPASSWORD)."`
}

func (c *dbInitCmd) Run() error {
	db, err := storage.ParseDatabase(c.URL, "")
	if err != nil {
		return err
	}
	if !db.IsPostgres() {
		return fmt.Errorf("matomezu db init makes tables in PostgreSQL: give a postgres:// database (SQLite files are made when the server starts)")
	}
	switch err := db.InitPostgres(); {
	case errors.Is(err, storage.ErrSchemaExists):
		return fmt.Errorf("%s has matomezu's tables already", db)
	case errors.Is(err, storage.ErrForeignTables):
		return fmt.Errorf("%s has other tables: give a new database, or a new schema with ?search_path=<schema>, for matomezu", db)
	case errors.Is(err, storage.ErrNoPrivilege):
		return fmt.Errorf("could not make the place for %s: %w", db, err)
	case errors.Is(err, storage.ErrOldPostgres):
		return fmt.Errorf("%s: matomezu needs PostgreSQL 15 or newer", db)
	case err != nil:
		return fmt.Errorf("could not make the tables in %s: %w", db, err)
	}
	h, err := openHome()
	if err != nil {
		return err
	}
	fmt.Printf("Made matomezu's tables in %s.\nTo use it, write {\"url\": \"<the connection string>\"} in %s and start the server again (matomezu stop, then matomezu start).\n", db, h.DatabaseSettingsPath())
	return nil
}
