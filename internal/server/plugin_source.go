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
	"net"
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

// InstallSource は、インストール元の名指し（Kind で種類を分け、その種類の欄だけを持つ）。
// 利用者が打つ文字（コマンドの引数・画面の欄）は SourceFromText で分ける。種類を知っている呼び手は直に作る
type InstallSource struct {
	Kind plugin.OriginKind `json:"kind"` // path・npm・url（upload は窓が送った zip で、ここでは名指さない）
	Path string            `json:"path,omitempty"`
	Spec string            `json:"spec,omitempty"` // npm の名前と版（@you/hello@1.2.0）
	URL  string            `json:"url,omitempty"`
}

// SourceFromText は、利用者が打った text を分ける: http:// か https:// で始まれば URL、場所の形（/・.・~ で始まる、\ を含む、C: のような頭）か
// 在る場所（exists）なら場所、ほかは npm の名前
func SourceFromText(text string, exists func(string) bool) InstallSource {
	t := strings.TrimSpace(text)
	lower := strings.ToLower(t)
	switch {
	case strings.HasPrefix(lower, "https://") || strings.HasPrefix(lower, "http://"):
		return InstallSource{Kind: plugin.OriginURL, URL: t}
	case strings.ContainsAny(t[:min(len(t), 1)], "/.~") || strings.Contains(t, `\`) || windowsPath.MatchString(t) || exists(t):
		return InstallSource{Kind: plugin.OriginPath, Path: t}
	default:
		return InstallSource{Kind: plugin.OriginNpm, Spec: t}
	}
}

// fetched は、取ってきた入れる元: 開発者プロジェクトのフォルダ dir、消す作業用のフォルダ temp（常駐のマシンのフォルダを読んだ物は空）、インストール元
type fetched struct {
	dir, temp string
	origin    plugin.Origin
	npm       *npmreg.Package // npm から取った物（package.json と比べる）
}

// fetch は、インストール元 src から入れる元を取ってくる
func (h *Hub) fetch(src InstallSource) (*fetched, error) {
	switch src.Kind {
	case plugin.OriginPath:
		return h.fetchPath(src.Path)
	case plugin.OriginNpm:
		return h.fetchNpm(src.Spec)
	case plugin.OriginURL:
		return h.fetchURL(src.URL)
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
		return &fetched{dir: at, origin: origin}, nil
	case filepath.Base(at) == "matomezu.json":
		origin.Path = filepath.Dir(at)
		return &fetched{dir: filepath.Dir(at), origin: origin}, nil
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

// unpack は、zip か tgz の body を作業用のフォルダに広げる（中身の頭で見分ける）
func (h *Hub) unpack(body []byte, origin plugin.Origin) (*fetched, error) {
	root, err := h.installRoot()
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(root, 0o755); err != nil {
		return nil, err
	}
	temp, err := os.MkdirTemp(root, stagePrefix)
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
		return nil, fmt.Errorf("%q is not a URL", raw)
	}
	if u.User != nil {
		return nil, errors.New("the URL must not have a user name or a password in it")
	}
	switch u.Scheme {
	case "https":
	case "http":
		if !isLoopback(u.Hostname()) {
			return nil, errors.New("only https URLs can be installed from (http only on localhost)")
		}
	default:
		return nil, fmt.Errorf("%q is not an http or https URL", raw)
	}
	return u, nil
}

func isLoopback(host string) bool {
	if strings.EqualFold(host, "localhost") {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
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
		if r.URL.Scheme == "http" && !isLoopback(r.URL.Hostname()) {
			return errors.New("refused a redirect to http")
		}
		return base(r, via)
	}
	res, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusNotFound {
		return nil, fmt.Errorf("%w: %s", errSourceNotFound, u.Redacted())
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
	return h.unpack(body, plugin.Origin{Kind: plugin.OriginURL, URL: u.String()})
}
