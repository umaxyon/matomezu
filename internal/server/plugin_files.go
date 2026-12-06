package server

// 追加プラグインが配るファイル: 有効の追加プラグインのフォルダの files/ の中だけを配る（GET /api/plugins/{id}/files/{path...}）。
// フォルダの外は指せない。. で始まる物・node_modules・シンボリックリンクは、入れるときに写さない物（plugin.Skipped）と揃えて配らない

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/umaxyon/matomezu/internal/plugin"
)

// pluginFilesDir は、追加プラグインのフォルダの中の、画面に配るファイルを置くフォルダ
const pluginFilesDir = "files"

func (o Options) pluginFolderFile(w http.ResponseWriter, r *http.Request) {
	dir, ok := o.Hub.PluginDir(r.PathValue("id"))
	if !ok {
		http.NotFound(w, r)
		return
	}
	f, info, err := openPluginFile(dir, r.PathValue("path"))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	h := w.Header()
	h.Set("Cache-Control", "no-cache")
	h.Set("ETag", fmt.Sprintf(`"%x-%x"`, info.Size(), info.ModTime().UnixNano()))
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'")
	http.ServeContent(w, r, info.Name(), info.ModTime(), f)
}

// openPluginFile は、フォルダ dir の files/ の中の path（/ で区切る）の通常のファイルを開く。
// 段ごとに Lstat で見て、シンボリックリンクと plugin.Skipped の物を断る（外へ出るのは os.Root も止める）
func openPluginFile(dir, path string) (*os.File, os.FileInfo, error) {
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, nil, err
	}
	defer root.Close()
	rel := ""
	for _, part := range append([]string{pluginFilesDir}, strings.Split(path, "/")...) {
		if part == "" || part == "." || part == ".." || plugin.Skipped(part) {
			return nil, nil, os.ErrNotExist
		}
		rel = filepath.Join(rel, part)
		info, err := root.Lstat(rel)
		if err != nil {
			return nil, nil, err
		}
		if info.Mode()&os.ModeSymlink != 0 {
			return nil, nil, os.ErrNotExist
		}
	}
	f, err := root.Open(rel)
	if err != nil {
		return nil, nil, err
	}
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() {
		f.Close()
		return nil, nil, os.ErrNotExist
	}
	return f, info, nil
}
