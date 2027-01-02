// Package home は matomezu 保管庫フォルダ（利用者ごとに 1 つ）を扱う。
//
// フォルダには、常駐が 1 つだけ立つための鍵（server.lock）と、立っている常駐のつなぎ方（server.json）と、利用者が選んだ常駐のポート（port.json）と、画面と画面 cookie を持つブラウザの鍵のハッシュ（cookies.json）を置く。
// ブックのデータもこのフォルダに置く。作業のあいだだけ使う大きな一時ファイルは、このフォルダの tmp に置く。
package home

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"time"

	"github.com/gofrs/flock"

	"github.com/umaxyon/matomezu/internal/privatefile"
)

// EnvHome は matomezu 保管庫フォルダを指定する環境変数。テストと開発で、利用者が使っている matomezu 保管庫フォルダに触らないために使う
const EnvHome = "MATOMEZU_HOME"

const (
	lockName       = "server.lock"
	serverName     = "server.json"
	portName       = "port.json"
	hostPortName   = "host-port.json"
	cookiesName    = "cookies.json"
	screenPortName = "screen-port.json"
	screenCertName = "screen-cert.pem"
)

// Dir は matomezu 保管庫フォルダの場所。EnvHome があればそれ、無ければどの OS でもホームの下の .matomezu。
// Windows で AppData の下に置かないのは、MSIX のパッケージの中（Claude Desktop の Code タブ）から起動されると、AppData の下に新しく作る物がそのパッケージだけの場所（%LOCALAPPDATA%\Packages\<パッケージ>\LocalCache）へ付け替わり、利用者が外で打つ matomezu と別の保管庫になるため（Microsoft Learn「Understanding how packaged desktop apps run on Windows」）。
func Dir() (string, error) {
	if d := os.Getenv(EnvHome); d != "" {
		return filepath.Abs(d)
	}
	return defaultDir()
}

func defaultDir() (string, error) {
	h, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(h, ".matomezu"), nil
}

// Home は、作った（あれば開いた）matomezu 保管庫フォルダ
type Home struct {
	Dir string
}

// Open はフォルダを本人だけが読み書きできる権限で作り、開く。
// 在れば、既定の場所の物だけ本人だけに直す（Linux と macOS。直せなくても開く）。EnvHome で選ばれた在るフォルダは、ほかの物も入っていることがあるので変えない。
// Windows でホームの下に作る物は、許可をホームから継がせる（本人だけに絞ると、ほかの OS 利用者として動く AI のプログラムのサンドボックスから使えなくなる）
func Open(dir string) (*Home, error) {
	if err := createPrivateDir(dir); err != nil {
		return nil, err
	}
	if def, err := defaultDir(); err == nil && dir == def {
		_ = privatefile.RestrictMine(dir)
	}
	return &Home{Dir: dir}, nil
}

// createPrivateDir は、保管庫フォルダとその中のフォルダを、本人だけが読み書きできる権限で作る。
// Windows でホームの下に作る物は、許可をホームから継がせる
func createPrivateDir(dir string) error {
	create := privatefile.CreateDir
	if runtime.GOOS == "windows" && inUserHome(dir) {
		create = func(dir string) error { return os.MkdirAll(dir, 0o700) }
	}
	return create(dir)
}

func inUserHome(dir string) bool {
	h, err := os.UserHomeDir()
	if err != nil {
		return false
	}
	rel, err := filepath.Rel(h, dir)
	return err == nil && filepath.IsLocal(rel)
}

// Lock が鍵を取るのを試す回数と間
const (
	lockTries = 5
	lockRetry = 20 * time.Millisecond
)

// ErrRunning は、常駐がすでに立っていること
var ErrRunning = errors.New("the matomezu server is already running")

// Lock は常駐の鍵を取る。取れなければ ErrRunning。常駐が止まるまで持ち、止まるときに Unlock する
func (h *Home) Lock() (*flock.Flock, error) {
	l := flock.New(filepath.Join(h.Dir, lockName))
	// Running は確かめるために鍵を一瞬取るので、取れなくても少しの間は試し直す
	for try := 1; ; try++ {
		ok, err := l.TryLock()
		if err != nil {
			return nil, err
		}
		if ok {
			return l, nil
		}
		if try == lockTries {
			return nil, ErrRunning
		}
		time.Sleep(lockRetry)
	}
}

// Running は、鍵を持つ常駐が立っているか（鍵を取れなければ立っている）
func (h *Home) Running() (bool, error) {
	l := flock.New(filepath.Join(h.Dir, lockName))
	// 共有で取る（ほかのプロセスが同時に確かめても、立っているとは見ない）
	ok, err := l.TryRLock()
	if err != nil {
		return false, err
	}
	if ok {
		return false, l.Unlock()
	}
	return true, nil
}

// Server は立っている常駐のつなぎ方。合言葉を知る者だけが、常駐を止めるなどの操作をできる
type Server struct {
	URL     string `json:"url"`
	Token   string `json:"token"`
	PID     int    `json:"pid"`
	Version string `json:"version"`
	// Engine は、常駐が埋め込んだ engine.js の印（engine.Print）。印を書かない常駐では空
	Engine string `json:"engine,omitempty"`
}

// writeFile は、保管庫フォルダの name を本人だけが読める権限で書く（書きかけを読ませないよう、別名に書いてから置き換える）
func (h *Home) writeFile(name string, b []byte) error {
	return privatefile.Replace(filepath.Join(h.Dir, name), b)
}

// WriteServer は server.json を本人だけが読める権限で書く（書きかけを読ませないよう、別名に書いてから置き換える）
func (h *Home) WriteServer(s Server) error {
	b, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		return err
	}
	return h.writeFile(serverName, b)
}

// ReadServer は server.json を読む。無ければ nil。鍵が空いていれば、残っているのは止まった常駐のもの
func (h *Home) ReadServer() (*Server, error) {
	b, err := os.ReadFile(filepath.Join(h.Dir, serverName))
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var s Server
	if err := json.Unmarshal(b, &s); err != nil {
		return nil, fmt.Errorf("%s: %w", serverName, err)
	}
	return &s, nil
}

// ReadPort は、利用者が選んだ常駐のポート（port.json）。選んでいなければ 0
func (h *Home) ReadPort() (int, error) {
	return h.readPort(portName)
}

// WritePort は、利用者が選んだ常駐のポートを port.json に書く（このあと立てる常駐は、選び直すまでこのポートで待つ）
func (h *Home) WritePort(port int) error {
	return h.writePort(portName, port)
}

// ReadHostPort は、ホストどうしの入口のポート（host-port.json。初めて開いたときに空いている番号を取って覚えた物）。覚えていなければ 0
func (h *Home) ReadHostPort() (int, error) {
	return h.readPort(hostPortName)
}

// WriteHostPort は、ホストどうしの入口のポートを覚える
func (h *Home) WriteHostPort(port int) error {
	return h.writePort(hostPortName, port)
}

// ReadScreenPort は、LAN の画面の入口のポート（screen-port.json。初めて開いたときに空いている番号を取って覚えた物）。覚えていなければ 0
func (h *Home) ReadScreenPort() (int, error) {
	return h.readPort(screenPortName)
}

// WriteScreenPort は、LAN の画面の入口のポートを覚える
func (h *Home) WriteScreenPort(port int) error {
	return h.writePort(screenPortName, port)
}

// ReadScreenCert は、LAN の画面の入口の鍵と証明書（screen-cert.pem）。無ければ空
func (h *Home) ReadScreenCert() ([]byte, error) {
	b, err := os.ReadFile(filepath.Join(h.Dir, screenCertName))
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	return b, err
}

// WriteScreenCert は、LAN の画面の入口の鍵と証明書を保存する（鍵を含むので、利用者だけが読める）
func (h *Home) WriteScreenCert(b []byte) error {
	return h.writeFile(screenCertName, b)
}

// HostKeyPath は、このホストの秘密鍵のファイル（ホスト id はこの鍵から決まる）
func (h *Home) HostKeyPath() string {
	return filepath.Join(h.Dir, "host.key")
}

func (h *Home) readPort(name string) (int, error) {
	b, err := os.ReadFile(filepath.Join(h.Dir, name))
	if errors.Is(err, fs.ErrNotExist) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	var p struct {
		Port int `json:"port"`
	}
	if err := json.Unmarshal(b, &p); err != nil {
		return 0, fmt.Errorf("%s: %w", name, err)
	}
	return p.Port, nil
}

func (h *Home) writePort(name string, port int) error {
	b, err := json.Marshal(struct {
		Port int `json:"port"`
	}{port})
	if err != nil {
		return err
	}
	return h.writeFile(name, b)
}

// RemoveServer は server.json を消す（常駐が止まるとき）
func (h *Home) RemoveServer() error {
	err := os.Remove(filepath.Join(h.Dir, serverName))
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	return err
}

// DataPath は、ブックと設定を置くデータベースのファイル
func (h *Home) DataPath() string {
	return filepath.Join(h.Dir, "data.db")
}

// PluginsDir は、入れた追加プラグインを置くフォルダ（install-plugin が写す先）
func (h *Home) PluginsDir() string {
	return filepath.Join(h.Dir, "plugins")
}

// TempDir は、作業のあいだだけ使う一時ファイルを置くフォルダ
func (h *Home) TempDir() string {
	return filepath.Join(h.Dir, "tmp")
}

// EnsureTemp は、一時ファイルのフォルダを、保管庫フォルダと同じ決まりの権限で作る
func (h *Home) EnsureTemp() error {
	return createPrivateDir(h.TempDir())
}

// ClearTemp は、前に動いた常駐やリストアが残した一時ファイルを消す。フォルダが無ければ何もしない
func (h *Home) ClearTemp() error {
	dir := h.TempDir()
	entries, err := os.ReadDir(dir)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	for _, e := range entries {
		if err := os.RemoveAll(filepath.Join(dir, e.Name())); err != nil {
			return err
		}
	}
	return nil
}

// LogPath は、裏で立てた常駐が出力を書くファイル
func (h *Home) LogPath() string {
	return filepath.Join(h.Dir, "server.log")
}

// RestoreLogPath は、画面からデータを戻したときの出力を書くファイル（戻すたびに書き直す）
func (h *Home) RestoreLogPath() string {
	return filepath.Join(h.Dir, "restore.log")
}

// HeldTextPath は、AI の側のフックが、AI に渡せるまでの文や、MCP に渡す物を書き留めるフォルダ（name で分ける）
func (h *Home) HeldTextPath(name string) string {
	return filepath.Join(h.Dir, name+"-held")
}

// UpdateLogPath は、画面から版を上げたときの出力を書くファイル（上げるたびに書き直す）
func (h *Home) UpdateLogPath() string {
	return filepath.Join(h.Dir, "update.log")
}

// clientPluginsName は、AI のプログラムに入れた部品の記録のファイル
const clientPluginsName = "client-plugins.json"

// ClientPluginsPath は、AI のプログラムに入れた部品の記録のファイル
func (h *Home) ClientPluginsPath() string { return filepath.Join(h.Dir, clientPluginsName) }

// ReadClientPlugins は、AI のプログラムに入れた部品の記録を読む（無ければ fs.ErrNotExist）
func (h *Home) ReadClientPlugins() ([]byte, error) {
	return os.ReadFile(h.ClientPluginsPath())
}

// WriteClientPlugins は、AI のプログラムに入れた部品の記録を書く
func (h *Home) WriteClientPlugins(b []byte) error { return h.writeFile(clientPluginsName, b) }

// NewToken は常駐ごとの合言葉を作る
func NewToken() (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

// CookieKey は、画面と画面 cookie を持つブラウザの鍵のハッシュと、最後に使った時刻・役・コードを受けたブラウザと開いた所・足した時刻（server.CookieKey と同じ形）
type CookieKey struct {
	Hash    string    `json:"hash"`
	Used    time.Time `json:"used"`
	Role    string    `json:"role,omitempty"`
	Browser string    `json:"browser,omitempty"`
	OS      string    `json:"os,omitempty"`
	From    string    `json:"from,omitempty"`
	Added   time.Time `json:"added,omitzero"`
}

// ReadCookieKeys は cookies.json を読む。無ければ空
func (h *Home) ReadCookieKeys() ([]CookieKey, error) {
	b, err := os.ReadFile(filepath.Join(h.Dir, cookiesName))
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var keys []CookieKey
	if err := json.Unmarshal(b, &keys); err != nil {
		return nil, fmt.Errorf("%s: %w", cookiesName, err)
	}
	return keys, nil
}

// WriteCookieKeys は cookies.json を本人だけが読める権限で書く（WriteServer と同じく、別名に書いてから置き換える）
func (h *Home) WriteCookieKeys(keys []CookieKey) error {
	b, err := json.MarshalIndent(keys, "", "  ")
	if err != nil {
		return err
	}
	return h.writeFile(cookiesName, b)
}
