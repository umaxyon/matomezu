package plugin

// 入れた追加プラグイン: 保管庫フォルダの plugins の下に、id ごとのフォルダ（スコープの付く id は plugins/@スコープ/名前）として写した開発者プロジェクト。
// 常駐が立つときに読み、開発者のフォルダを読む物と同じく Build で変換する

import (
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
// 常駐が画面に配るファイルも、リンクした物と入れた物で揃うよう、これに当たる物は配らない
func Skipped(name string) bool {
	return name == "node_modules" || strings.HasPrefix(name, ".")
}

// CopyProject は、開発者プロジェクト src を dst（無いフォルダ）に写す。シンボリックリンクは辿らずに写さない（プロジェクトの外を写さない）
func CopyProject(src, dst string) error {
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
