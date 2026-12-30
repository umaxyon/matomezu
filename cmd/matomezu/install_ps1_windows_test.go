package main

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"crypto/sha512"
	"encoding/base64"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// fakeAppEnv があれば、このテストの実行ファイルは、install.ps1 が呼ぶ matomezu.exe の代わりをする。値は、update の引数を書くファイル
const fakeAppEnv = "MATOMEZU_TEST_FAKE_APP"

func init() {
	log := os.Getenv(fakeAppEnv)
	if log == "" {
		return
	}
	if err := fakeApp(log, os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	os.Exit(0)
}

// fakeApp は、隣の version.txt の版の matomezu のふりをする（install-app は、自分を置き場に置く。利用者の PATH は書かない）
func fakeApp(log string, args []string) error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	mark := filepath.Join(filepath.Dir(exe), "version.txt")
	switch args[0] {
	case "version":
		v, err := os.ReadFile(mark)
		if err != nil {
			return err
		}
		fmt.Println(string(v))
		return nil
	case "install-app":
		app := filepath.Join(os.Getenv("USERPROFILE"), ".matomezu", "app")
		return errors.Join(copyTo(exe, filepath.Join(app, appExe)), copyTo(mark, filepath.Join(app, "version.txt")))
	case "update":
		return os.WriteFile(log, []byte(strings.Join(args, " ")), 0o600)
	}
	return fmt.Errorf("unexpected call: %q", args)
}

func copyTo(from, to string) error {
	b, err := os.ReadFile(from)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
		return err
	}
	return os.WriteFile(to, b, 0o755)
}

// install.ps1 は、入れ直しのとき、前の版を新しい版に渡す（渡さないと、会話の開き直しを案内できない）。前の物が動かなければ渡さずに進み、初めて入れるときは update を呼ばない
func TestInstallScriptTellsTheVersionBefore(t *testing.T) {
	t.Parallel()
	exe, err := os.ReadFile(selfExecutable())
	if err != nil {
		t.Fatal(err)
	}
	pack := appTarball(t, exe, "2.0.0")
	sum := sha512.Sum512(pack)
	var registry *httptest.Server
	registry = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/app.tgz" {
			_, _ = w.Write(pack)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprintf(w, `{"version":"2.0.0","dist":{"tarball":"%s/app.tgz","integrity":"sha512-%s"}}`, registry.URL, base64.StdEncoding.EncodeToString(sum[:]))
	}))
	t.Cleanup(registry.Close)
	script, err := filepath.Abs(filepath.Join("..", "..", "install.ps1"))
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		name, before string
		had          bool
		want         string
	}{
		{"a reinstall", "1.0.0", true, "update --placed --from=1.0.0"},
		{"the old one does not run", "", true, "update --placed"},
		{"the first install", "", false, ""},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			home, log := t.TempDir(), filepath.Join(t.TempDir(), "update.txt")
			app := filepath.Join(home, ".matomezu", "app")
			if c.had {
				if err := os.MkdirAll(app, 0o755); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(filepath.Join(app, appExe), exe, 0o755); err != nil {
					t.Fatal(err)
				}
			}
			if c.before != "" {
				if err := os.WriteFile(filepath.Join(app, "version.txt"), []byte(c.before), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			cmd := exec.Command("powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script)
			tmp := t.TempDir()
			cmd.Env = append(os.Environ(), "USERPROFILE="+home, "TEMP="+tmp, "TMP="+tmp, "npm_config_registry="+registry.URL, fakeAppEnv+"="+log)
			if out, err := cmd.CombinedOutput(); err != nil {
				t.Fatalf("%v\n%s", err, out)
			}
			got, err := os.ReadFile(log)
			if err != nil && !errors.Is(err, fs.ErrNotExist) {
				t.Fatal(err)
			}
			if string(got) != c.want {
				t.Errorf("called %q; want %q", got, c.want)
			}
		})
	}
}

// appTarball は、fakeApp になる exe を版 v の matomezu.exe として入れた、実行ファイルのパッケージ
func appTarball(t *testing.T, exe []byte, v string) []byte {
	t.Helper()
	var b bytes.Buffer
	z, err := gzip.NewWriterLevel(&b, gzip.BestSpeed)
	if err != nil {
		t.Fatal(err)
	}
	w := tar.NewWriter(z)
	for name, body := range map[string][]byte{appExe: exe, "version.txt": []byte(v)} {
		if err := w.WriteHeader(&tar.Header{Name: "package/bin/" + name, Mode: 0o755, Size: int64(len(body)), Typeflag: tar.TypeReg}); err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write(body); err != nil {
			t.Fatal(err)
		}
	}
	if err := errors.Join(w.Close(), z.Close()); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}
