// Package privatefile は、ほかの OS 利用者が触れないファイルとフォルダを作る・直す・確かめる・書き換える（OS の管理者は除く）。
// いくつものパッケージが共に使う
package privatefile

import (
	"fmt"
	"os"
)

// Create は、ほかの利用者が触れない空のファイル path を作る。既に在れば、だれの物か分からないので断る（os.ErrExist）。
// 権限を付けて作れないときは、ふつうのファイルを作る（守れなければ困る物は、使う側で確かめる）
func Create(path string) error { return create(path) }

// Replace は、path の中身を b にする（無ければ作る）。書きかけを読ませないよう、横の別名（path + ".tmp"）に書いてから置き換える。
// 失敗したら別名のファイルを残さず、前の中身も変えない。Linux と macOS では本人だけが読み書きできる。
// Windows では許可を付けない（置いたフォルダから継ぐ。前のファイルに付けた許可は残らない）
func Replace(path string, b []byte) error {
	tmp := path + ".tmp"
	os.Remove(tmp) // 残っていた別名のファイルの権限を継がない
	err := os.WriteFile(tmp, b, 0o600)
	if err == nil {
		err = os.Rename(tmp, path)
	}
	if err != nil {
		os.Remove(tmp)
	}
	return err
}

// Restrict は、在る path（ファイルかフォルダ。Windows ではファイルだけ）を、ほかの利用者が触れないように直す（リンクなら、その先を直す）。
// Linux と macOS では、本人の分を変えない。Windows では、許可の表を、作るときと同じ物に置き換える。
// ファイルごとの権限を付けられない置き場では、変えないか、誤りを返す
func Restrict(path string) error { return restrict(path) }

// RestrictMine は、在る path（ファイルかフォルダ）がリンクでなく自分の持ち物なら、ほかの利用者が触れないように直す（でなければ変えない）。
// Windows では何もしない（許可は、置いたフォルダから継ぐ）
func RestrictMine(path string) error { return restrictMine(path) }

// CreateDir は、dir が無ければ、ほかの利用者が触れないフォルダとして作る。在れば変えない。
// 権限を付けて作れないときは、ふつうのフォルダを作る（守れなければ困る物は MakeDir を使う）
func CreateDir(dir string) error { return createDir(dir) }

// MakeDir は、dir を、ほかの利用者が触れないフォルダとして作る（既に在れば CheckDir で確かめるだけ）
func MakeDir(dir string) error {
	if err := makeDir(dir); err != nil {
		return err
	}
	return CheckDir(dir)
}

// CheckDir は、dir が自分の持つフォルダで、ほかの利用者が触れないか（でなければ誤り）
func CheckDir(dir string) error {
	st, err := os.Lstat(dir)
	if err != nil {
		return err
	}
	if !st.IsDir() || !onlyMine(dir, st) {
		return fmt.Errorf("%s is not a folder only this user can use", dir)
	}
	return nil
}

func createPlain(path string) error {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	return f.Close()
}
