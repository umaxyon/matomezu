package server

import (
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

	"github.com/umaxyon/matomezu/internal/npmreg"
	"github.com/umaxyon/matomezu/internal/plugin"
)

// packedDir は、フォルダ dir の中身を prefix の下に並べた物（packageJSON が空でなければ prefix の下の package.json も）
func packedDir(t *testing.T, dir, prefix, packageJSON string) []packed {
	t.Helper()
	var es []packed
	err := filepath.WalkDir(dir, func(p string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		rel, _ := filepath.Rel(dir, p)
		b, err := os.ReadFile(p)
		es = append(es, packed{name: prefix + filepath.ToSlash(rel), text: string(b)})
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	if packageJSON != "" {
		es = append(es, packed{name: prefix + "package.json", text: packageJSON})
	}
	return es
}

// npm のパッケージから読むと、レジストリと名前をインストール元にする。名前と版が matomezu.json と違えば断る。無い名前は not-found
func TestStagesAnNpmPackage(t *testing.T) {
	t.Parallel()
	tarballs := map[string][]byte{
		"ex2":   tgzEntries(t, packedDir(t, ex2Dir, "package/", `{"name":"ex2","version":"1.0.0"}`)),
		"other": tgzEntries(t, packedDir(t, ex2Dir, "package/", `{"name":"other","version":"1.0.0"}`)),
		"older": tgzEntries(t, packedDir(t, ex2Dir, "package/", `{"name":"older","version":"0.9.0"}`)),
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
	t.Cleanup(srv.Close)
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
	s, err := h.StageSource(InstallSource{Kind: plugin.OriginNpm, Spec: "ex2"})
	if err != nil {
		t.Fatal(err)
	}
	if s.ID != "ex2" || s.Origin.Kind != plugin.OriginNpm || s.Origin.Name != "ex2" || s.Origin.Registry != srv.URL+"/" {
		t.Fatalf("stage = %+v", s)
	}
	if err := h.InstallStaged(s.Staged, "ex2", true); err != nil {
		t.Fatal(err)
	}
	if s, err = h.StageSource(InstallSource{Kind: plugin.OriginNpm, Spec: "ex2@^1"}); err != nil || !s.SameOrigin || s.Change != plugin.VersionSame {
		t.Fatalf("stage it again = %+v, %v", s, err)
	}
	h.Unstage(s.Staged)
	for _, name := range []string{"other", "older"} {
		if _, err := h.StageSource(InstallSource{Kind: plugin.OriginNpm, Spec: name}); err == nil || !strings.Contains(err.Error(), "must be the same") {
			t.Fatalf("stage %s = %v", name, err)
		}
	}
	if _, err := h.StageSource(InstallSource{Kind: plugin.OriginNpm, Spec: "none"}); !errors.Is(err, errSourceNotFound) {
		t.Fatalf("stage a missing package = %v", err)
	}
}

// URL から読むと、その URL をインストール元にし、入れ直しても同じ所とは見ない。localhost のほかへの http と、利用者名の入った URL は断る
func TestStagesAURL(t *testing.T) {
	t.Parallel()
	zip := zipEntries(t, packedDir(t, ex2Dir, "ex2/", ""))
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/ex2.zip" {
			w.Write(zip)
			return
		}
		http.NotFound(w, r)
	}))
	t.Cleanup(srv.Close)
	h, err := NewHub(joinStore(t), testEngine(t))
	if err != nil {
		t.Fatal(err)
	}
	h.SetPluginsDir(filepath.Join(t.TempDir(), "plugins"))
	s, err := h.StageSource(InstallSource{Kind: plugin.OriginURL, URL: srv.URL + "/ex2.zip"})
	if err != nil {
		t.Fatal(err)
	}
	if s.ID != "ex2" || s.Origin.Kind != plugin.OriginURL || s.Origin.URL != srv.URL+"/ex2.zip" {
		t.Fatalf("stage = %+v", s)
	}
	if err := h.InstallStaged(s.Staged, "ex2", true); err != nil {
		t.Fatal(err)
	}
	if s, err = h.StageSource(InstallSource{Kind: plugin.OriginURL, URL: srv.URL + "/ex2.zip"}); err != nil || s.SameOrigin || s.InstalledOrigin == nil {
		t.Fatalf("stage it again = %+v, %v", s, err)
	}
	h.Unstage(s.Staged)
	for _, u := range []string{"http://example.com/ex2.zip", "https://me:secret@example.com/ex2.zip", "ftp://example.com/ex2.zip"} {
		if _, err := h.StageSource(InstallSource{Kind: plugin.OriginURL, URL: u}); err == nil {
			t.Fatalf("stage %s was not refused", u)
		}
	}
	if _, err := h.StageSource(InstallSource{Kind: plugin.OriginURL, URL: srv.URL + "/none.zip"}); !errors.Is(err, errSourceNotFound) {
		t.Fatalf("stage a missing URL = %v", err)
	}
}

// 打った文は、http(s):// で始まれば URL、場所の形か在る場所なら場所、ほかは npm の名前
func TestSourceFromText(t *testing.T) {
	t.Parallel()
	exists := func(p string) bool { return p == "here" }
	for text, want := range map[string]InstallSource{
		" https://example.com/a.zip ": {Kind: plugin.OriginURL, URL: "https://example.com/a.zip"},
		"HTTP://localhost/a.tgz":      {Kind: plugin.OriginURL, URL: "HTTP://localhost/a.tgz"},
		"/home/me/hello":              {Kind: plugin.OriginPath, Path: "/home/me/hello"},
		"./hello":                     {Kind: plugin.OriginPath, Path: "./hello"},
		"~/hello":                     {Kind: plugin.OriginPath, Path: "~/hello"},
		`C:\Users\me\hello`:           {Kind: plugin.OriginPath, Path: `C:\Users\me\hello`},
		"here":                        {Kind: plugin.OriginPath, Path: "here"},
		"@you/hello@1.2.0":            {Kind: plugin.OriginNpm, Spec: "@you/hello@1.2.0"},
		"hello":                       {Kind: plugin.OriginNpm, Spec: "hello"},
	} {
		if got := SourceFromText(text, exists); got != want {
			t.Errorf("%q = %+v, want %+v", text, got, want)
		}
	}
}
