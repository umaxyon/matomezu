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

	"github.com/umaxyon/matomezu/internal/plugin"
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
		body, _ := json.Marshal(map[string]string{"text": dir})
		_, got := send(t, "POST", s.URL+"/api/screen-plugins/stage-source", string(body), nil)
		var res struct {
			OK     bool         `json:"ok"`
			Reason string       `json:"reason"`
			Plugin StagedPlugin `json:"plugin"`
		}
		if err := json.Unmarshal([]byte(got), &res); err != nil {
			t.Fatalf("stage-source = %s", got)
		}
		return res.OK, res.Reason, res.Plugin
	}
	if code, _ := send(t, "POST", s.URL+"/api/screen-plugins/stage-source", `{"text":"`+ex2Dir+`"}`, map[string]string{"Cookie": ""}); code < 400 {
		t.Fatalf("stage-source without the screen cookie = %d", code)
	}
	if ok, reason, _ := stage(filepath.Join(t.TempDir(), "none")); ok || reason != "not-found" {
		t.Fatalf("stage a missing folder = %v %q", ok, reason)
	}
	ok, _, p := stage(ex2Dir)
	if !ok || p.ID != "ex2" || p.Title != "Example 2" || p.Version != "1.0.0" || p.Installed != "" || p.Staged == "" {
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
	if files, _ := h.Plugins(); len(files) != 1 || files[0].ID != "ex2" {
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

// プラグイン API の版が合わない物は、知らないフィールドがあっても api-version で答える。合う版で知らないフィールドを持つ物は refused のまま
func TestStagingTellsThatTheAPIVersionDoesNotFit(t *testing.T) {
	t.Parallel()
	s, h := serveStore(t, filepath.Join(t.TempDir(), "data.db"))
	h.SetPluginsDir(filepath.Join(t.TempDir(), "plugins"))
	const files = `"id": "x", "version": "1.0.0", "title": "X", "engine": "index.ts", "ui": "ui.tsx"`
	for manifest, reason := range map[string]string{
		`{ ` + files + `, "pluginApi": "99.0.0" }`:                                   "api-version",
		`{ ` + files + `, "pluginApi": "99.0.0", "later": true }`:                    "api-version",
		`{ ` + files + `, "pluginApi": "` + plugin.APIVersion + `", "later": true }`: "refused",
	} {
		want := `{"ok":false,"reason":"` + reason + `"}`
		body := zipOf(t, map[string]string{"matomezu.json": manifest, "index.ts": "", "ui.tsx": ""})
		if _, got := send(t, "POST", s.URL+"/api/screen-plugins/stage-zip", string(body), map[string]string{"Content-Type": octetStream}); got != want {
			t.Errorf("stage-zip %s = %s, want %s", manifest, got, want)
		}
		dir := t.TempDir()
		if err := os.WriteFile(filepath.Join(dir, "matomezu.json"), []byte(manifest), 0o600); err != nil {
			t.Fatal(err)
		}
		text, _ := json.Marshal(map[string]string{"text": dir})
		if _, got := send(t, "POST", s.URL+"/api/screen-plugins/stage-source", string(text), nil); got != want {
			t.Errorf("stage-source %s = %s, want %s", manifest, got, want)
		}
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

// 手元のフォルダは、作業用のフォルダに写してから読む: 定義のファイルのシンボリックリンクの先を読まず、断る文には利用者が指したフォルダを出し、作業用のフォルダを残さない
func TestReadsAFolderFromItsCopy(t *testing.T) {
	t.Parallel()
	_, h := serveStore(t, filepath.Join(t.TempDir(), "data.db"))
	root := filepath.Join(t.TempDir(), "plugins")
	h.SetPluginsDir(root)
	secret := filepath.Join(t.TempDir(), "secret")
	if err := os.WriteFile(secret, []byte("SECRET{{"), 0o600); err != nil {
		t.Fatal(err)
	}
	project := func() string {
		t.Helper()
		dir := filepath.Join(t.TempDir(), "ex2")
		if err := plugin.CopyProject(ex2Dir, dir); err != nil {
			t.Fatal(err)
		}
		return dir
	}
	link := func(dir, name string) {
		t.Helper()
		_ = os.Remove(filepath.Join(dir, name))
		if err := os.Symlink(secret, filepath.Join(dir, name)); err != nil {
			t.Skip("no symbolic links here:", err) // Windows では権限が要る
		}
	}
	left := func() int {
		entries, _ := os.ReadDir(root)
		return len(entries)
	}

	linked := project()
	link(linked, "matomezu.json")
	broken := project()
	if err := os.WriteFile(filepath.Join(broken, "index.ts"), []byte("export default ("), 0o644); err != nil {
		t.Fatal(err)
	}
	for _, dir := range []string{linked, broken} {
		_, err := h.StageSource(pathSource(dir))
		if err == nil || !strings.Contains(err.Error(), dir) || strings.Contains(err.Error(), "SECRET") || strings.Contains(err.Error(), stagePrefix) {
			t.Fatalf("err = %v", err)
		}
		if n := left(); n != 0 {
			t.Fatalf("%d work folders are left", n)
		}
	}

	dir := project()
	link(dir, "package.json")
	s, err := h.StageSource(pathSource(dir))
	if err != nil {
		t.Fatal(err)
	}
	if s.Origin.Path != dir {
		t.Fatalf("origin = %+v", s.Origin)
	}
	if err := h.InstallStaged(s.Staged, "ex2"); err != nil {
		t.Fatal(err)
	}
	if n := left(); n != 1 {
		t.Fatalf("%d folders in the plugins folder", n)
	}
}
