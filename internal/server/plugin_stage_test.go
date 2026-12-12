package server

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// 画面からのインストール: 読む口はフォルダの名乗りと、入っている版を答える。入れる口は、確かめた id のときだけ入れる。
// 断ったら印は捨てる（読み直させる）。無いフォルダは not-found で答える
func TestTheScreenInstallsAPluginItRead(t *testing.T) {
	t.Parallel()
	path := filepath.Join(t.TempDir(), "data.db")
	s, h := serveStore(t, path)
	h.SetPluginsDir(filepath.Join(t.TempDir(), "plugins"))
	stage := func(dir string) (ok bool, reason string, p StagedPlugin) {
		t.Helper()
		body, _ := json.Marshal(map[string]string{"path": dir})
		_, got := send(t, "POST", s.URL+"/api/screen-plugins/stage-path", string(body), nil)
		var res struct {
			OK     bool         `json:"ok"`
			Reason string       `json:"reason"`
			Plugin StagedPlugin `json:"plugin"`
		}
		if err := json.Unmarshal([]byte(got), &res); err != nil {
			t.Fatalf("stage-path = %s", got)
		}
		return res.OK, res.Reason, res.Plugin
	}
	if code, _ := send(t, "POST", s.URL+"/api/screen-plugins/stage-path", `{"path":"`+ex2Dir+`"}`, map[string]string{"Cookie": ""}); code < 400 {
		t.Fatalf("stage-path without the screen cookie = %d", code)
	}
	if ok, reason, _ := stage(filepath.Join(t.TempDir(), "none")); ok || reason != "not-found" {
		t.Fatalf("stage a missing folder = %v %q", ok, reason)
	}
	ok, _, p := stage(ex2Dir)
	if !ok || p.ID != "ex2" || p.Title != "Example 2" || p.Version != "1.0.0" || p.Installed != "" || p.Linked || p.Staged == "" {
		t.Fatalf("stage = %v %+v", ok, p)
	}
	if _, got := send(t, "POST", s.URL+"/api/screen-plugins/install", `{"staged":"`+p.Staged+`","id":"ex3"}`, nil); !strings.Contains(got, `"ok":false`) {
		t.Fatalf("install as another id = %s", got)
	}
	if _, got := send(t, "POST", s.URL+"/api/screen-plugins/install", `{"staged":"`+p.Staged+`","id":"ex2"}`, nil); !strings.Contains(got, `"ok":false`) {
		t.Fatalf("install with a dropped token = %s", got)
	}
	if files, _ := h.Plugins(); len(files) != 0 {
		t.Fatalf("plugins after refusing = %+v", files)
	}
	_, _, p = stage(ex2Dir)
	if _, got := send(t, "POST", s.URL+"/api/screen-plugins/install", `{"staged":"`+p.Staged+`","id":"ex2"}`, nil); got != `{"ok":true}` {
		t.Fatalf("install = %s", got)
	}
	if files, _ := h.Plugins(); len(files) != 1 || !files[0].Installed || files[0].ID != "ex2" {
		t.Fatalf("plugins after installing = %+v", files)
	}
	if _, _, p = stage(filepath.Join(ex2Dir, "matomezu.json")); p.Installed != "1.0.0" {
		t.Fatalf("stage an installed plugin = %+v", p)
	}
	if _, got := send(t, "POST", s.URL+"/api/screen-plugins/unstage", `{"staged":"`+p.Staged+`"}`, nil); got != `{"ok":true}` {
		t.Fatalf("unstage = %s", got)
	}
	h.installMu.Lock()
	left := len(h.staged)
	h.installMu.Unlock()
	if left != 0 {
		t.Fatalf("staged after unstaging = %d", left)
	}
}

// 送られた zip: フォルダ 1 つを包んだ物はその中を読む。写さない物は広げない。外を指す道は断る。
// 印を捨てると作業用のフォルダも消え、立ち直すときには前の常駐が残した物を消す
func TestAZipIsUnpackedIntoTheVaultAndDropped(t *testing.T) {
	t.Parallel()
	eng := testEngine(t)
	h, err := NewHub(joinStore(t), eng)
	if err != nil {
		t.Fatal(err)
	}
	root := filepath.Join(t.TempDir(), "plugins")
	h.SetPluginsDir(root)
	if _, err := h.StageZip(zipOf(t, map[string]string{"../evil.txt": "x"})); err == nil || !strings.Contains(err.Error(), "outside") {
		t.Fatalf("stage a zip pointing outside = %v", err)
	}
	files := map[string]string{"node_modules/x/index.js": "x", "my-plugin/.git/HEAD": "x"}
	if err := filepath.WalkDir(ex2Dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		rel, _ := filepath.Rel(ex2Dir, p)
		b, err := os.ReadFile(p)
		files["my-plugin/"+filepath.ToSlash(rel)] = string(b)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	p, err := h.StageZip(zipOf(t, files))
	if err != nil || p.ID != "ex2" {
		t.Fatalf("stage a zip = %+v, %v", p, err)
	}
	h.installMu.Lock()
	temp := h.staged[p.Staged].temp
	h.installMu.Unlock()
	if !strings.HasPrefix(filepath.Base(temp), stagePrefix) || filepath.Dir(temp) != root {
		t.Fatalf("unpacked into %s", temp)
	}
	for _, skipped := range []string{"node_modules", "my-plugin/.git"} {
		if _, err := os.Stat(filepath.Join(temp, skipped)); !errors.Is(err, fs.ErrNotExist) {
			t.Fatalf("%s was unpacked: %v", skipped, err)
		}
	}
	h.Unstage(p.Staged)
	if _, err := os.Stat(temp); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("the unpacked folder is left: %v", err)
	}
	left := filepath.Join(root, stagePrefix+"old")
	if err := os.MkdirAll(left, 0o755); err != nil {
		t.Fatal(err)
	}
	h.SetPluginsDir(root)
	if _, err := os.Stat(left); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("a folder left by the last server stays: %v", err)
	}
}

func zipOf(t *testing.T, files map[string]string) []byte {
	t.Helper()
	var buf bytes.Buffer
	w := zip.NewWriter(&buf)
	for name, text := range files {
		f, err := w.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := f.Write([]byte(text)); err != nil {
			t.Fatal(err)
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}
