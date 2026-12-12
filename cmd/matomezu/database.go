package main

import (
	"errors"
	"fmt"

	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/peer"
	"github.com/umaxyon/matomezu/internal/storage"
)

// databaseOf は、保管庫フォルダの database.json が指す置き場（無ければ内部の SQLite）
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

// postgresOptions は、このホストの常駐が PostgreSQL の置き場を開くときに渡す物
func postgresOptions(h *home.Home) (storage.PostgresOptions, error) {
	id, err := peer.LoadOrCreate(h.HostKeyPath())
	if err != nil {
		return storage.PostgresOptions{}, err
	}
	return storage.PostgresOptions{Host: id.HostID, SearchPath: h.SearchIndexPath(), BackupsDir: h.BackupsDir()}, nil
}

// openStore は、常駐の置き場 db を開く。dirty は、前の毎日の分のあとに書き込みがあったか（PostgreSQL では見られないので、あった物とする）
func openStore(h *home.Home, db storage.Database) (store storage.Storage, dirty bool, err error) {
	if db.Postgres != "" {
		o, err := postgresOptions(h)
		if err != nil {
			return nil, false, err
		}
		store, err := storage.OpenPostgres(db.Postgres, o)
		if err != nil {
			return nil, false, fmt.Errorf("open the database %s: %w", storage.MaskDatabase(db.Postgres), err)
		}
		return store, true, nil
	}
	// 毎日の分を取るかは、開く前のファイルの時刻で見る（開くと整えるので変わる）
	dirty, err = storage.ChangedSinceBackup(db.SQLite, h.BackupsDir())
	if err != nil {
		return nil, false, err
	}
	store, err = storage.OpenSQLiteWith(db.SQLite, storage.OpenOptions{BackupsDir: h.BackupsDir(), Tidy: true})
	return store, dirty, err
}

// lostOf は、置き場がつながりを失ったときに閉じる（失うことの無い置き場は nil）
func lostOf(store storage.Storage) <-chan struct{} {
	if l, ok := store.(interface{ Lost() <-chan struct{} }); ok {
		return l.Lost()
	}
	return nil
}

type dbCmd struct {
	Init dbInitCmd `cmd:"" help:"Make matomezu's tables in an empty PostgreSQL database (postgres://...), for the server to keep its data there. Write the connection string in database.json in the vault folder to use it."`
}

type dbInitCmd struct {
	URL string `arg:"" name:"connection-string" help:"The database, such as postgres://matomezu@db.example.com:5432/matomezu (the password can also come from ~/.pgpass or PGPASSWORD)."`
}

func (c *dbInitCmd) Run() error {
	db, err := storage.ParseDatabase(c.URL, "")
	if err != nil {
		return err
	}
	if db.Postgres == "" {
		return fmt.Errorf("matomezu db init makes tables in PostgreSQL: give a postgres:// database (SQLite files are made when the server starts)")
	}
	shown := storage.MaskDatabase(db.Postgres)
	switch err := storage.InitPostgres(db.Postgres); {
	case errors.Is(err, storage.ErrSchemaExists):
		return fmt.Errorf("%s has matomezu's tables already", shown)
	case errors.Is(err, storage.ErrForeignTables):
		return fmt.Errorf("%s has other tables: make an empty database for matomezu", shown)
	case errors.Is(err, storage.ErrOldPostgres):
		return fmt.Errorf("%s: matomezu needs PostgreSQL 15 or newer", shown)
	case err != nil:
		return fmt.Errorf("could not make the tables in %s: %w", shown, err)
	}
	h, err := openHome()
	if err != nil {
		return err
	}
	fmt.Printf("Made matomezu's tables in %s.\nTo use it, write {\"url\": \"<the connection string>\"} in %s and start the server again (matomezu stop, then matomezu start).\n", shown, h.DatabaseSettingsPath())
	return nil
}
