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

	"github.com/umaxyon/matomezu/internal/home"
)

// appPackage は、install.ps1 で入れる実行ファイルのパッケージ（scripts/npm-pack/manifest.ts の platformPackageName と同じ）
const appPackage = "@matomezu/cli-win32-x64"

// appExe は、置き場の実行ファイルの名前
const appExe = "matomezu.exe"

// appDownloadTimeout は、パッケージを取るのを待つ長さ
const appDownloadTimeout = 10 * time.Minute

// appDownloadMax は、パッケージの大きさの上限（バイト）
const appDownloadMax = 500 << 20

type installAppCmd struct{}

// Run は、この実行ファイルの入ったパッケージを置き場に置き、利用者の PATH に足す。初めて入れるとき、ほかの入れ方の matomezu が PATH にあれば断る
func (c *installAppCmd) Run() error {
	if version == devVersion {
		return errors.New("this matomezu is a development build")
	}
	dir, err := home.AppDir()
	if err != nil {
		return err
	}
	_, had := home.AppOf(filepath.Join(dir, appExe))
	if had == nil {
		if others := outside(dir, findAllOnPath("matomezu")); len(others) > 0 {
			name := typedName("matomezu")
			return fmt.Errorf("matomezu is already installed another way: %s\nUpdate it with: %s update\nOr remove it first (%s plugin remove, then %s uninstall -g matomezu) and run this again", others[0], name, name, typedName("npm"))
		}
	}
	from := filepath.Dir(filepath.Dir(selfExecutable()))
	if err := home.PlaceApp(from, dir, appExe, version); err != nil {
		return err
	}
	if err := changeUserPath(func(path string) string { return withPathDir(path, dir) }); err != nil {
		return fmt.Errorf("matomezu is in %s, but the folder could not be added to your PATH: %w", dir, err)
	}
	if had == nil {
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

// updateApp は、from より新しい版があれば取って、その実行ファイルの install-app を run で流す（新しい版が無ければ何もしない）
func updateApp(from string, run func(name string, args ...string) error) error {
	userHome, _ := os.UserHomeDir()
	registry := registryURL(os.Getenv, userHome)
	ctx, cancel := context.WithTimeout(context.Background(), appDownloadTimeout)
	defer cancel()
	to, err := latestVersion(ctx, http.DefaultClient, registry)
	if err != nil {
		return err
	}
	if !versionLess(from, to) {
		return nil
	}
	tmp, err := os.MkdirTemp("", "matomezu-update-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	if err := fetchApp(ctx, http.DefaultClient, registry, to, tmp); err != nil {
		return err
	}
	return run(filepath.Join(tmp, "package", "bin", appExe), "install-app")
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
