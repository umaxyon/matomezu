package server

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// writeUnder は dir の下の rel（/ で区切る）に text を書く（間のフォルダも作る）
func writeUnder(t *testing.T, dir, rel, text string) {
	t.Helper()
	path := filepath.Join(dir, filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestServesTheFilesOfAnAddedPlugin(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	dir := pluginDir(t, "@me/emoji", map[string]string{"index.ts": `export default { id: "@me/emoji" }`, "ui.tsx": "export default 1"})
	writeUnder(t, dir, "files/emoji/set/1f600.svg", `<svg xmlns="http://www.w3.org/2000/svg"/>`)
	writeUnder(t, dir, "files/.hidden/a.svg", "hidden")
	writeUnder(t, dir, "files/node_modules/a.svg", "module")
	if err := os.Symlink(filepath.Join(dir, "matomezu.json"), filepath.Join(dir, "files", "link.svg")); err != nil {
		t.Fatal(err)
	}
	if got := installAt(t, s, dir); got != `{"id":"@me/emoji","ok":true}` {
		t.Fatalf("link = %s", got)
	}
	// id は道の 1 段に包む
	base := s.URL + "/api/plugins/%40me%2Femoji/files/"
	code, body := send(t, "GET", base+"emoji/set/1f600.svg", "", nil)
	if code != 200 || !strings.Contains(body, "<svg") {
		t.Fatalf("file = %d %s", code, body)
	}
	req, _ := http.NewRequest("GET", base+"emoji/set/1f600.svg", nil)
	req.Header.Set("Cookie", testCookie(s.URL))
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if ct := res.Header.Get("Content-Type"); ct != "image/svg+xml" {
		t.Errorf("Content-Type = %q", ct)
	}
	if res.Header.Get("X-Content-Type-Options") != "nosniff" || !strings.Contains(res.Header.Get("Content-Security-Policy"), "default-src 'none'") {
		t.Errorf("headers = %v", res.Header)
	}
	// 同じ物はまた送らない
	req.Header.Set("If-None-Match", res.Header.Get("ETag"))
	if again, err := http.DefaultClient.Do(req); err != nil || again.StatusCode != http.StatusNotModified {
		t.Fatalf("again = %v %v", again, err)
	}
	// files/ の外・. で始まる物・node_modules・シンボリックリンク・フォルダ・無いファイルは配らない
	for _, path := range []string{"%2e%2e/matomezu.json", "..%2fmatomezu.json", "emoji/%2e%2e/%2e%2e/matomezu.json", ".hidden/a.svg", "node_modules/a.svg", "link.svg", "emoji", "emoji/set/none.svg"} {
		if code, body := send(t, "GET", base+path, "", nil); code == 200 {
			t.Errorf("%s = %d %s", path, code, body)
		}
	}
	if code, _ := send(t, "GET", s.URL+"/api/plugins/other/files/emoji/set/1f600.svg", "", nil); code != 404 {
		t.Errorf("an unknown plugin = %d", code)
	}
}

// files/ そのものがシンボリックリンクなら、その先を配らない
func TestDoesNotFollowALinkedFilesFolder(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	outside := t.TempDir()
	writeUnder(t, outside, "a.svg", "outside")
	dir := pluginDir(t, "linked", map[string]string{"index.ts": `export default { id: "linked" }`, "ui.tsx": "export default 1"})
	if err := os.Symlink(outside, filepath.Join(dir, "files")); err != nil {
		t.Fatal(err)
	}
	installAt(t, s, dir)
	if code, body := send(t, "GET", s.URL+"/api/plugins/linked/files/a.svg", "", nil); code != 404 {
		t.Fatalf("through a linked files folder = %d %s", code, body)
	}
}

// 無効の追加プラグインのファイルは配らない（ui.js と同じ）
func TestDoesNotServeTheFilesOfAnOffPlugin(t *testing.T) {
	t.Parallel()
	s, h := newServerOn(t, Options{}, joinStore(t))
	h.SetPluginsDir(filepath.Join(t.TempDir(), "plugins"))
	dir := pluginDir(t, "off", map[string]string{"index.ts": `export default { id: "off" }`, "ui.tsx": "export default 1"})
	writeUnder(t, dir, "files/a.svg", "<svg/>")
	body, _ := json.Marshal(map[string]any{"source": pathSource(dir)})
	if _, got := send(t, "POST", s.URL+"/api/plugins/install", string(body), ai); got != `{"id":"off","ok":true}` {
		t.Fatalf("link = %s", got)
	}
	if code, _ := send(t, "GET", s.URL+"/api/plugins/off/files/a.svg", "", nil); code != 404 {
		t.Fatalf("a file of an off plugin = %d", code)
	}
}
