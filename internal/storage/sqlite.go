package storage

import (
	"database/sql"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite" // C を使わない SQLite（OS ごとの実行ファイルを 1 台から作れる）
)

// OpenSQLite は path の SQLite を開き（無ければ作り）、表の形を最新にする
func OpenSQLite(path string) (Storage, error) { return OpenSQLiteWith(path, OpenOptions{}) }

// OpenOptions は、常駐が開くときだけ行う事
type OpenOptions struct {
	// BackupsDir は、表の形を移し替える前に、今のデータベースの写しを置くフォルダ（空なら写さない）
	BackupsDir string
	// Tidy は、開いたあとに、探す文字の索引をまとめ直し、空いた所を詰め、WAL を本体に書き戻すか
	Tidy bool
}

// OpenSQLiteWith は OpenSQLite に、常駐が開くときだけ行う事 o を足した物
func OpenSQLiteWith(path string, o OpenOptions) (Storage, error) {
	s, err := openSQLiteAt(path, DataVersion(), o.BackupsDir)
	if err != nil {
		return nil, err
	}
	if o.Tidy {
		if err := tidy(s.db.DB); err != nil {
			s.Close()
			return nil, err
		}
	}
	if path != ":memory:" {
		s.db.mark = newBackupMark(fileMark{path: path + markFileSuffix})
	}
	return s, nil
}

// openSQLiteAt は path の SQLite を開き（無ければ作り）、表の形を形 form まで移し替える（backups は migrateTo と同じ）
func openSQLiteAt(path string, form int, backups string) (*sqlStorage, error) {
	if path != ":memory:" {
		makeDataPrivate(path)
	}
	// 道筋はそのまま渡す（file: の URI にすると、Windows の \ の道筋の読み方が変わる）
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1) // 書くのは常駐 1 つ。つなぎを 1 本にして、書く順を 1 列にする
	db.SetConnMaxIdleTime(0)
	for _, p := range []string{`PRAGMA busy_timeout = 5000`, `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON`} {
		if _, err := db.Exec(p); err != nil {
			db.Close()
			return nil, err
		}
	}
	if err := migrateTo(db, backups, form); err != nil {
		db.Close()
		return nil, err
	}
	c := &conn{DB: db}
	s := &sqlStorage{db: c, search: c}
	if err := s.loadKinds(); err != nil {
		db.Close()
		return nil, err
	}
	return s, nil
}

// tidy は、探す文字の索引の細切れをまとめ直し（書き足すたびに細切れが溜まり、データベースの半分ほどを占める）、空いた所を詰め、WAL を本体に書き戻す
func tidy(db *sql.DB) error {
	for _, q := range []string{`INSERT INTO search_fts(search_fts) VALUES('optimize')`, `VACUUM`, `PRAGMA wal_checkpoint(TRUNCATE)`} {
		if _, err := db.Exec(q); err != nil {
			return fmt.Errorf("tidy the data (%s): %w", q, err)
		}
	}
	return nil
}

// FormOf は、SQLite のファイル path のデータの形の番号（PRAGMA user_version）。ファイルの頭の 60〜63 バイト目を読むだけで、開かない（開くと WAL の付き物ができる）
func FormOf(path string) (int, error) {
	f, err := os.Open(path)
	if err != nil {
		return 0, err
	}
	defer f.Close()
	head := make([]byte, 100)
	if _, err := io.ReadFull(f, head); err != nil {
		return 0, fmt.Errorf("%s is not a matomezu data file: %w", path, err)
	}
	if string(head[:16]) != "SQLite format 3\x00" {
		return 0, fmt.Errorf("%s is not a matomezu data file", path)
	}
	return int(binary.BigEndian.Uint32(head[60:64])), nil
}

// CopyData は、閉じている SQLite のファイル src（WAL の中の書き込みも）を、無いファイル dst へ写す。移し替えない
func CopyData(src, dst string) error {
	db, err := sql.Open("sqlite", src)
	if err != nil {
		return err
	}
	defer db.Close()
	return vacuumInto(db, dst)
}

// CopyDataTemp は、データのファイル src を tempDir の下の一時フォルダに写す。drop で消す。tempDir が空なら誤り
func CopyDataTemp(src, tempDir, prefix string) (copied string, drop func(), err error) {
	if tempDir == "" {
		return "", nil, errors.New("no folder for temp files")
	}
	dir, err := os.MkdirTemp(tempDir, prefix)
	if err != nil {
		return "", nil, err
	}
	drop = func() { os.RemoveAll(dir) }
	copied = filepath.Join(dir, "data.db")
	if err := CopyData(src, copied); err != nil {
		drop()
		return "", nil, err
	}
	return copied, drop, nil
}
