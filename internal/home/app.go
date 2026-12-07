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
	"time"
)

// appPlugins は、置き場に置く AI のプラグインのフォルダ（Windows の実行ファイルのパッケージの中と同じ名前）
var appPlugins = []string{"plugin", "codex-plugin"}

// oldExeMark は、置き直すときに名前を変えて残した古い実行ファイルの名前に付ける物（動いている実行ファイルは、Windows では消せず、名前だけ変えられる）
const oldExeMark = ".old-"

// AppDir は、install.ps1 で入れた本体の置き場（ホームの下。EnvHome には左右されない）
func AppDir() (string, error) {
	h, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(h, ".matomezu", "app"), nil
}

// AppOf は、実行ファイル exe が install.ps1 で入れた物（隣に印がある）なら、その置き場と印。そうでなければ空と nil
func AppOf(exe string) (string, *Installed) {
	dir := filepath.Dir(exe)
	in, err := ReadInstalled(dir)
	if err != nil || in == nil {
		return "", nil
	}
	return dir, in
}

// PlaceApp は、開いたパッケージのフォルダ from の実行ファイル bin/<exe> と AI のプラグインを、版 version として置き場 dir に置く。印は最後に書く
func PlaceApp(from, dir, exe, version string) error {
	for _, p := range appPlugins {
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
	for _, p := range appPlugins {
		if err := mirror(filepath.Join(from, p), filepath.Join(dir, p)); err != nil {
			return err
		}
	}
	old := fmt.Sprintf("%s%s%d", to, oldExeMark, time.Now().UnixNano())
	moved := os.Rename(to, old)
	if moved != nil && !errors.Is(moved, fs.ErrNotExist) {
		return moved
	}
	if err := os.Rename(fresh, to); err != nil {
		if moved == nil {
			_ = os.Rename(old, to)
		}
		return err
	}
	b, err := json.Marshal(Installed{Version: version, Exe: to})
	if err != nil {
		return err
	}
	mark := filepath.Join(dir, InstalledName)
	if err := os.WriteFile(mark+".new", b, 0o644); err != nil {
		return err
	}
	if err := os.Rename(mark+".new", mark); err != nil {
		return err
	}
	DropOldExes(dir)
	return nil
}

// DropOldExes は、置き場 dir に残った古い実行ファイルを消す（動いている物は Windows では消せないので飛ばす）
func DropOldExes(dir string) {
	olds, _ := filepath.Glob(filepath.Join(dir, "*"+oldExeMark+"*"))
	for _, o := range olds {
		_ = os.Remove(o)
	}
}

// RemoveApp は、置き場 dir を消す。動いていて消せない実行ファイルは、フォルダ away に移す
func RemoveApp(dir, away string) error {
	exes, _ := filepath.Glob(filepath.Join(dir, "*.exe*"))
	for i, e := range exes {
		if os.Remove(e) != nil {
			_ = os.Rename(e, filepath.Join(away, fmt.Sprintf("matomezu-removed-%d-%d.exe", time.Now().UnixNano(), i)))
		}
	}
	return os.RemoveAll(dir)
}

// mirror は、フォルダ to の中身を from と同じにする。フォルダごと入れ替えない（AI のプログラムが中で動いていると、Windows ではフォルダの名前を変えられない）
func mirror(from, to string) error {
	err := filepath.WalkDir(from, func(path string, d fs.DirEntry, err error) error {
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
	if err != nil {
		return err
	}
	return filepath.WalkDir(to, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(to, path)
		if err != nil {
			return err
		}
		if _, err := os.Stat(filepath.Join(from, rel)); !errors.Is(err, fs.ErrNotExist) {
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
