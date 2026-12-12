package storage

import (
	"fmt"
	"os"
	"path/filepath"
	"time"
)

// RestorePostgres は、止まっている常駐の PostgreSQL のデータベース url の中身を、データのファイル src（dir のバックアップか、書き出したファイル）に置き換える（RestoreData の PostgreSQL の物）。
// 置き換える前に、今のデータを dir に「戻す前」のバックアップ（SQLite の 1 ファイル）として取る。
// 置き換えた物の版は、今のデータの一番大きな版だけ進める。返すのは「戻す前」のバックアップのパス
func RestorePostgres(url string, o PostgresOptions, dir, src string, now time.Time) (string, error) {
	form, err := FormOf(src)
	if err != nil {
		return "", err
	}
	if form > DataVersion() {
		return "", ErrNewerForm
	}
	// src は変えず、一時のフォルダに写して最新の形にする
	tmpDir, err := os.MkdirTemp("", "matomezu-restore-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(tmpDir)
	tmpPath := filepath.Join(tmpDir, "data.db")
	if err := CopyData(src, tmpPath); err != nil {
		return "", err
	}
	from, err := OpenSQLite(tmpPath)
	if err != nil {
		return "", err
	}
	defer from.Close()
	s, err := OpenPostgres(url, o)
	if err != nil {
		return "", err
	}
	defer s.Close()
	top, err := maxVersionIn(s.(*sqlStorage).db)
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", fmt.Errorf("back up the data before restoring: %w", err)
	}
	before := filepath.Join(dir, BackupName(BackupBeforeRestore, now, DataVersion()))
	if err := s.BackupTo(before); err != nil {
		return "", fmt.Errorf("back up the data before restoring: %w", err)
	}
	if err := copyRaising(s, from, top); err != nil {
		return "", err
	}
	return before, PruneBackups(dir, KeepBeforeChange, BackupBeforeRestore)
}
