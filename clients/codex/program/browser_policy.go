package program

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"net/netip"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/pelletier/go-toml/v2"
)

// BrowserPolicy は Windows 版の利用者設定のうち、常駐の番地に対する Browser Use の制限だけを扱う。
// 設定ファイルの記載を確かめる。起動中の個々の会話への適用状況は分からない。
type BrowserPolicy struct {
	mu     sync.Mutex
	path   string
	origin string
}

// NewBrowserPolicy の番地は常駐が待ち受ける URL。画面から渡された番地やパスは使わない。
func NewBrowserPolicy(home, address string) (*BrowserPolicy, error) {
	origin := strings.TrimSuffix(address, "/")
	addr, err := netip.ParseAddrPort(strings.TrimPrefix(origin, "http://"))
	if err != nil || !addr.Addr().IsLoopback() || addr.Port() == 0 || origin != "http://"+addr.String() || !filepath.IsAbs(home) {
		return nil, errors.New("invalid local browser settings")
	}
	return &BrowserPolicy{path: filepath.Join(home, "config.toml"), origin: origin}, nil
}

var errBrowserSettings = errors.New("cannot verify browser settings")

// policyFile は通常ファイルだけを開く。存在しない設定を作るときは排他的に作る。
func (p *BrowserPolicy) read() ([]byte, error) {
	info, err := os.Lstat(p.path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil || !info.Mode().IsRegular() {
		return nil, errBrowserSettings
	}
	data, err := os.ReadFile(p.path)
	if err != nil {
		return nil, errBrowserSettings
	}
	return data, nil
}

// access は番地の完全一致だけを認める。設定の他の箇所や構文エラーの内容は画面に返さない。
func (p *BrowserPolicy) access(data []byte) (string, error) {
	var cfg map[string]any
	if err := toml.Unmarshal(data, &cfg); err != nil {
		return "", errBrowserSettings
	}
	browser, _ := cfg["browser_use"].(map[string]any)
	origins, _ := browser["origins"].(map[string]any)
	site, ok := origins[p.origin].(map[string]any)
	if !ok {
		return "", nil
	}
	if site["access"] == "deny" {
		return "deny", nil
	}
	return "", errors.New("existing browser settings for this site")
}

// Denied は読み取り・解析に失敗した場合も false。
func (p *BrowserPolicy) Denied() bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	data, err := p.read()
	if err != nil {
		return false
	}
	access, err := p.access(data)
	return err == nil && access == "deny"
}

// Plan は追記する文字列と、利用者が承認したときにだけ呼ぶ関数を返す。
// 設定済みなら追加はない。設定が変わったら確認をやり直す。
func (p *BrowserPolicy) Plan() (string, func() error, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	data, err := p.read()
	if err != nil {
		return "", nil, err
	}
	access, err := p.access(data)
	if err != nil {
		return "", nil, err
	}
	if access == "deny" {
		return "", nil, nil
	}
	add := fmt.Sprintf("\n[browser_use.origins.%q]\naccess = \"deny\"\n", p.origin)
	if bytes.Contains(data, []byte("\r\n")) {
		add = strings.ReplaceAll(add, "\n", "\r\n")
	}
	if v, err := p.access(append(bytes.Clone(data), add...)); err != nil || v != "deny" {
		return "", nil, errBrowserSettings
	}
	return add, func() error { return p.apply(data, add) }, nil
}

func (p *BrowserPolicy) apply(before []byte, add string) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	current, err := p.read()
	if err != nil || !bytes.Equal(before, current) || (before == nil) != (current == nil) {
		return errBrowserSettings
	}
	if before == nil {
		file, err := os.OpenFile(p.path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if err != nil {
			return errBrowserSettings
		}
		return p.appendRule(file, before, add)
	}
	backup, err := os.CreateTemp(filepath.Dir(p.path), "config.toml.matomezu-*.bak")
	if err != nil {
		return errBrowserSettings
	}
	if err := writePolicy(backup, string(before)); err != nil {
		return err
	}
	file, err := os.OpenFile(p.path, os.O_RDWR|os.O_APPEND, 0)
	if err != nil {
		return errBrowserSettings
	}
	opened, statErr := file.Stat()
	target, pathErr := os.Lstat(p.path)
	if statErr != nil || pathErr != nil || !target.Mode().IsRegular() || !os.SameFile(opened, target) {
		file.Close()
		return errBrowserSettings
	}
	actual, err := io.ReadAll(file)
	if err != nil || !bytes.Equal(actual, before) {
		file.Close()
		return errBrowserSettings
	}
	return p.appendRule(file, before, add)
}

// appendRule は書く直前の確認のあとにも別の編集があり得るため、書いた結果を読み直す。
func (p *BrowserPolicy) appendRule(file *os.File, before []byte, add string) error {
	if err := writePolicy(file, add); err != nil {
		return err
	}
	got, err := p.read()
	if err != nil || !bytes.Equal(got, append(bytes.Clone(before), add...)) {
		return errBrowserSettings
	}
	return nil
}

func writePolicy(file *os.File, data string) error {
	_, err := file.WriteString(data)
	if err == nil {
		err = file.Sync()
	}
	if closeErr := file.Close(); err != nil || closeErr != nil {
		return errBrowserSettings
	}
	return nil
}
