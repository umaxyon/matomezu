package home

// install.ps1 で入れた本体の置き場: 実行ファイルと AI のプラグインのフォルダと、入っている版の印（InstalledName）を 1 か所に置き、更新も同じ場所に置き直す
// （AI のプログラムは PATH の実行ファイルと、登録したプラグインのフォルダを、場所で覚える）。npm の入口が写す置き場（BinDir）とは分ける

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// oldExeMark は、置き直すときに名前を変えて残した古い実行ファイルの名前に付ける物（動いている実行ファイルは、Windows では消せず、名前だけ変えられる）
const oldExeMark = ".old-"

// removedExe は、外すときに、動いていて消せない実行ファイルを移した先の名前の頭
const removedExe = "matomezu-removed-"

// renameWait は、名前の変更を試し直す長さ（Windows では、誰かが読んでいる間や、ウイルス対策ソフトが調べている間は変えられない）
const renameWait = 2 * time.Second

// AppDir は、install.ps1 で入れた本体の置き場（ホームの下。EnvHome には左右されない）
func AppDir() (string, error) {
	h, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(h, ".matomezu", "app"), nil
}

// AppOf は、実行ファイル exe が install.ps1 で入れた物（AppDir の中）なら、その置き場。そうでなければ空。
// 印の有る無しでは見分けない（印が壊れても入れ方は変わらず、よそに印があってもそこは置き場ではない）
func AppOf(exe string) string {
	app, err := AppDir()
	if err != nil {
		return ""
	}
	dir := filepath.Dir(exe)
	if strings.EqualFold(filepath.Clean(dir), filepath.Clean(app)) {
		return app
	}
	a, aerr := os.Stat(app)
	d, derr := os.Stat(dir)
	if aerr == nil && derr == nil && os.SameFile(a, d) {
		return app
	}
	return ""
}

// PlaceApp は、開いたパッケージのフォルダ from の実行ファイル bin/<exe> と AI のプラグインのフォルダ plugins を、版 version として置き場 dir に置く。印は最後に書く
func PlaceApp(from, dir, exe, version string, plugins []string) error {
	for _, p := range plugins {
		if _, err := os.Stat(filepath.Join(from, p)); err != nil {
			return err
		}
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	to := filepath.Join(dir, exe)
	fresh := to + ".new"
	if err := copyFile(filepath.Join(from, "bin", exe), fresh, 0o755); err != nil {
		return err
	}
	for _, name := range []string{"LICENSE", "NOTICE", "THIRD-PARTY.txt"} {
		if err := copyFile(filepath.Join(from, name), filepath.Join(dir, name), 0o644); err != nil {
			return err
		}
	}
	for _, p := range plugins {
		if err := mirror(filepath.Join(from, p), filepath.Join(dir, p)); err != nil {
			return err
		}
	}
	old := fmt.Sprintf("%s%s%d", to, oldExeMark, time.Now().UnixNano())
	moved := rename(to, old)
	if moved != nil && !errors.Is(moved, fs.ErrNotExist) {
		return moved
	}
	if err := rename(fresh, to); err != nil {
		if moved == nil {
			_ = rename(old, to)
		}
		return err
	}
	if err := MarkApp(dir, exe, version); err != nil {
		return err
	}
	DropOldExes(dir)
	return nil
}

// MarkApp は、置き場 dir に、今入っている版 version の印を書く
func MarkApp(dir, exe, version string) error {
	b, err := json.Marshal(Installed{Version: version, Exe: filepath.Join(dir, exe)})
	if err != nil {
		return err
	}
	mark := filepath.Join(dir, InstalledName)
	if err := os.WriteFile(mark+".new", b, 0o644); err != nil {
		return err
	}
	return rename(mark+".new", mark)
}

// rename は、名前を変える。ほかのプロセスが使っていて変えられなければ、renameWait まで試し直す
func rename(from, to string) error {
	for end := time.Now().Add(renameWait); ; time.Sleep(50 * time.Millisecond) {
		err := os.Rename(from, to)
		if err == nil || errors.Is(err, fs.ErrNotExist) || time.Now().After(end) {
			return err
		}
	}
}

// DropOldExes は、置き場 dir に残った古い実行ファイルを消す（動いている物は Windows では消せないので飛ばす）
func DropOldExes(dir string) {
	olds, _ := filepath.Glob(filepath.Join(dir, "*"+oldExeMark+"*"))
	for _, o := range olds {
		_ = os.Remove(o)
	}
}

// RemoveApp は、置き場 dir を消す。動いていて消せない実行ファイルは、一時フォルダ temp に、移せなければ（別のドライブなど）置き場の隣に移す
func RemoveApp(dir, temp string) error {
	exes, _ := filepath.Glob(filepath.Join(dir, "*.exe*"))
	for i, e := range exes {
		if os.Remove(e) == nil {
			continue
		}
		name := fmt.Sprintf("%s%d-%d.exe", removedExe, time.Now().UnixNano(), i)
		if os.Rename(e, filepath.Join(temp, name)) != nil {
			_ = os.Rename(e, filepath.Join(filepath.Dir(dir), name))
		}
	}
	return os.RemoveAll(dir)
}

// DropRemovedExes は、RemoveApp が一時フォルダ temp と置き場 dir の隣に移した実行ファイルを消す（動いている物は飛ばす）
func DropRemovedExes(dir, temp string) {
	for _, at := range []string{temp, filepath.Dir(dir)} {
		exes, _ := filepath.Glob(filepath.Join(at, removedExe+"*.exe"))
		for _, e := range exes {
			_ = os.Remove(e)
		}
	}
}

// mirror は、フォルダ to の中身を from と同じにする。フォルダごと入れ替えない（AI のプログラムが中で動いていると、Windows ではフォルダの名前を変えられない）
func mirror(from, to string) error {
	if err := os.MkdirAll(to, 0o755); err != nil {
		return err
	}
	// 先に、from に無い物と、ファイルとフォルダの別が違う物を消す
	err := filepath.WalkDir(to, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(to, path)
		if err != nil {
			return err
		}
		info, err := os.Stat(filepath.Join(from, rel))
		if err == nil && info.IsDir() == d.IsDir() {
			return nil
		}
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		if err := os.RemoveAll(path); err != nil {
			return err
		}
		if d.IsDir() {
			return fs.SkipDir
		}
		return nil
	})
	if err != nil {
		return err
	}
	return filepath.WalkDir(from, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(from, path)
		if err != nil {
			return err
		}
		if d.IsDir() {
			return os.MkdirAll(filepath.Join(to, rel), 0o755)
		}
		return copyFile(path, filepath.Join(to, rel), 0o644)
	})
}

func copyFile(from, to string, mode fs.FileMode) error {
	in, err := os.Open(from)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(to, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, mode)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		return err
	}
	return out.Close()
}
