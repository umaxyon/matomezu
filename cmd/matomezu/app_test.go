package main

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha512"
	"encoding/base64"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/npmreg"
)

// パッケージを npm の設定のレジストリから取って開き、フォルダの外を指す名前は断る（中身の確かめは npmreg のテスト）
func TestFetchApp(t *testing.T) {
	for _, c := range []struct {
		name, file string
		ok         bool
	}{
		{"good", "package/bin/matomezu.exe", true},
		{"outside", "../outside", false},
	} {
		t.Run(c.name, func(t *testing.T) {
			var tgz bytes.Buffer
			z := gzip.NewWriter(&tgz)
			w := tar.NewWriter(z)
			_ = w.WriteHeader(&tar.Header{Name: c.file, Typeflag: tar.TypeReg, Size: 3, Mode: 0o644})
			_, _ = w.Write([]byte("exe"))
			_ = w.Close()
			_ = z.Close()
			sum := sha512.Sum512(tgz.Bytes())
			var s *httptest.Server
			s = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/" + appPackage:
					fmt.Fprintf(w, `{"versions":{"1.2.3":{"dist":{"tarball":"%s/a.tgz","integrity":"sha512-%s"}}}}`, s.URL, base64.StdEncoding.EncodeToString(sum[:]))
				case "/a.tgz":
					_, _ = w.Write(tgz.Bytes())
				default:
					http.NotFound(w, r)
				}
			}))
			defer s.Close()
			to := t.TempDir()
			cfg := npmreg.Load(func(k string) string {
				if k == "npm_config_registry" {
					return s.URL
				}
				return ""
			}, "")
			err := fetchApp(context.Background(), s.Client(), cfg, "1.2.3", to)
			if (err == nil) != c.ok {
				t.Fatalf("err = %v", err)
			}
			if _, err := os.Stat(filepath.Join(to, "package", "bin", "matomezu.exe")); (err == nil) != c.ok {
				t.Fatalf("opened = %v", err)
			}
		})
	}
}

func TestUserPathDir(t *testing.T) {
	const dir = `C:\Users\a\.matomezu\app`
	for _, c := range []struct{ path, with, without string }{
		{"", dir, ""},
		{`%USERPROFILE%\bin`, `%USERPROFILE%\bin;` + dir, `%USERPROFILE%\bin`},
		{`C:\x;`, `C:\x;` + dir, `C:\x;`},
		{`C:\x;c:\users\A\.matomezu\app\;C:\y`, `C:\x;c:\users\A\.matomezu\app\;C:\y`, `C:\x;C:\y`},
	} {
		if got := withPathDir(c.path, dir); got != c.with {
			t.Errorf("withPathDir(%q) = %q; want %q", c.path, got, c.with)
		}
		if got := withoutPathDir(c.path, dir); got != c.without {
			t.Errorf("withoutPathDir(%q) = %q; want %q", c.path, got, c.without)
		}
	}
}

// appHome は、ホームを使い捨てのフォルダにして、その中の本体の置き場を返す
func appHome(t *testing.T) string {
	h := t.TempDir()
	t.Setenv("HOME", h)
	t.Setenv("USERPROFILE", h)
	dir, err := home.AppDir()
	if err != nil {
		t.Fatal(err)
	}
	return dir
}

// 前の更新が印を書く所で止まっていても、次の更新で印が動いている版になる。新しい印は古くしない
func TestFixAppMark(t *testing.T) {
	dir := appHome(t)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct{ now, want string }{{"1.0.0", "1.0.0"}, {"1.1.0", "1.1.0"}, {"1.0.0", "1.1.0"}} {
		if err := fixAppMark(dir, c.now); err != nil {
			t.Fatal(err)
		}
		if in, err := home.ReadInstalled(dir); err != nil || in == nil || in.Version != c.want {
			t.Fatalf("mark after %s = %+v, %v; want %s", c.now, in, err, c.want)
		}
	}
}

// 更新の間に外されていれば、入れ直さない
func TestAnUpdateDoesNotBringBackARemovedApp(t *testing.T) {
	dir := appHome(t)
	if err := (&installAppCmd{Update: true}).place(dir); err == nil {
		t.Fatal("placed")
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatalf("the folder is back: %v", err)
	}
}

// install.ps1 で入れた物は、npm の matomezu から継いだ環境変数があっても、自分の場所で見分ける（更新の道具も、プラグインのフォルダも）
func TestAnAppIsToldByItsPlace(t *testing.T) {
	const npm = "/usr/local/lib/node_modules/matomezu"
	dir := appHome(t)
	if err := os.MkdirAll(filepath.Join(dir, "plugin"), 0o755); err != nil {
		t.Fatal(err)
	}
	exe := filepath.Join(dir, appExe)
	if in, ok := installerOf(exe, npm); !ok || in.app != exe {
		t.Fatalf("installer = %+v, %v", in, ok)
	}
	if in, ok := installerOf(filepath.Join(t.TempDir(), appExe), npm); !ok || in.name != "npm" {
		t.Fatalf("installer of npm = %+v, %v", in, ok)
	}
	if got, err := pluginPath("claude", npm, exe); err != nil || got != filepath.Join(dir, "plugin") {
		t.Fatalf("plugin = %q, %v", got, err)
	}
}

func TestUpdateOfAnAppGoesOnWithThePlacedExecutable(t *testing.T) {
	u, ran, _ := fakeUpdater(map[string]bool{"claude": true}, map[string]bool{"claude": true}, false)
	u.updateApp = func(from string) error {
		*ran = append(*ran, "update the app from "+from)
		return nil
	}
	in := installer{name: "install.ps1", app: "/app/matomezu.exe"}
	if err := u.update(in, true, "1.0.0", false, false); err != nil {
		t.Fatal(err)
	}
	if err := u.finish(in, "1.0.0", "2.0.0"); err != nil {
		t.Fatal(err)
	}
	want := []string{
		"forget the pane keys",
		"update the app from 1.0.0",
		"/app/matomezu.exe update --placed --from=1.0.0",
		"forget the pane keys",
		"/bin/matomezu version",
		"/app/matomezu.exe version",
		"/app/matomezu.exe plugin install claude",
		"restart the server",
	}
	if !reflect.DeepEqual(*ran, want) {
		t.Fatalf("ran %q; want %q", *ran, want)
	}
}
