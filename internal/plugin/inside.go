package plugin

// 変換するコードが読めるのは、プラグインのフォルダの中のふつうのファイルだけ。変換はインストールの確かめを出すために、利用者が有効にする前にも流れる

import (
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	"github.com/evanw/esbuild/pkg/api"
)

// inside は、フォルダ dir の外を指す import を error にする。書かれたパスで分かる物は、ファイルに触る前に断る
// （Windows の共有のパスは、触るだけで相手のホストにつなぐ）。変数の入った import は、書かれたファイルを読むときに断る（checkGlobs）。シンボリックリンクは、中身を読む前に行き先で断る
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
				if err := checkInside(root, a.Path); err != nil {
					return api.OnLoadResult{}, err
				}
				if _, typed := a.With["type"]; typed || !scriptFile.MatchString(a.Path) {
					return api.OnLoadResult{}, nil // コードとして読まない
				}
				errs, err := checkGlobs(root, a.Path)
				return api.OnLoadResult{Errors: errs}, err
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

// scriptFile は、esbuild がコードとして読むファイルの名前（拡張子の無い物も JavaScript として読む）
var scriptFile = regexp.MustCompile(`(\.[cm]?[jt]sx?|[/\\][^./\\]+|\.)$`)

// globNotFound は、変数の入った import の行き先のフォルダが無いときの esbuild の文（パターンの変数の所は * になる）。esbuild の約束でない文を読むので、
// esbuild を上げて文が変わると、外のフォルダを歩いてから断ることになる（inside_test.go の、合うファイルの無い import のテストが見張る）
var globNotFound = regexp.MustCompile(`^Could not resolve (?:require|import)[.a-z]*\((".*")\)$`)

// upSegment は、書き出したコードの中の、パスの .. になりうる所: 続けて書いた .. と、別の文字列に分けて書いた .. の 1 つ目の点。
// 後ろの区切りも取るので、続く ../../ には 1 つおきに当たる
var upSegment = regexp.MustCompile("[/\\\\\"'`}][.](?:[.][/\\\\\"'`$]|[\"'`$])")

// maxUps は、ファイル 1 つに書ける .. の数（多いほど checkGlobs の無いフォルダが深くなり、確かめに時間がかかる）
const maxUps = 10000

// checkGlobs は、dir（シンボリックリンクを辿ったあとのフォルダ）の中のコード file に書かれた、変数の入った相対パスの import が、dir の中を指すかを確かめる。errs は、外を指す所か、コードを読めなかった訳。
// esbuild は、変換のときにそのパスのフォルダを下まで全部歩き、行き先を OnResolve に渡さない。そこで、無いフォルダに在る事にして読ませ、歩かせずにパスだけを聞く
func checkGlobs(dir, file string) (errs []api.Message, err error) {
	file, err = filepath.EvalSymlinks(file)
	if err != nil {
		return nil, err
	}
	body, err := os.ReadFile(file)
	if err != nil {
		return nil, err
	}
	text := string(body)
	read := func(at string, bundle bool) api.BuildResult {
		o := buildOptions(dir, file, api.FormatESModule)
		o.Bundle = bundle
		o.TsconfigRaw = "{}"
		o.Plugins = []api.Plugin{{Name: "matomezu-globs", Setup: func(pb api.PluginBuild) {
			pb.OnResolve(api.OnResolveOptions{Filter: `.*`}, func(a api.OnResolveArgs) (api.OnResolveResult, error) {
				if a.Kind == api.ResolveEntryPoint {
					return api.OnResolveResult{Path: file, Namespace: "file"}, nil
				}
				return api.OnResolveResult{Path: a.Path, External: true}, nil
			})
			pb.OnLoad(api.OnLoadOptions{Filter: `.*`}, func(api.OnLoadArgs) (api.OnLoadResult, error) {
				return api.OnLoadResult{Contents: &text, Loader: api.LoaderDefault, ResolveDir: at}, nil
			})
		}}}
		return api.Build(o)
	}
	// 無いフォルダは、コードに書かれた .. の数より深くする（浅いと、.. で実在のフォルダに出て、そこを歩く）。
	// 数えるのは、書き出したコード（TypeScript の enum は短いコードで長い文字を作れるが、書き出すと展開される）
	printed := read(dir, false)
	if len(printed.Errors) > 0 {
		return printed.Errors, nil
	}
	ups := 0
	for _, f := range printed.OutputFiles {
		ups += 2 * len(upSegment.FindAllIndex(f.Contents, maxUps))
	}
	if ups > maxUps {
		return nil, fmt.Errorf("it has more than %d relative paths with ..", maxUps)
	}
	nowhere := filepath.Join(dir, ".matomezu-nowhere") + strings.Repeat(string(filepath.Separator)+"x", ups+1)
	from, err := filepath.Rel(dir, filepath.Dir(file))
	if err != nil {
		return nil, err
	}
	for _, m := range read(nowhere, true).Errors {
		g := globNotFound.FindStringSubmatch(m.Text)
		if g == nil {
			continue
		}
		pattern, err := strconv.Unquote(g[1])
		if err != nil {
			return nil, err
		}
		// 歩き始めるのは、初めの変数より前の、最後の区切りまでのフォルダ
		head, _, _ := strings.Cut(pattern, "*")
		if !staysInside(filepath.ToSlash(from), head[:strings.LastIndexAny(head, `/\`)+1]) {
			errs = append(errs, api.Message{Text: outsideImport(pattern).Error(), Location: m.Location})
		}
	}
	return errs, nil
}

func outsideImport(p string) error {
	return fmt.Errorf("%q cannot be imported here: a plugin reads only the files in its own folder", p)
}
