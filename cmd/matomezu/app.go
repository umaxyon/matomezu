package main

// npm を使わない入れ方（Windows の install.ps1）: レジストリから実行ファイルのパッケージ（AI のプラグインも入っている）を HTTP で取り、中身を確かめて開き、
// その中の新しい実行ファイルの matomezu install-app に置かせる。最初の 1 回の、取る・確かめる・開くは install.ps1 が行い、置くのは同じ install-app

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha512"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/gofrs/flock"

	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/npmreg"
)

// appPackage は、install.ps1 で入れる実行ファイルのパッケージ（scripts/npm-pack/manifest.ts の platformPackageName と同じ）
const appPackage = "@matomezu/cli-win32-x64"

// appExe は、置き場の実行ファイルの名前
const appExe = "matomezu.exe"

// appDownloadTimeout は、パッケージを取るのを待つ長さ
const appDownloadTimeout = 10 * time.Minute

// appDownloadMax は、パッケージの大きさの上限（バイト）
const appDownloadMax = 500 << 20

// installAgain は、install.ps1 で入れた物を入れ直すコマンド（PowerShell で打つ。install.ps1 の頭と同じ）
const installAgain = "irm https://raw.githubusercontent.com/umaxyon/matomezu/main/install.ps1 | iex"

type installAppCmd struct {
	Update bool `help:"Only replace a matomezu that is already there (matomezu update)."`
}

// appPlugins は、置き場に置く AI のプラグインのフォルダ（Windows の実行ファイルのパッケージの中と同じ名前）
func appPlugins() []string {
	var folders []string
	for _, c := range aiClients {
		if c.packageFolder != "" {
			folders = append(folders, c.packageFolder)
		}
	}
	return folders
}

// appLock は、置き場 dir に置く・外すのを順に行う鍵（置き場ごと消せるように、隣に置く）
func appLock(dir string) *flock.Flock {
	return flock.New(filepath.Join(filepath.Dir(dir), "app.lock"))
}

// withAppLock は、ほかの matomezu が置き場 dir に置くか外すのを終えるまで待ってから run を行う
func withAppLock(dir string, run func() error) error {
	if err := os.MkdirAll(filepath.Dir(dir), 0o755); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	lock := appLock(dir)
	if ok, err := lock.TryLockContext(ctx, 100*time.Millisecond); err != nil || !ok {
		return errors.Join(errors.New("another matomezu is being installed or removed: try again later"), err)
	}
	defer lock.Unlock()
	return run()
}

// Run は、この実行ファイルの入ったパッケージを置き場に置き、利用者の PATH に足す。初めて入れるとき、ほかの入れ方の matomezu が PATH にあれば断る
func (c *installAppCmd) Run() error {
	if version == devVersion {
		return errors.New("this matomezu is a development build")
	}
	dir, err := home.AppDir()
	if err != nil {
		return err
	}
	return withAppLock(dir, func() error { return c.place(dir) })
}

// place は、置き場 dir に置く。待つ間に、もっと新しい版が入っていれば置かない
func (c *installAppCmd) place(dir string) error {
	_, err := os.Stat(filepath.Join(dir, appExe))
	had := err == nil
	if c.Update && !had {
		return errors.New("matomezu was removed while updating")
	}
	if !had {
		if others := outside(dir, findAllOnPath("matomezu")); len(others) > 0 {
			name := typedName("matomezu")
			return fmt.Errorf("matomezu is already installed another way: %s\nUpdate it with: %s update\nOr remove it first (%s plugin remove, then %s uninstall -g matomezu) and run this again", others[0], name, name, typedName("npm"))
		}
	}
	if in, _ := home.ReadInstalled(dir); !had || in == nil || !versionLess(version, in.Version) {
		from := filepath.Dir(filepath.Dir(selfExecutable()))
		if err := home.PlaceApp(from, dir, appExe, version, appPlugins()); err != nil {
			return err
		}
	}
	home.DropRemovedExes(dir, os.TempDir())
	if err := changeUserPath(func(path string) string { return withPathDir(path, dir) }); err != nil {
		return fmt.Errorf("matomezu is in %s, but the folder could not be added to your PATH: %w", dir, err)
	}
	if !had {
		fmt.Printf("matomezu %s is installed in %s.\nNext, add it to your AI program: matomezu plugin install claude (or codex)\nIf Claude Desktop is open, quit it completely and start it again.\n", version, dir)
	}
	return nil
}

// outside は、paths のうちフォルダ dir の直下に無い物
func outside(dir string, paths []string) []string {
	var out []string
	for _, p := range paths {
		if !samePathDir(filepath.Dir(p), dir) {
			out = append(out, p)
		}
	}
	return out
}

// updateApp は、版 from より新しい版があれば取って、その実行ファイルの install-app を run で流す。無ければ、置き場 dir の印を確かめるだけ
func updateApp(dir, from string, run func(name string, args ...string) error) error {
	cfg := npmreg.FromEnv()
	registry := cfg.Registry("matomezu")
	ctx, cancel := context.WithTimeout(context.Background(), appDownloadTimeout)
	defer cancel()
	to, err := latestVersion(ctx, http.DefaultClient, cfg)
	if err != nil {
		return err
	}
	if !versionLess(from, to) {
		return fixAppMark(dir, from)
	}
	tmp, err := os.MkdirTemp("", "matomezu-update-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	if err := fetchApp(ctx, http.DefaultClient, registry, to, tmp); err != nil {
		return err
	}
	return run(filepath.Join(tmp, "package", "bin", appExe), "install-app", "--update")
}

// fixAppMark は、前の更新が印を書く所で止まっていれば（印が無いか、動いている版 now より古い）、印を now にする（印が古いままだと、古い常駐が立て直されない）
func fixAppMark(dir, now string) error {
	return withAppLock(dir, func() error {
		if in, _ := home.ReadInstalled(dir); in != nil && !versionLess(in.Version, now) {
			return nil
		}
		return home.MarkApp(dir, appExe, now)
	})
}

// fetchApp は、レジストリ registry の版 v のパッケージを取り、中身がレジストリの言う物（sha512）か確かめてから、フォルダ to に開く
func fetchApp(ctx context.Context, client *http.Client, registry, v, to string) error {
	b, err := download(ctx, client, registry+strings.Replace(appPackage, "/", "%2f", 1)+"/"+v, 1<<20)
	if err != nil {
		return err
	}
	var about struct {
		Dist struct {
			Tarball   string `json:"tarball"`
			Integrity string `json:"integrity"`
		} `json:"dist"`
	}
	if err := json.Unmarshal(b, &about); err != nil {
		return err
	}
	tgz, err := download(ctx, client, about.Dist.Tarball, appDownloadMax)
	if err != nil {
		return err
	}
	sum := sha512.Sum512(tgz)
	if about.Dist.Integrity != "sha512-"+base64.StdEncoding.EncodeToString(sum[:]) {
		return fmt.Errorf("%s is not what the registry says it is (sha512 differs)", about.Dist.Tarball)
	}
	return untar(bytes.NewReader(tgz), to)
}

// download は、url の中身（max バイトを超えれば断る）
func download(ctx context.Context, client *http.Client, url string, max int64) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	res, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s answered %s", url, res.Status)
	}
	b, err := io.ReadAll(io.LimitReader(res.Body, max+1))
	if err == nil && int64(len(b)) > max {
		err = fmt.Errorf("%s is too large", url)
	}
	return b, err
}

// untar は、tgz のファイルをフォルダ to に開く（to の外を指す名前は断る）
func untar(r io.Reader, to string) error {
	z, err := gzip.NewReader(r)
	if err != nil {
		return err
	}
	root, err := os.OpenRoot(to)
	if err != nil {
		return err
	}
	defer root.Close()
	for t := tar.NewReader(z); ; {
		h, err := t.Next()
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return err
		}
		if h.Typeflag != tar.TypeReg {
			continue
		}
		name := filepath.FromSlash(h.Name)
		if err := root.MkdirAll(filepath.Dir(name), 0o755); err != nil {
			return err
		}
		f, err := root.OpenFile(name, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
		if err != nil {
			return err
		}
		if _, err := io.Copy(f, t); err != nil {
			f.Close()
			return err
		}
		if err := f.Close(); err != nil {
			return err
		}
	}
}

// samePathDir は、Windows の PATH に書くフォルダとして同じか（大文字と小文字、末尾の \ を区別しない）
func samePathDir(a, b string) bool {
	return strings.EqualFold(strings.TrimRight(a, `\/`), strings.TrimRight(b, `\/`))
}

// withPathDir は、Windows の PATH の値 path の終わりにフォルダ dir を足した物（もうあればそのまま）
func withPathDir(path, dir string) string {
	for _, d := range strings.Split(path, ";") {
		if samePathDir(d, dir) {
			return path
		}
	}
	if path == "" || strings.HasSuffix(path, ";") {
		return path + dir
	}
	return path + ";" + dir
}

// withoutPathDir は、Windows の PATH の値 path からフォルダ dir を外した物
func withoutPathDir(path, dir string) string {
	var kept []string
	for _, d := range strings.Split(path, ";") {
		if !samePathDir(d, dir) {
			kept = append(kept, d)
		}
	}
	return strings.Join(kept, ";")
}
