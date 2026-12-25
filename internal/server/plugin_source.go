package server

// インストール元から入れる元を取ってくる: このマシンの場所（フォルダ・matomezu.json・zip・tgz）・npm のパッケージ・URL（zip・tgz）。
// 取ってきた物は、保管庫フォルダの plugins の中の . で始まる作業用のフォルダに広げる（立つときに読まず、SetPluginsDir が消す）。
// 取りに行くのは、利用者の画面と、このマシンのコマンドの頼みだけ（口は screen と auth で包む。ビジター・AI の MCP・ほかのホストからは来ない）。
// npm のパッケージのスクリプトは走らせず、package.json は name と version を読むだけ

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/internal/npmreg"
	"github.com/umaxyon/matomezu/internal/plugin"
)

// fetchTimeout は、npm や URL から取ってくるのを待つ長さ
const fetchTimeout = 2 * time.Minute

// fetched は、取ってきた入れる元: 開発者プロジェクトのフォルダ dir、消す作業用のフォルダ temp（常駐のマシンのフォルダを読んだ物は空）、インストール元
type fetched struct {
	dir, temp string // 写したか広げた開発者プロジェクトのフォルダと、それを包む作業用のフォルダ
	from      string // 写す前のフォルダ（このマシンのフォルダから写した物だけ。入れるまでに変わったかを見る）
	origin    plugin.Origin
	npm       *npmreg.Package // npm から取った物（package.json と比べる）
}

// fetch は、インストール元 src から入れる元を取ってくる
func (h *Hub) fetch(src plugin.Source) (*fetched, error) {
	switch src.Kind {
	case plugin.OriginPath:
		return h.fetchPath(src.Path)
	case plugin.OriginNpm:
		return h.fetchNpm(src.Spec)
	case plugin.OriginURL:
		return h.fetchURL(src.URL)
	case plugin.OriginBundled:
		return h.fetchBundled(src.ID)
	default:
		return nil, fmt.Errorf("unknown kind of install source %q", src.Kind)
	}
}

// fetchPath は、常駐のマシンの場所 p（Windows の形でもよい）: 開発者プロジェクトのフォルダか、その中の matomezu.json か、それを包んだ zip か tgz
func (h *Hub) fetchPath(p string) (*fetched, error) {
	at := hostDir(p)
	if abs, err := filepath.Abs(at); err == nil {
		at = abs
	}
	st, err := os.Stat(at)
	if err != nil {
		return nil, fmt.Errorf("%w: %s", errSourceNotFound, at)
	}
	origin := plugin.Origin{Kind: plugin.OriginPath, Path: at}
	switch {
	case st.IsDir():
		return h.takeFolder(at, origin)
	case filepath.Base(at) == "matomezu.json":
		origin.Path = filepath.Dir(at)
		return h.takeFolder(origin.Path, origin)
	case isPacked(at):
		if st.Size() > maxStagedZip {
			return nil, fmt.Errorf("%s is larger than %d bytes", at, maxStagedZip)
		}
		body, err := os.ReadFile(at)
		if err != nil {
			return nil, err
		}
		return h.unpack(body, origin)
	default:
		return nil, fmt.Errorf("%w: %s is not a folder, a matomezu.json, a zip or a tgz", errSourceNotFound, at)
	}
}

func isPacked(p string) bool {
	n := strings.ToLower(p)
	return strings.HasSuffix(n, ".zip") || strings.HasSuffix(n, ".tgz") || strings.HasSuffix(n, ".tar.gz")
}

// stageTemp は、入れる元を置く作業用のフォルダを作る
func (h *Hub) stageTemp() (string, error) {
	root, err := h.installRoot()
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(root, 0o755); err != nil {
		return "", err
	}
	return os.MkdirTemp(root, stagePrefix)
}

// takeFolder は、このマシンの開発者プロジェクトのフォルダ from を作業用のフォルダに写す（読むのも入れるのも、写した物から）
func (h *Hub) takeFolder(from string, origin plugin.Origin) (*fetched, error) {
	temp, err := h.stageTemp()
	if err != nil {
		return nil, err
	}
	dir := filepath.Join(temp, "project")
	if err := plugin.CopyCheckedProject(from, dir); err != nil {
		_ = os.RemoveAll(temp)
		return nil, err
	}
	return &fetched{dir: dir, temp: temp, from: from, origin: origin}, nil
}

// unpack は、zip か tgz の body を作業用のフォルダに広げる（中身の頭で見分ける）
func (h *Hub) unpack(body []byte, origin plugin.Origin) (*fetched, error) {
	temp, err := h.stageTemp()
	if err != nil {
		return nil, err
	}
	var dir string
	switch {
	case bytes.HasPrefix(body, []byte("PK\x03\x04")):
		dir, err = unzipProject(body, temp)
	case bytes.HasPrefix(body, []byte{0x1f, 0x8b}):
		dir, err = untgzProject(body, temp)
	default:
		err = errors.New("it is not a zip or a tgz")
	}
	if err != nil {
		_ = os.RemoveAll(temp)
		return nil, err
	}
	return &fetched{dir: dir, temp: temp, origin: origin}, nil
}

// fetchNpm は、npm の名前と版 spec のパッケージを、npm の設定のレジストリから取る
func (h *Hub) fetchNpm(spec string) (*fetched, error) {
	ctx, cancel := context.WithTimeout(context.Background(), fetchTimeout)
	defer cancel()
	config := npmreg.FromEnv
	if h.npmConfig != nil {
		config = h.npmConfig
	}
	p, err := config().Fetch(ctx, http.DefaultClient, spec, maxStagedZip)
	if errors.Is(err, npmreg.ErrNotFound) {
		return nil, fmt.Errorf("%w: %v", errSourceNotFound, err)
	}
	if err != nil {
		return nil, err
	}
	f, err := h.unpack(p.Tarball, plugin.Origin{Kind: plugin.OriginNpm, Registry: p.Registry, Name: p.Name})
	if err != nil {
		return nil, err
	}
	f.npm = p
	return f, nil
}

// checkNpm は、npm から取った物の package.json の name と version が、プラグインの id と版と同じかを確かめる
func checkNpm(f *fetched, m plugin.Manifest) error {
	if f.npm == nil {
		return nil
	}
	if f.npm.Name != m.ID {
		return fmt.Errorf("the npm package %s names the plugin %s: they must be the same", f.npm.Name, m.ID)
	}
	if f.npm.Version != m.Version {
		return fmt.Errorf("the npm package %s@%s is the plugin's version %s: they must be the same", f.npm.Name, f.npm.Version, m.Version)
	}
	var pkg struct {
		Name    string `json:"name"`
		Version string `json:"version"`
	}
	b, err := os.ReadFile(filepath.Join(f.dir, "package.json"))
	if err == nil {
		err = json.Unmarshal(b, &pkg)
	}
	if err != nil || pkg.Name != f.npm.Name || pkg.Version != f.npm.Version {
		return fmt.Errorf("the package.json of the npm package %s@%s does not name it", f.npm.Name, f.npm.Version)
	}
	return nil
}

// checkURL は、取りに行ってよい URL か: https か、localhost への http。中に利用者名や鍵を持たない
func checkURL(raw string) (*url.URL, error) {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return nil, errors.New("the URL could not be read")
	}
	if u.User != nil {
		return nil, errors.New("the URL must not have a user name or a password in it")
	}
	switch u.Scheme {
	case "https":
	case "http":
		if !npmreg.Loopback(u.Hostname()) {
			return nil, errors.New("only https URLs can be installed from (http only on localhost)")
		}
	default:
		return nil, errors.New("it is not an http or https URL")
	}
	return u, nil
}

// sourceShown は、ログに出してよい形のインストール元: 種類と、場所か、利用者名とクエリを除いた URL
func sourceShown(src plugin.Source) string {
	switch src.Kind {
	case plugin.OriginPath:
		return string(src.Kind) + " " + src.Path
	case plugin.OriginURL:
		if u, err := url.Parse(src.URL); err == nil {
			return string(src.Kind) + " " + npmreg.ShownURL(u)
		}
	}
	return string(src.Kind)
}

// fetchURL は、URL の zip か tgz を取る（https から http へ移るリダイレクトは断る）
func (h *Hub) fetchURL(raw string) (*fetched, error) {
	u, err := checkURL(raw)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), fetchTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, err
	}
	client := npmreg.Client(http.DefaultClient)
	base := client.CheckRedirect
	client.CheckRedirect = func(r *http.Request, via []*http.Request) error {
		if r.URL.Scheme == "http" && !npmreg.Loopback(r.URL.Hostname()) {
			return errors.New("refused a redirect to http")
		}
		return base(r, via)
	}
	// 残す・出す URL は、クエリと # のあとを除いた物（署名付きの URL の鍵を、インストール元の記録と画面に出さない）
	shown := npmreg.ShownURL(u)
	res, err := client.Do(req)
	if err != nil {
		return nil, npmreg.CleanError(err)
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusNotFound {
		return nil, fmt.Errorf("%w: %s", errSourceNotFound, shown)
	}
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s answered %s", u.Host, res.Status)
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, maxStagedZip+1))
	if err != nil {
		return nil, err
	}
	if len(body) > maxStagedZip {
		return nil, fmt.Errorf("it is larger than %d bytes", maxStagedZip)
	}
	return h.unpack(body, plugin.Origin{Kind: plugin.OriginURL, URL: shown})
}
