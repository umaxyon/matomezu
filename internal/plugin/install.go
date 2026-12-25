package plugin

// 入れた追加プラグイン: 保管庫フォルダの plugins の下に、id ごとのフォルダ（スコープの付く id は plugins/@スコープ/名前）として写した開発者プロジェクト。
// 常駐が立つときに読み、開発者のフォルダを読む物と同じく Build で変換する

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// InstallDir は、入れた追加プラグイン id を置くフォルダ（id が追加プラグインの id の形でなければ error。root の外を指さない）
func InstallDir(root, id string) (string, error) {
	if err := CheckID(id); err != nil {
		return "", err
	}
	dir := filepath.Join(root, filepath.FromSlash(id))
	if rel, err := filepath.Rel(root, dir); err != nil || rel == "." || strings.HasPrefix(rel, "..") {
		return "", fmt.Errorf("plugin id %q is not a folder inside %s", id, root)
	}
	return dir, nil
}

// InstalledDirs は、root の下の、入れた追加プラグインのフォルダ（名前の順。. で始まる物は入れる途中の物なので読まない）。root が無ければ空
func InstalledDirs(root string) ([]string, error) {
	entries, err := os.ReadDir(root)
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var dirs []string
	for _, e := range entries {
		if !e.IsDir() || strings.HasPrefix(e.Name(), ".") {
			continue
		}
		if !strings.HasPrefix(e.Name(), "@") {
			dirs = append(dirs, filepath.Join(root, e.Name()))
			continue
		}
		inner, err := os.ReadDir(filepath.Join(root, e.Name()))
		if err != nil {
			return nil, err
		}
		for _, i := range inner {
			if i.IsDir() && !strings.HasPrefix(i.Name(), ".") {
				dirs = append(dirs, filepath.Join(root, e.Name(), i.Name()))
			}
		}
	}
	return dirs, nil
}

// Skipped は、入れるときに写さない物（変換に要らない物: 依存のパッケージと、. で始まる物（.git など））。
// 常駐が画面に配るファイルも、これに当たる物は配らない
func Skipped(name string) bool {
	return name == "node_modules" || strings.HasPrefix(name, ".")
}

// CopyCheckedProject は、開発者プロジェクト src を dst（無いフォルダ）に写す（CopyProject）。matomezu.json が無いか、ふつうのファイルでなければ、何も写さずに断る。
// 名乗りを読むのと変換は、写した物で行う（src のままだと、matomezu.json や package.json のシンボリックリンクから、フォルダの外が読まれる）
func CopyCheckedProject(src, dst string) error {
	if err := checkManifestFile(src); err != nil {
		return err
	}
	return CopyProject(src, dst)
}

// CopyProject は、フォルダ src を dst（無いフォルダ）に写す。中のシンボリックリンクは辿らずに写さない（フォルダの外を写さない）。src がフォルダへのシンボリックリンクなら、その先を写す
func CopyProject(src, dst string) error {
	src, err := filepath.EvalSymlinks(src)
	if err != nil {
		return err
	}
	return filepath.WalkDir(src, func(path string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(src, path)
		if err != nil {
			return err
		}
		if rel != "." && Skipped(d.Name()) {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		to := filepath.Join(dst, rel)
		switch {
		case d.IsDir():
			return os.MkdirAll(to, 0o755)
		case d.Type().IsRegular():
			return copyFile(path, to)
		default:
			return nil
		}
	})
}

func copyFile(from, to string) error {
	in, err := os.Open(from)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(to, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		return err
	}
	return out.Close()
}

// takeIn は、開発者プロジェクト src を、root の下の . で始まる作業用のフォルダ（立つときに読まない）の new に写して、作業用のフォルダを返す
func takeIn(root, src string) (tmp string, err error) {
	if err := os.MkdirAll(root, 0o755); err != nil {
		return "", err
	}
	tmp, err = os.MkdirTemp(root, ".install-")
	if err != nil {
		return "", err
	}
	if err := CopyCheckedProject(src, filepath.Join(tmp, "new")); err != nil {
		os.RemoveAll(tmp)
		return "", err
	}
	return tmp, nil
}

// swapIn は、takeIn の作業用のフォルダ tmp に写した物を、root の下の id のフォルダに置く（入れてあれば入れ替える）。
// 写した物には、インストール元 origin の記録を足す。putBack は、入れ替えたあとに取りやめるとき、前の物に戻す（無ければ消す）。done は、取りやめないときに前の物を消す。error なら tmp を消す
func swapIn(root, tmp, id string, origin Origin) (putBack, done func(), err error) {
	copied := filepath.Join(tmp, "new")
	dir, err := InstallDir(root, id)
	if err == nil {
		err = os.MkdirAll(filepath.Dir(dir), 0o755)
	}
	if err == nil {
		err = writeOrigin(copied, origin)
	}
	if err != nil {
		os.RemoveAll(tmp)
		return nil, nil, err
	}
	old := filepath.Join(tmp, "old")
	hadOld := false
	if _, err := os.Stat(dir); err == nil {
		if err := os.Rename(dir, old); err != nil {
			os.RemoveAll(tmp)
			return nil, nil, err
		}
		hadOld = true
	}
	putBack = func() {
		_ = os.RemoveAll(dir)
		if hadOld {
			if err := os.Rename(old, dir); err != nil {
				fmt.Fprintln(os.Stderr, "plugin: could not put back the installed plugin", id, err)
			}
		}
		os.RemoveAll(tmp)
	}
	if err := os.Rename(copied, dir); err != nil {
		putBack()
		return nil, nil, err
	}
	return putBack, func() { os.RemoveAll(tmp) }, nil
}

// ErrOtherID は、InstallProject に渡した want と、入れる元の名乗る id が違う
var ErrOtherID = errors.New("the plugin names another id")

// InstallProject は、開発者プロジェクト src を写し、写した物を変換して確かめ（ビルトインプラグインを依存先に書いた物は断る。builtin はビルトインプラグインか）、
// root の下の id のフォルダに入れ替える。want が空でなければ、名乗る id が want でない物を ErrOtherID で断る。
// だめなら前の物に触らない。putBack は、返したあとに取りやめるとき前の物に戻す。done は、取りやめないときに前の物を消す
func InstallProject(root, src, want string, origin Origin, modules Modules, builtin func(id string) bool) (b *Bundle, putBack, done func(), err error) {
	tmp, err := takeIn(root, src)
	if err != nil {
		return nil, nil, nil, err
	}
	b, err = BuildFrom(filepath.Join(tmp, "new"), origin, modules)
	if err == nil {
		err = BuiltinDependency(b.Manifest, builtin)
	}
	if err == nil && want != "" && b.Manifest.ID != want {
		err = fmt.Errorf("%w: it names %q, not %q", ErrOtherID, b.Manifest.ID, want)
	}
	if err != nil {
		os.RemoveAll(tmp)
		return nil, nil, nil, err
	}
	putBack, done, err = swapIn(root, tmp, b.Manifest.ID, origin)
	if err != nil {
		return nil, nil, nil, err
	}
	if b.Dir, err = InstallDir(root, b.Manifest.ID); err == nil {
		b.Dir, err = filepath.Abs(b.Dir)
	}
	if err != nil {
		putBack()
		return nil, nil, nil, err
	}
	return b, putBack, done, nil
}

// SameProject は、開発者プロジェクト src を写すと、写した物 dir と同じ中身になるか（写す物の名前と中身を比べる。dir が無ければ偽）
func SameProject(src, dir string) (bool, error) {
	a, err := projectFiles(src)
	if err != nil {
		return false, err
	}
	b, err := projectFiles(dir)
	if os.IsNotExist(err) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if len(a) != len(b) {
		return false, nil
	}
	for rel, from := range a {
		to, ok := b[rel]
		if !ok {
			return false, nil
		}
		same, err := sameFile(from, to)
		if err != nil || !same {
			return false, err
		}
	}
	return true, nil
}

// projectFiles は、CopyProject が写す物（フォルダは "/" を末尾に付けた名前で、ファイルは場所へ）
func projectFiles(root string) (map[string]string, error) {
	root, err := filepath.EvalSymlinks(root)
	if err != nil {
		return nil, err
	}
	files := map[string]string{}
	err = filepath.WalkDir(root, func(path string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(root, path)
		if err != nil || rel == "." {
			return err
		}
		if Skipped(d.Name()) {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		switch {
		case d.IsDir():
			files[filepath.ToSlash(rel)+"/"] = ""
		case d.Type().IsRegular():
			files[filepath.ToSlash(rel)] = path
		}
		return nil
	})
	return files, err
}

func sameFile(a, b string) (bool, error) {
	if a == "" || b == "" {
		return a == b, nil
	}
	x, err := os.ReadFile(a)
	if err != nil {
		return false, err
	}
	y, err := os.ReadFile(b)
	if err != nil {
		return false, err
	}
	return bytes.Equal(x, y), nil
}
