package plugin

// 入れた追加プラグインのフォルダの入れ替えと取り外し。途中で落ちても、次に立つときに前の物へ戻せるようにする。
// 前の物は作業用のフォルダ（. で始まるので、立つときに読まない）へ移し、その間は控え（swapRecord）を置く。
// 控えのある作業用のフォルダは終わっていない入れ替えなので戻し、控えの無い物は済んだ残りなので消す。どの段も名前の付け替えか控えの 1 つの削除で進め、書きかけや消しかけの物を戻さない

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

const (
	installPrefix   = ".install-"
	uninstallPrefix = ".uninstall-"

	swapRecordFile = "unfinished.json"
	swapNew        = "new"    // 入れる物の写し
	swapPrior      = "prior"  // 前の物
	swapUndone     = "undone" // 取りやめて外した、入れる物
	swapUnrecorded = "old"    // 控えを置かない版の matomezu が移した、前の物
)

// swapRecord は、終わっていない入れ替えの控え
type swapRecord struct {
	ID       string `json:"id"`
	Replaces bool   `json:"replaces"` // 前の物がある
}

func exists(path string) bool {
	_, err := os.Lstat(path)
	return err == nil
}

// setAside は、控えを作業用のフォルダ tmp に置いてから、root の下の id の物（あれば）を tmp へ移す。
// putBack は取りやめて前の物に戻し、done は終わりにして前の物を消す（先に呼んだ方だけが効く）。error なら前の物に戻してある
func setAside(root, tmp, id string) (putBack, done func(), err error) {
	dir, err := InstallDir(root, id)
	if err != nil {
		os.RemoveAll(tmp)
		return nil, nil, err
	}
	rec := swapRecord{ID: id, Replaces: exists(dir)}
	b, err := json.Marshal(rec)
	if err == nil {
		err = os.WriteFile(filepath.Join(tmp, swapRecordFile), b, 0o644)
	}
	if err != nil {
		os.RemoveAll(tmp)
		return nil, nil, err
	}
	over := false
	putBack = func() {
		if over {
			return
		}
		over = true
		if err := undoSwap(root, tmp, rec); err != nil {
			fmt.Fprintln(os.Stderr, "plugin: could not put back the installed plugin", id, err)
		}
	}
	done = func() {
		if over {
			return
		}
		over = true
		if err := finishSwap(tmp); err != nil {
			fmt.Fprintln(os.Stderr, "plugin: could not remove the work folder of", id, err)
		}
	}
	if rec.Replaces {
		if err := os.Rename(dir, filepath.Join(tmp, swapPrior)); err != nil {
			putBack()
			return nil, nil, err
		}
	}
	return putBack, done, nil
}

// finishSwap は、入れ替えを終わりにする。控えを先に消すので、このあと落ちても前の物に戻さない
func finishSwap(tmp string) error {
	if err := os.Remove(filepath.Join(tmp, swapRecordFile)); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return os.RemoveAll(tmp)
}

// undoSwap は、控え rec の入れ替えを取りやめて、前の物に戻す（前の物が無ければ、置いた物を外す）。戻せなければ、作業用のフォルダを残す（次に立つときに戻す）
func undoSwap(root, tmp string, rec swapRecord) error {
	dir, err := InstallDir(root, rec.ID)
	if err != nil {
		return err
	}
	prior := filepath.Join(tmp, swapPrior)
	moved := exists(prior)
	if !rec.Replaces {
		moved = !exists(filepath.Join(tmp, swapNew)) // 写しが無ければ、もう置いた
	}
	if moved {
		undone := filepath.Join(tmp, swapUndone)
		if err := os.RemoveAll(undone); err != nil {
			return err
		}
		if err := os.Rename(dir, undone); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		if rec.Replaces {
			if err := moveInto(prior, dir); err != nil {
				return err
			}
		}
	}
	return finishSwap(tmp)
}

func moveInto(from, dir string) error {
	if err := os.MkdirAll(filepath.Dir(dir), 0o755); err != nil {
		return err
	}
	return os.Rename(from, dir)
}

// TakeOut は、root の下に入れた id の物を作業用のフォルダへ移す。putBack は戻し、done は消す（先に呼んだ方だけが効く）
func TakeOut(root, id string) (putBack, done func(), err error) {
	tmp, err := os.MkdirTemp(root, uninstallPrefix)
	if err != nil {
		return nil, nil, err
	}
	return setAside(root, tmp, id)
}

// RestoreUnfinished は、前に動いた常駐が入れ替えか取り外しの途中で落ちて残した作業用のフォルダを片付ける: 終わっていない物は前の物に戻し、残りは消す。
// 常駐が立つとき、入れた物を読む前に呼ぶ（動いている間は、進んでいる入れ替えを壊す）。戻せない物は消さずに残し、まとめて error で返す
func RestoreUnfinished(root string) error {
	found, err := workFolders(root)
	errs := []error{err}
	for _, tmp := range found {
		if err := restoreFrom(root, tmp); err != nil {
			errs = append(errs, fmt.Errorf("%s: %w", tmp, err))
		}
	}
	return errors.Join(errs...)
}

// workFolders は、入れ替えと取り外しの作業用のフォルダ（root と、スコープのフォルダの下）。root が無ければ空
func workFolders(root string) ([]string, error) {
	entries, err := os.ReadDir(root)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var found []string
	var errs []error
	for _, e := range entries {
		path := filepath.Join(root, e.Name())
		switch {
		case !e.IsDir():
		case isWorkFolder(e.Name()):
			found = append(found, path)
		case strings.HasPrefix(e.Name(), "@"):
			inner, err := os.ReadDir(path)
			if err != nil {
				errs = append(errs, err)
				continue
			}
			for _, i := range inner {
				if i.IsDir() && isWorkFolder(i.Name()) {
					found = append(found, filepath.Join(path, i.Name()))
				}
			}
		}
	}
	return found, errors.Join(errs...)
}

func isWorkFolder(name string) bool {
	return strings.HasPrefix(name, installPrefix) || strings.HasPrefix(name, uninstallPrefix)
}

// restoreFrom は、残った作業用のフォルダ tmp を 1 つ片付ける
func restoreFrom(root, tmp string) error {
	b, err := os.ReadFile(filepath.Join(tmp, swapRecordFile))
	if errors.Is(err, fs.ErrNotExist) {
		return restoreUnrecorded(root, tmp)
	}
	if err != nil {
		return err
	}
	var rec swapRecord
	if err := json.Unmarshal(b, &rec); err != nil {
		if exists(filepath.Join(tmp, swapPrior)) {
			return err
		}
		return os.RemoveAll(tmp) // 控えを書く途中で落ちた: まだ何も移していない
	}
	return undoSwap(root, tmp, rec)
}

// restoreUnrecorded は、控えの無い作業用のフォルダ tmp を片付ける。控えを置かない版が移した前の物があり、本来の場所が空いていれば戻す
// （空いていなければ、入れ替えが済んだか、あとで入れ直した物があるので、触らない）
func restoreUnrecorded(root, tmp string) error {
	old := filepath.Join(tmp, swapUnrecorded)
	if exists(old) {
		dir, err := InstallDir(root, ManifestID(old))
		if err != nil {
			return err
		}
		if !exists(dir) {
			if err := moveInto(old, dir); err != nil {
				return err
			}
		}
	}
	return os.RemoveAll(tmp)
}
