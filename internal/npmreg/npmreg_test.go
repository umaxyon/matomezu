package npmreg

import (
	"context"
	"crypto/sha512"
	"encoding/base64"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestLoadFollowsNpmConfig(t *testing.T) {
	home := t.TempDir()
	other := filepath.Join(t.TempDir(), "npmrc")
	if err := os.WriteFile(filepath.Join(home, ".npmrc"), []byte("# a comment\nregistry=http://home.example/\n@you:registry=https://you.example/npm\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(other, []byte("registry = \"http://other.example\"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		name string
		env  map[string]string
		home string
		pkg  string
		want string
	}{
		{"env", map[string]string{"npm_config_registry": "http://env.example"}, home, "hello", "http://env.example/"},
		{"upper env", map[string]string{"NPM_CONFIG_REGISTRY": "http://up.example/"}, home, "hello", "http://up.example/"},
		{"userconfig", map[string]string{"npm_config_userconfig": other}, home, "hello", "http://other.example/"},
		{"home npmrc", nil, home, "hello", "http://home.example/"},
		{"scope", nil, home, "@you/hello", "https://you.example/npm/"},
		{"scope over env", map[string]string{"npm_config_registry": "http://env.example"}, home, "@you/hello", "https://you.example/npm/"},
		{"other scope", nil, home, "@them/hello", "http://home.example/"},
		{"default", nil, t.TempDir(), "hello", Default},
	} {
		got, err := Load(func(k string) string { return c.env[k] }, c.home).Registry(c.pkg)
		if err != nil || got != c.want {
			t.Errorf("%s: Registry(%q) = %q, %v; want %q", c.name, c.pkg, got, err, c.want)
		}
	}
}

// レジストリの ${名前} は環境変数の値にする。値が無ければ、その名前を添えて断る
func TestRegistryTakesEnvironmentVariables(t *testing.T) {
	home := t.TempDir()
	rc := "registry=https://${REG_HOST}/npm\n@you:registry=${YOU_REGISTRY}\n"
	if err := os.WriteFile(filepath.Join(home, ".npmrc"), []byte(rc), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		name  string
		env   map[string]string
		pkg   string
		want  string
		unset string
	}{
		{"part of the URL", map[string]string{"REG_HOST": "reg.example"}, "hello", "https://reg.example/npm/", ""},
		{"the whole URL of a scope", map[string]string{"YOU_REGISTRY": "https://you.example/"}, "@you/hello", "https://you.example/", ""},
		{"env", map[string]string{"npm_config_registry": "https://${REG_HOST}/env", "REG_HOST": "reg.example"}, "hello", "https://reg.example/env/", ""},
		{"unset", nil, "hello", "", "REG_HOST"},
		{"unset of a scope", map[string]string{"REG_HOST": "reg.example"}, "@you/hello", "", "YOU_REGISTRY"},
	} {
		cfg := Load(func(k string) string { return c.env[k] }, home)
		got, err := cfg.Registry(c.pkg)
		if c.unset != "" {
			_, err = cfg.Latest(context.Background(), http.DefaultClient, c.pkg)
			if !errors.Is(err, ErrRegistryUnset) || !strings.Contains(err.Error(), c.unset) {
				t.Errorf("%s: err = %v; want %v with %s", c.name, err, ErrRegistryUnset, c.unset)
			}
			continue
		}
		if err != nil || got != c.want {
			t.Errorf("%s: Registry(%q) = %q, %v; want %q", c.name, c.pkg, got, err, c.want)
		}
	}
}

func TestParseSpec(t *testing.T) {
	for _, c := range []struct{ spec, name, want string }{
		{"@you/hello", "@you/hello", ""},
		{"@you/hello@1.2.0", "@you/hello", "1.2.0"},
		{"hello@^1", "hello", "^1"},
		{"hello@next", "hello", "next"},
	} {
		n, w, err := ParseSpec(c.spec)
		if err != nil || n != c.name || w != c.want {
			t.Errorf("ParseSpec(%q) = %q, %q, %v", c.spec, n, w, err)
		}
	}
	for _, bad := range []string{"", "Hello", "@you", "./hello", "a b", "@/x"} {
		if _, _, err := ParseSpec(bad); err == nil {
			t.Errorf("ParseSpec(%q) took it", bad)
		}
	}
}

// registry は、版の表と tgz を答える試しのレジストリ。auth は届いた Authorization（道ごと）
type registry struct {
	srv  *httptest.Server
	auth map[string]string
}

func sri(b []byte) string {
	s := sha512.Sum512(b)
	return "sha512-" + base64.StdEncoding.EncodeToString(s[:])
}

func newRegistry(t *testing.T, packument func(base string) string, tarball []byte) *registry {
	r := &registry{auth: map[string]string{}}
	r.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, q *http.Request) {
		r.auth[q.URL.Path] = q.Header.Get("Authorization")
		switch q.URL.Path {
		case "/@you%2fhello", "/@you/hello":
			_, _ = w.Write([]byte(packument(r.srv.URL)))
		case "/t/hello.tgz":
			_, _ = w.Write(tarball)
		default:
			http.NotFound(w, q)
		}
	}))
	t.Cleanup(r.srv.Close)
	return r
}

func TestFetch(t *testing.T) {
	tgz := []byte("the tarball")
	good := func(integrity string) func(string) string {
		return func(base string) string {
			return `{"dist-tags":{"latest":"1.2.0","next":"2.0.0-rc.1"},"versions":{` +
				`"1.1.0":{"dist":{"tarball":"` + base + `/t/hello.tgz","integrity":"` + integrity + `"}},` +
				`"1.2.0":{"dist":{"tarball":"` + base + `/t/hello.tgz","integrity":"` + integrity + `"}},` +
				`"2.0.0-rc.1":{"dist":{"tarball":"` + base + `/t/hello.tgz","integrity":"` + integrity + `"}}}}`
		}
	}
	for _, c := range []struct {
		name      string
		integrity string
		spec      string
		max       int64
		version   string
		err       error
	}{
		{"latest", sri(tgz), "@you/hello", 100, "1.2.0", nil},
		{"range", sri(tgz), "@you/hello@~1.1", 100, "1.1.0", nil},
		{"tag", sri(tgz), "@you/hello@next", 100, "2.0.0-rc.1", nil},
		{"exact", sri(tgz), "@you/hello@1.1.0", 100, "1.1.0", nil},
		{"no such version", sri(tgz), "@you/hello@^3", 100, "", ErrNotFound},
		{"no such package", sri(tgz), "@you/other", 100, "", ErrNotFound},
		{"integrity differs", sri([]byte("else")), "@you/hello", 100, "", ErrIntegrity},
		{"no integrity", "", "@you/hello", 100, "", ErrIntegrity},
		{"sha1 only", "sha1-AAAA", "@you/hello", 100, "", ErrIntegrity},
		{"too large", sri(tgz), "@you/hello", 4, "", ErrTooLarge},
	} {
		r := newRegistry(t, good(c.integrity), tgz)
		cfg := Load(func(k string) string {
			if k == "npm_config_registry" {
				return r.srv.URL
			}
			return ""
		}, t.TempDir())
		p, err := cfg.Fetch(context.Background(), r.srv.Client(), c.spec, c.max)
		if c.err != nil {
			if !errors.Is(err, c.err) {
				t.Errorf("%s: err = %v; want %v", c.name, err, c.err)
			}
			continue
		}
		if err != nil || p.Version != c.version || string(p.Tarball) != string(tgz) || p.Registry != r.srv.URL+"/" {
			t.Errorf("%s: Fetch = %+v, %v", c.name, p, err)
		}
	}
}

func TestLatest(t *testing.T) {
	r := newRegistry(t, func(string) string { return `{"dist-tags":{"latest":"1.2.3"}}` }, nil)
	cfg := Load(func(k string) string {
		if k == "npm_config_registry" {
			return r.srv.URL
		}
		return ""
	}, t.TempDir())
	if v, err := cfg.Latest(context.Background(), r.srv.Client(), "@you/hello"); err != nil || v != "1.2.3" {
		t.Fatalf("Latest = %q, %v", v, err)
	}
	if _, err := cfg.Latest(context.Background(), r.srv.Client(), "@you/nothing"); err == nil {
		t.Fatal("a missing package gave a version")
	}
}

// トークンは、鍵が名指すホストと道の下にだけ送る（ほかのホストの tarball には送らない）。${名前} は環境変数から
func TestTokenGoesOnlyWhereItsKeyNames(t *testing.T) {
	tgz := []byte("the tarball")
	elsewhere := newRegistry(t, func(string) string { return "" }, tgz)
	r := newRegistry(t, func(string) string {
		return `{"dist-tags":{"latest":"1.0.0"},"versions":{"1.0.0":{"dist":{"tarball":"` + elsewhere.srv.URL + `/t/hello.tgz","integrity":"` + sri(tgz) + `"}}}}`
	}, nil)
	host := strings.TrimPrefix(r.srv.URL, "http://")
	home := t.TempDir()
	rc := "@you:registry=${MY_REGISTRY}\n//" + host + "/:_authToken=${MY_TOKEN}\n"
	if err := os.WriteFile(filepath.Join(home, ".npmrc"), []byte(rc), 0o600); err != nil {
		t.Fatal(err)
	}
	env := map[string]string{"MY_TOKEN": "secret", "MY_REGISTRY": r.srv.URL}
	cfg := Load(func(k string) string { return env[k] }, home)
	if _, err := cfg.Fetch(context.Background(), http.DefaultClient, "@you/hello", 100); err != nil {
		t.Fatal(err)
	}
	if got := r.auth["/@you%2fhello"] + r.auth["/@you/hello"]; got != "Bearer secret" {
		t.Errorf("the registry got %q", got)
	}
	if got := elsewhere.auth["/t/hello.tgz"]; got != "" {
		t.Errorf("the tarball on another host got %q", got)
	}
	delete(env, "MY_TOKEN")
	if _, err := cfg.Fetch(context.Background(), http.DefaultClient, "@you/hello", 100); !errors.Is(err, ErrTokenUnset) {
		t.Errorf("an unset token variable: err = %v", err)
	}
}

func TestClientRefusesHTTPSToHTTP(t *testing.T) {
	plain := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("x")) }))
	defer plain.Close()
	tls := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, q *http.Request) {
		http.Redirect(w, q, plain.URL+"/x", http.StatusFound)
	}))
	defer tls.Close()
	cfg := Load(func(string) string { return "" }, t.TempDir())
	if _, err := cfg.get(context.Background(), tls.Client(), tls.URL+"/a", "", 100); err == nil || !strings.Contains(err.Error(), "redirect") {
		t.Errorf("a redirect from https to http: err = %v", err)
	}
}

// tokens は、鍵とトークンの組を書いた .npmrc を読んだ設定
func tokens(t *testing.T, keys map[string]string) Config {
	t.Helper()
	home := t.TempDir()
	rc := ""
	for k, v := range keys {
		rc += k + ":_authToken=" + v + "\n"
	}
	if err := os.WriteFile(filepath.Join(home, ".npmrc"), []byte(rc), 0o600); err != nil {
		t.Fatal(err)
	}
	return Load(func(string) string { return "" }, home)
}

// トークンは https か localhost にだけ送る。送らない所の、値の無い環境変数は断る訳にしない
func TestTokenNeedsHTTPSOrLocalhost(t *testing.T) {
	cfg := tokens(t, map[string]string{
		"//reg.example/a/": "secret", "//127.0.0.1:4873/": "secret", "//localhost:4873/": "secret", "//[::1]:4873/": "secret",
		"//192.168.0.2:4873/": "${UNSET}",
	})
	for _, c := range []struct{ url, want string }{
		{"https://reg.example/a/x", "secret"},
		{"https://reg.example/a", "secret"},
		{"http://reg.example/a/x", ""},
		{"https://reg.example/ab", ""},
		{"https://reg.example/a/../b", ""},
		{"https://reg.example/a/%2e%2e/b", ""},
		{"http://127.0.0.1:4873/x", "secret"},
		{"http://localhost:4873/x", "secret"},
		{"http://[::1]:4873/x", "secret"},
		{"http://192.168.0.2:4873/x", ""},
	} {
		u, err := url.Parse(c.url)
		if err != nil {
			t.Fatal(err)
		}
		if got, err := cfg.token(u); err != nil || got != c.want {
			t.Errorf("token(%s) = %q, %v; want %q", c.url, got, err, c.want)
		}
	}
}

// リダイレクトのたびに、行き先に送ってよいトークンだけを付け直す（一度外した物は戻らない）。前の URL は行き先に伝えない
func TestRedirectsChooseTheTokenAgain(t *testing.T) {
	type seen struct{ auth, referer string }
	serve := func(got map[string]seen, next map[string]string) *httptest.Server {
		s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, q *http.Request) {
			got[q.URL.Path] = seen{q.Header.Get("Authorization"), q.Header.Get("Referer")}
			if to := next[q.URL.Path]; to != "" {
				http.Redirect(w, q, to, http.StatusFound)
			}
		}))
		t.Cleanup(s.Close)
		return s
	}
	gotA, gotB := map[string]seen{}, map[string]seen{}
	b := serve(gotB, map[string]string{"/one": "/two", "/two": "/own/three"})
	a := serve(gotA, map[string]string{"/key/start": "/outside?sig=secret", "/outside": b.URL + "/one"})
	cfg := tokens(t, map[string]string{
		strings.TrimPrefix(a.URL, "http:") + "/key/": "first",
		strings.TrimPrefix(b.URL, "http:") + "/own/": "second",
	})
	if _, err := cfg.get(context.Background(), http.DefaultClient, a.URL+"/key/start", "", 100); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		got  map[string]seen
		path string
		auth string
	}{
		{gotA, "/key/start", "Bearer first"}, {gotA, "/outside", ""},
		{gotB, "/one", ""}, {gotB, "/two", ""}, {gotB, "/own/three", "Bearer second"},
	} {
		if s, ok := c.got[c.path]; !ok || s.auth != c.auth || s.referer != "" {
			t.Errorf("%s got %+v (%v); want the token %q and no referer", c.path, s, ok, c.auth)
		}
	}
}

// err の文に、URL の利用者名と鍵とクエリを出さない（リダイレクトの行き先も、読めない行き先も）
func TestErrorsHideTheKeysOfURLs(t *testing.T) {
	for _, to := range []string{"http://me:secret@127.0.0.1:1/x?sig=secret#secret", "http://127.0.0.1:bad/?sig=secret"} {
		s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Location", to)
			w.WriteHeader(http.StatusFound)
		}))
		_, err := Load(func(string) string { return "" }, "").get(context.Background(), http.DefaultClient, s.URL+"/a?sig=secret", "", 100)
		s.Close()
		if err == nil || strings.Contains(err.Error(), "secret") {
			t.Errorf("a redirect to %s: err = %v", to, err)
		}
	}
	for _, spec := range []string{
		"ftp://me:secret@example.com/x", "example.com/x.zip?sig=secret", "https:/me:secret@example.com/x", "hello@https://example.com/x.tgz?sig=secret",
	} {
		if _, _, err := ParseSpec(spec); err == nil || strings.Contains(err.Error(), "secret") {
			t.Errorf("ParseSpec(%q): err = %v", spec, err)
		}
	}
}

// https のレジストリが http の中身を指したら断る。このマシンの http のレジストリからは取る（TestFetch）
func TestFetchRefusesAPlainTarballOfAnHTTPSRegistry(t *testing.T) {
	tgz := []byte("the tarball")
	plain := newRegistry(t, func(string) string { return "" }, tgz)
	s := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"versions":{"1.0.0":{"dist":{"tarball":"` + plain.srv.URL + `/t/hello.tgz","integrity":"` + sri(tgz) + `"}}}}`))
	}))
	defer s.Close()
	cfg := Config{registry: s.URL + "/"}
	if _, err := cfg.Fetch(context.Background(), s.Client(), "hello@1.0.0", 100); !errors.Is(err, ErrPlainTarball) {
		t.Errorf("err = %v; want %v", err, ErrPlainTarball)
	}
	if _, asked := plain.auth["/t/hello.tgz"]; asked {
		t.Error("the tarball was asked for")
	}
}

// レジストリの URL に鍵があるか、URL として使えなければ、取りに行く前に断る。文に元の文字を出さない
func TestRegistryURLIsChecked(t *testing.T) {
	for _, c := range []struct {
		registry string
		want     error
	}{
		{"https://me:secret@reg.example/", ErrRegistryUser},
		{"https://me:secret/x@reg.example/", ErrRegistryURL},
		{"me:secret@reg.example/", ErrRegistryURL},
		{"https:me:secret@reg.example/", ErrRegistryURL},
		{"https://reg.example/?token=secret/", ErrRegistryURL},
		{"http://reg.example/", ErrPlain},
		{"http://192.168.0.2:4873/", ErrPlain},
	} {
		_, err := Config{registry: c.registry}.Latest(context.Background(), http.DefaultClient, "hello")
		if !errors.Is(err, c.want) || strings.Contains(err.Error(), "secret") {
			t.Errorf("%s: err = %v; want %v", c.registry, err, c.want)
		}
	}
}

// http のレジストリはこのマシンだけ。そこから、このマシンの外の http の中身やリダイレクトの先へは、取りに行かない
func TestPlainHTTPOnlyOnThisMachine(t *testing.T) {
	const outside = "http://reg.example/hello.tgz"
	var asked []string
	client := &http.Client{Transport: roundTrip(func(q *http.Request) (*http.Response, error) {
		asked = append(asked, q.URL.Host)
		res := &http.Response{StatusCode: http.StatusOK, Header: http.Header{}, Request: q}
		body := ""
		switch q.URL.Path {
		case "/hello":
			body = `{"versions":{"1.0.0":{"dist":{"tarball":"` + outside + `","integrity":"` + sri(nil) + `"}}}}`
		case "/moved":
			res.StatusCode = http.StatusFound
			res.Header.Set("Location", outside)
		}
		res.Body = io.NopCloser(strings.NewReader(body))
		return res, nil
	})}
	cfg := Config{registry: "http://localhost:4873/"}
	if _, err := cfg.Fetch(context.Background(), client, "hello@1.0.0", 100); !errors.Is(err, ErrPlain) {
		t.Errorf("a tarball: err = %v; want %v", err, ErrPlain)
	}
	if _, err := cfg.get(context.Background(), client, "http://localhost:4873/moved", "", 100); !errors.Is(err, ErrPlain) {
		t.Errorf("a redirect: err = %v; want %v", err, ErrPlain)
	}
	if slices.Contains(asked, "reg.example") {
		t.Errorf("asked %v", asked)
	}
}

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(q *http.Request) (*http.Response, error) { return f(q) }
