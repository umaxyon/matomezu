package npmreg

import (
	"context"
	"crypto/sha512"
	"encoding/base64"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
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
		got := Load(func(k string) string { return c.env[k] }, c.home).Registry(c.pkg)
		if got != c.want {
			t.Errorf("%s: Registry(%q) = %q; want %q", c.name, c.pkg, got, c.want)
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
	rc := "@you:registry=" + r.srv.URL + "/\n//" + host + "/:_authToken=${MY_TOKEN}\n"
	if err := os.WriteFile(filepath.Join(home, ".npmrc"), []byte(rc), 0o600); err != nil {
		t.Fatal(err)
	}
	env := map[string]string{"MY_TOKEN": "secret"}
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
