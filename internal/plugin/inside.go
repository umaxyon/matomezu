package plugin

// 変換するコードが読めるのは、プラグインのフォルダの中のふつうのファイルだけ。変換はインストールの確かめを出すために、利用者が有効にする前にも流れる

import (
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"strings"

	"github.com/evanw/esbuild/pkg/api"
)

// inside は、フォルダ dir の外を指す import を error にする。書かれたパスで分かる物は、ファイルに触る前に断る
// （Windows の共有のパスは、触るだけで相手のホストにつなぐ）。シンボリックリンクと、変数の入った import（esbuild が OnResolve に渡さない）は、中身を読む前に行き先で断る
func inside(dir string) api.Plugin {
	root, rootErr := filepath.EvalSymlinks(dir)
	return api.Plugin{
		Name: "matomezu-inside",
		Setup: func(pb api.PluginBuild) {
			pb.OnResolve(api.OnResolveOptions{Filter: `^([./\\]|[A-Za-z]:)`}, func(a api.OnResolveArgs) (api.OnResolveResult, error) {
				if a.Kind == api.ResolveEntryPoint {
					return api.OnResolveResult{}, nil // matomezu.json を読むときに確かめている
				}
				if rootErr != nil {
					return api.OnResolveResult{}, rootErr
				}
				// 比べる両側を同じ関数に通す（Windows では、短い名前（ABCDEF~1）も長い名前に直る。esbuild は直さない）
				at, err := filepath.EvalSymlinks(a.ResolveDir)
				if err != nil {
					return api.OnResolveResult{}, err
				}
				from, err := filepath.Rel(root, at)
				if err != nil || !staysInside(filepath.ToSlash(from), a.Path) {
					return api.OnResolveResult{}, outsideImport(a.Path)
				}
				return api.OnResolveResult{}, nil
			})
			pb.OnLoad(api.OnLoadOptions{Filter: `.*`, Namespace: "file"}, func(a api.OnLoadArgs) (api.OnLoadResult, error) {
				return api.OnLoadResult{}, checkInside(root, a.Path)
			})
		},
	}
}

// staysInside は、フォルダの中の from（"/" 区切りの相対パス）で書かれた import の p が、相対パスで、フォルダの中を指すか。どの OS でも、Windows の区切りも読む
func staysInside(from, p string) bool {
	p = strings.ReplaceAll(p, `\`, "/")
	if p != "." && p != ".." && !strings.HasPrefix(p, "./") && !strings.HasPrefix(p, "../") {
		return false
	}
	to := path.Join(from, p)
	return to != ".." && !strings.HasPrefix(to, "../")
}

// checkInside は、読むファイル file が、シンボリックリンクを辿った先でも root（シンボリックリンクを辿ったあとのフォルダ）の中のふつうのファイルかを確かめる
func checkInside(root, file string) error {
	real, err := filepath.EvalSymlinks(file)
	if err != nil {
		return err
	}
	rel, err := filepath.Rel(root, real)
	if err != nil || !filepath.IsLocal(rel) {
		if rel, err := filepath.Rel(root, file); err == nil {
			file = filepath.ToSlash(rel)
		}
		return outsideImport(file)
	}
	info, err := os.Lstat(real)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return errors.New(filepath.ToSlash(rel) + " is not a regular file")
	}
	return nil
}

func outsideImport(p string) error {
	return fmt.Errorf("%q cannot be imported here: a plugin reads only the files in its own folder", p)
}
