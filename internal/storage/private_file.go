// データのファイルとバックアップを、ほかの OS 利用者が読めないように置く。
// SQLite は権限を選ばずにファイルを作るので、空のファイルを先に作って渡す
package storage

import (
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/umaxyon/matomezu/internal/privatefile"
)

// makeDataPrivate は、これから開くデータのファイル path を本人だけの物にする: 無ければ作り、在れば付き物（-wal・-shm）も直す。
// できなくても断らない（権限を持たないファイルシステムでも、データは開ける。作れない訳は、開くときに SQLite が答える）。
// Windows では、許可はフォルダから継ぐ
func makeDataPrivate(path string) {
	if runtime.GOOS == "windows" {
		return
	}
	if err := privatefile.Create(path); !errors.Is(err, os.ErrExist) {
		return
	}
	// 新しい付き物の権限は、SQLite が本体に合わせる
	for _, side := range []string{"", "-wal", "-shm"} {
		_ = privatefile.Restrict(path + side)
	}
}

// vacuumInto は、db の今の中身を、本人だけの新しいファイル dst へ写す。写せなければ dst を残さない
func vacuumInto(db *sql.DB, dst string) error {
	if err := privatefile.Create(dst); err != nil {
		return err
	}
	if _, err := db.Exec(`VACUUM INTO ?`, dst); err != nil {
		os.Remove(dst)
		return err
	}
	return nil
}

// MakeBackupsPrivate は、置き場 dir に前から在るバックアップを、本人だけの物に直す。フォルダと、バックアップでないファイルは変えない。
// 直せない物があっても、残りを直してから、その訳を返す
func MakeBackupsPrivate(dir string) error {
	files, err := os.ReadDir(dir)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	var errs []error
	for _, f := range files {
		name := f.Name()
		if part, ok := strings.CutSuffix(name, partSuffix); ok { // 取る途中で止まって残った物
			name = strings.TrimPrefix(part, ".")
		}
		// リンクの先は、バックアップとは限らない
		if backupNamePattern.MatchString(name) && f.Type().IsRegular() {
			errs = append(errs, privatefile.Restrict(filepath.Join(dir, f.Name())))
		}
	}
	return errors.Join(errs...)
}
