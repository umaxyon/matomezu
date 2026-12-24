// 本人だけのファイル: データのファイルとバックアップを、ほかの OS 利用者が読めない権限で置く。
// SQLite は権限を選ばずにファイルを作るので、空のファイルを先に作って渡す
package storage

import (
	"database/sql"
	"errors"
	"os"
)

const privateFileMode = 0o600

// createPrivate は、本人だけの空のファイル path を作る。既に在れば、だれの物か分からないので断る
func createPrivate(path string) error {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, privateFileMode)
	if err != nil {
		return err
	}
	return f.Close()
}

// makeDataPrivate は、これから開くデータのファイル path を本人だけの物にする: 無ければ作り、在れば付き物（-wal・-shm）も直す。
// できなくても断らない（権限を持たないファイルシステムでも、データは開ける。作れない訳は、開くときに SQLite が答える）
func makeDataPrivate(path string) {
	if err := createPrivate(path); !errors.Is(err, os.ErrExist) {
		return
	}
	// 新しい付き物の権限は、SQLite が本体に合わせる（Windows では、フォルダから継ぐ）
	for _, side := range []string{"", "-wal", "-shm"} {
		_ = dropOthers(path + side)
	}
}

// dropOthers は、在るファイル path の権限から、本人でない者の分を落とす（本人の分は変えない）
func dropOthers(path string) error {
	st, err := os.Stat(path)
	if err != nil || st.Mode().Perm()&0o077 == 0 {
		return err
	}
	return os.Chmod(path, st.Mode().Perm()&0o700)
}

// MakeBackupsPrivate は、置き場 dir に前から在るバックアップを、本人だけの物に直す。フォルダと、バックアップでないファイルは変えない。
// 直せない物があっても、残りを直してから、その訳を返す
func MakeBackupsPrivate(dir string) error {
	all, err := ListBackups(dir)
	if err != nil {
		return err
	}
	var errs []error
	for _, e := range all {
		// リンクの先は、バックアップとは限らない
		if st, err := os.Lstat(e.Path(dir)); err != nil || !st.Mode().IsRegular() {
			errs = append(errs, err)
			continue
		}
		errs = append(errs, dropOthers(e.Path(dir)))
	}
	return errors.Join(errs...)
}

// vacuumInto は、db の今の中身を、本人だけの新しいファイル dst へ写す。写せなければ dst を残さない
func vacuumInto(db *sql.DB, dst string) error {
	if err := createPrivate(dst); err != nil {
		return err
	}
	if _, err := db.Exec(`VACUUM INTO ?`, dst); err != nil {
		os.Remove(dst)
		return err
	}
	return nil
}
