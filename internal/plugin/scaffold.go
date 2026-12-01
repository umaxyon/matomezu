package plugin

import (
	"bytes"
	"embed"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"text/template"
)

// scaffoldFiles は、追加プラグインの開発者プロジェクトの雛形（matomezu new-plugin が書く）。
// 名前の最後の .tmpl を外して書く（リポジトリの bun test と tsc が雛形を拾わないように）。gitignore は .gitignore にする（リポジトリの中で .gitignore として効かないように）
//
//go:embed scaffold
var scaffoldFiles embed.FS

// scaffoldValues は、雛形に埋める値。test/scripts/plugin-sdk.test.ts も同じ名前を埋めて、雛形を組んだパッケージで確かめる
type scaffoldValues struct {
	ID         string // プラグインの id（npm のパッケージ名）
	APIVersion string // このホストのプラグイン API の版
}

// Scaffold は、空のフォルダ dir（無ければ作る）に、id のプラグインの開発者プロジェクトの雛形を書き、書いたファイル（dir からのパス）を返す
func Scaffold(dir, id string) ([]string, error) {
	if !plausibleID(id) {
		return nil, fmt.Errorf("%q cannot be a plugin id: use the name of an npm package (no colon or space, at most 214 characters)", id)
	}
	if entries, err := os.ReadDir(dir); err == nil && len(entries) > 0 {
		return nil, fmt.Errorf("%s is not empty: give a new folder", dir)
	} else if err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	values := scaffoldValues{ID: id, APIVersion: APIVersion}
	var written []string
	err := fs.WalkDir(scaffoldFiles, "scaffold", func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		text, err := scaffoldFiles.ReadFile(path)
		if err != nil {
			return err
		}
		tpl, err := template.New(path).Option("missingkey=error").Parse(string(text))
		if err != nil {
			return err
		}
		var out bytes.Buffer
		if err := tpl.Execute(&out, values); err != nil {
			return err
		}
		name := strings.TrimSuffix(strings.TrimPrefix(path, "scaffold/"), ".tmpl")
		if name == "gitignore" {
			name = ".gitignore"
		}
		to := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
			return err
		}
		if err := os.WriteFile(to, out.Bytes(), 0o644); err != nil {
			return err
		}
		written = append(written, name)
		return nil
	})
	return written, err
}
