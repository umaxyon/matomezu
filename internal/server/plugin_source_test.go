package server

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"crypto/sha512"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/umaxyon/matomezu/internal/npmreg"
	"github.com/umaxyon/matomezu/internal/plugin"
)

// pathSource は、このマシンの場所 dir のインストール元
func pathSource(dir string) plugin.Source {
	return plugin.Source{Kind: plugin.OriginPath, Path: dir}
}

// tgzOf は、npm のレジストリが返す通常のファイルだけの包みを作る
func tgzOf(t *testing.T, files map[string]string) []byte {
	t.Helper()
	entries := fstest.MapFS{}
	for name, text := range files {
		entries[name] = &fstest.MapFile{Data: []byte(text), Mode: 0o644}
	}
	var buf bytes.Buffer
	z := gzip.NewWriter(&buf)
	w := tar.NewWriter(z)
	if err := w.AddFS(entries); err != nil {
		t.Fatal(err)
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

// packedDir は、フォルダ dir の中身を prefix の下に並べた物（packageJSON が空でなければ prefix の下の package.json も）
func packedDir(t *testing.T, dir, prefix, packageJSON string) map[string]string {
	t.Helper()
	files := map[string]string{}
	err := filepath.WalkDir(dir, func(p string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		rel, _ := filepath.Rel(dir, p)
		b, err := os.ReadFile(p)
		files[prefix+filepath.ToSlash(rel)] = string(b)
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	if packageJSON != "" {
		files[prefix+"package.json"] = packageJSON
	}
	return files
}

// npm のパッケージから読むと、レジストリと名前をインストール元にする。名前と版が matomezu.json と違えば断る。無い名前は not-found
func TestStagesAnNpmPackage(t *testing.T) {
	t.Parallel()
	tarballs := map[string][]byte{
		"ex2":   tgzOf(t, packedDir(t, ex2Dir, "package/", `{"name":"ex2","version":"1.0.0"}`)),
		"other": tgzOf(t, packedDir(t, ex2Dir, "package/", `{"name":"other","version":"1.0.0"}`)),
		"older": tgzOf(t, packedDir(t, ex2Dir, "package/", `{"name":"older","version":"0.9.0"}`)),
	}
	versions := map[string]string{"ex2": "1.0.0", "other": "1.0.0", "older": "0.9.0"}
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(r.URL.Path, "/")
		if tgz, ok := tarballs[strings.TrimSuffix(name, ".tgz")]; ok && strings.HasSuffix(name, ".tgz") {
			w.Write(tgz)
			return
		}
		tgz, ok := tarballs[name]
		if !ok {
			http.NotFound(w, r)
			return
		}
		sum := sha512.Sum512(tgz)
		v := versions[name]
		json.NewEncoder(w).Encode(map[string]any{
			"name":      name,
			"dist-tags": map[string]string{"latest": v},
			"versions": map[string]any{v: map[string]any{"dist": map[string]string{
				"tarball":   srv.URL + "/" + name + ".tgz",
				"integrity": "sha512-" + base64.StdEncoding.EncodeToString(sum[:]),
			}}},
		})
	}))
	cleanup(t, srv.Close)
	h, err := NewHub(joinStore(t), testEngine(t))
	if err != nil {
		t.Fatal(err)
	}
	h.SetPluginsDir(filepath.Join(t.TempDir(), "plugins"))
	h.npmConfig = func() npmreg.Config {
		return npmreg.Load(func(k string) string {
			if k == "npm_config_registry" {
				return srv.URL + "/"
			}
			return ""
		}, "")
	}
	s, err := h.StageSource(plugin.Source{Kind: plugin.OriginNpm, Spec: "ex2"})
	if err != nil {
		t.Fatal(err)
	}
	if s.ID != "ex2" || s.Origin.Kind != plugin.OriginNpm || s.Origin.Name != "ex2" || s.Origin.Registry != srv.URL+"/" {
		t.Fatalf("stage = %+v", s)
	}
	if err := h.InstallStaged(s.Staged, "ex2"); err != nil {
		t.Fatal(err)
	}
	if s, err = h.StageSource(plugin.Source{Kind: plugin.OriginNpm, Spec: "ex2@^1"}); err != nil || !s.SameOrigin || s.Change != plugin.VersionSame {
		t.Fatalf("stage it again = %+v, %v", s, err)
	}
	h.Unstage(s.Staged)
	for _, name := range []string{"other", "older"} {
		if _, err := h.StageSource(plugin.Source{Kind: plugin.OriginNpm, Spec: name}); err == nil || !strings.Contains(err.Error(), "must be the same") {
			t.Fatalf("stage %s = %v", name, err)
		}
	}
	if _, err := h.StageSource(plugin.Source{Kind: plugin.OriginNpm, Spec: "none"}); !errors.Is(err, errSourceNotFound) {
		t.Fatalf("stage a missing package = %v", err)
	}
}

// URL から読むと、その URL をインストール元にし、入れ直しても同じ所とは見ない。localhost のほかへの http と、利用者名の入った URL は断る
func TestStagesAURL(t *testing.T) {
	t.Parallel()
	zip := zipOf(t, packedDir(t, ex2Dir, "ex2/", ""))
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/ex2.zip" {
			w.Write(zip)
			return
		}
		http.NotFound(w, r)
	}))
	cleanup(t, srv.Close)
	h, err := NewHub(joinStore(t), testEngine(t))
	if err != nil {
		t.Fatal(err)
	}
	h.SetPluginsDir(filepath.Join(t.TempDir(), "plugins"))
	s, err := h.StageSource(plugin.Source{Kind: plugin.OriginURL, URL: srv.URL + "/ex2.zip"})
	if err != nil {
		t.Fatal(err)
	}
	if s.ID != "ex2" || s.Origin.Kind != plugin.OriginURL || s.Origin.URL != srv.URL+"/ex2.zip" {
		t.Fatalf("stage = %+v", s)
	}
	if err := h.InstallStaged(s.Staged, "ex2"); err != nil {
		t.Fatal(err)
	}
	if s, err = h.StageSource(plugin.Source{Kind: plugin.OriginURL, URL: srv.URL + "/ex2.zip"}); err != nil || s.SameOrigin || s.InstalledOrigin == nil {
		t.Fatalf("stage it again = %+v, %v", s, err)
	}
	h.Unstage(s.Staged)
	// 署名付きの URL: クエリのままで取りに行き、インストール元にも、見つからないときの文にも、クエリを残さない
	if s, err = h.StageSource(plugin.Source{Kind: plugin.OriginURL, URL: srv.URL + "/ex2.zip?token=secret#x"}); err != nil || s.Origin.URL != srv.URL+"/ex2.zip" {
		t.Fatalf("stage a signed URL = %+v, %v", s, err)
	}
	h.Unstage(s.Staged)
	if _, err := h.StageSource(plugin.Source{Kind: plugin.OriginURL, URL: srv.URL + "/none.zip?token=secret"}); err == nil || strings.Contains(err.Error(), "secret") {
		t.Fatalf("stage a missing signed URL = %v", err)
	}
	for _, u := range []string{"http://example.com/ex2.zip", "https://me:secret@example.com/ex2.zip", "ftp://example.com/ex2.zip"} {
		if _, err := h.StageSource(plugin.Source{Kind: plugin.OriginURL, URL: u}); err == nil {
			t.Fatalf("stage %s was not refused", u)
		} else if strings.Contains(err.Error(), "secret") {
			t.Fatalf("stage %s = %v", u, err)
		}
	}
	if _, err := h.StageSource(plugin.Source{Kind: plugin.OriginURL, URL: srv.URL + "/none.zip"}); !errors.Is(err, errSourceNotFound) {
		t.Fatalf("stage a missing URL = %v", err)
	}
}

// ログに出すインストール元は、種類と、場所か、利用者名とクエリを除いた URL
func TestSourceShownHidesKeys(t *testing.T) {
	t.Parallel()
	for text, want := range map[string]string{
		"https://me:secret@example.com/ex2.zip?sig=secret#secret": "url https://example.com/ex2.zip",
		"https://exa mple.com/?sig=secret":                        "url",
		"ftp://me:secret@example.com/ex2.zip":                     "npm",
		"/some/where":                                             "path /some/where",
	} {
		if got := sourceShown(sourceOf(text)); got != want {
			t.Errorf("sourceShown(%s) = %q; want %q", text, got, want)
		}
	}
}
