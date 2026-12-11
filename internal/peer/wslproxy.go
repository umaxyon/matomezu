package peer

// WSLプロキシ: NAT の WSL の常駐が、ほかのホストとつなぐあいだ Windows で立てる matomezu（matomezu wsl-proxy）。
// WSL に頼まれて Windows のファイアウォールの規則を読み書きし（UAC は Windows に出る）、ポートが Windows で空いているか確かめ、頼まれたら Windows の LAN の口で待つ。
// 来た接続は TLS を解かずに WSL の常駐の WSLプロキシ専用の受け口へ流す。流す前に頭の 1 行（秘密の文字列と元の相手の番地）を送る。
// 待つあいだは、Windows の LAN で WSL の代わりに mDNS で名乗り、見つけたホストを WSL へ返す。
// WSL とのやり取りは WSLプロキシの標準入力と標準出力の JSON の行で、最初の行どうしで版を確かめ合う。標準入力が閉じたら終わる

import (
	"bufio"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/netip"
	"strings"
	"time"
)

// WSLProxyVersion は、WSL と WSLプロキシの間のやり取りの版（行の形を変えたら上げる）
const WSLProxyVersion = 5

const (
	wslHeaderPrefix = "MZWP"           // 頭の行の印（版は最初の行で確かめ合う）
	wslHeaderMax    = 256              // 頭の行の長さの上限
	wslHeaderWait   = 5 * time.Second  // 頭の行を待つ上限
	wslDialWait     = 3 * time.Second  // WSL の受け口へつなぐ上限（受け口の番地ごと）
	wslReadyWait    = 30 * time.Second // WSLプロキシの最初の行を待つ上限
)

var (
	// WSLProxyAnswerWait は、UAC を待たない頼み（規則を読む・ポートが空いているか）の答えを待つ上限（Windows で規則を読むのは数秒。ほかのパッケージのテストも縮める）。
	// 過ぎたら WSLプロキシが答えないとみなして終わらせる（立て直しに乗る）
	WSLProxyAnswerWait = 30 * time.Second
	// wslBeatEvery は、版を確かめ合ったあと、WSLプロキシが生きているか確かめる間（答えを WSLProxyAnswerWait まで待つ。WSL の側の中継が、Windows の側が消えても終わらないことがあるため）
	wslBeatEvery = 15 * time.Second
	// wslEndWait は、標準入力を閉じてから WSLプロキシが終わるのを待つ上限（過ぎたら Kill する）
	wslEndWait = 5 * time.Second
)

// WSLProxyStart は、WSL が WSLプロキシの標準入力の最初の行で渡す物
type WSLProxyStart struct {
	V        int  `json:"v"`
	Discover bool `json:"discover"`           // 待つあいだ mDNS で名乗り、見つける（テストは同じ網に出さないよう切る）
	Loopback bool `json:"loopback,omitempty"` // 127.0.0.1 だけで待つ（テストは同じ網に出さないよう付ける）
}

// wslListenAsk は、LAN で待ち始める頼み（待っていれば、前の物をやめて待ち直す）。ホストどうしの入口の分（listen）と、LAN の画面の入口の分（listenScreen。名乗らない）がある
type wslListenAsk struct {
	ID      int      `json:"id"`               // 答えと突き合わせる番号
	Port    int      `json:"port"`             // Windows の LAN で待つポート（WSL の入口と同じ）
	Secret  string   `json:"secret"`           // 頭の行に載せる使い捨ての秘密の文字列
	Targets []string `json:"targets"`          // WSL の受け口の番地（同時に試し、つながった物へ流す）
	Advert  *Advert  `json:"advert,omitempty"` // WSL の代わりに mDNS で名乗る中身（ホストどうしの入口の分だけ）
}

// wslFirewallAsk は、ファイアウォールの規則を読み書きする頼み（op は read・allow・deny・move。allow・deny はどのポートも 1 回の UAC で、move は Ports の 1 つから To へ）
type wslFirewallAsk struct {
	ID    int    `json:"id"`
	Op    string `json:"op"`
	Ports []int  `json:"ports,omitempty"`
	To    int    `json:"to,omitempty"`
}

// wslPortFreeAsk は、ポートが Windows で空いているか確かめる頼み
type wslPortFreeAsk struct {
	ID   int `json:"id"`
	Port int `json:"port"`
}

// wslBeat は、生きているかの確かめと、その答え（番号で突き合わせる）
type wslBeat struct {
	ID int `json:"id"`
}

// wslToProxy は、最初の行のあとに WSL が送る行
type wslToProxy struct {
	Beat           *wslBeat        `json:"beat,omitempty"`
	Listen         *wslListenAsk   `json:"listen,omitempty"`
	Unlisten       bool            `json:"unlisten,omitempty"` // 待つのと mDNS をやめる（規則の読み書きと、LAN の画面の入口の分は続ける）
	ListenScreen   *wslListenAsk   `json:"listenScreen,omitempty"`
	UnlistenScreen bool            `json:"unlistenScreen,omitempty"` // LAN の画面の入口の分だけ、待つのをやめる
	Firewall       *wslFirewallAsk `json:"firewall,omitempty"`
	PortFree       *wslPortFreeAsk `json:"portFree,omitempty"`
	Update         *Advert         `json:"update,omitempty"` // 名乗る中身を替える
	Query          bool            `json:"query,omitempty"`  // mDNS で今すぐ問う
}

// wslListened は、待ち始める頼みの答え（Failed が無ければ待っている）
type wslListened struct {
	ID     int      `json:"id"`
	Addrs  []string `json:"addrs,omitempty"`  // Windows の待ち受けアドレスの番地
	Failed string   `json:"failed,omitempty"` // port-in-use・listen
}

// wslFirewallDone は、規則を読み書きした答え（Err が無ければできた）
type wslFirewallDone struct {
	ID      int             `json:"id"`
	Reading json.RawMessage `json:"reading,omitempty"`
	Err     string          `json:"err,omitempty"`
}

// wslPortFreeDone は、ポートが Windows で空いているか確かめた答え
type wslPortFreeDone struct {
	ID   int  `json:"id"`
	Free bool `json:"free"`
}

// wslFromProxy は、WSLプロキシが送る行。最初の行は V だけか、版が合わなければ V と Failed。そのあとは頼みの答えと、見つけたホストの行
type wslFromProxy struct {
	V        int          `json:"v,omitempty"`
	Failed   string       `json:"failed,omitempty"` // version
	Listened *wslListened `json:"listened,omitempty"`
	// ListenedScreen は、LAN の画面の入口の分の、待ち始める頼みの答え
	ListenedScreen *wslListened     `json:"listenedScreen,omitempty"`
	Firewall       *wslFirewallDone `json:"firewall,omitempty"`
	PortFree       *wslPortFreeDone `json:"portFree,omitempty"`
	Sighting       *wslSeen         `json:"sighting,omitempty"`
	Beat           *wslBeat         `json:"beat,omitempty"`
}

type wslSeen struct {
	Sighting
	Life float64 `json:"life"` // 残りの寿命（秒）
	Gone bool    `json:"gone,omitempty"`
}

// WSLProxyState は、WSLプロキシの様子（WSL の常駐が窓に見せる）
type WSLProxyState string

const (
	WSLProxyStarting      WSLProxyState = "starting"       // 最初の行を待っている
	WSLProxyNotListening  WSLProxyState = "not-listening"  // 版を確かめ合った。LAN では待っていない（規則は読み書きできる）
	WSLProxyRunning       WSLProxyState = "running"        // Windows の LAN で待っている
	WSLProxyUnavailable   WSLProxyState = "unavailable"    // 立たない（Windows に matomezu が無い・古くて wsl-proxy が無い）
	WSLProxyUpdateWindows WSLProxyState = "update-windows" // やり取りの版が合わない（Windows の matomezu が古い）
	WSLProxyUpdateThis    WSLProxyState = "update-this"    // やり取りの版が合わない（この WSL の matomezu が古い）
	WSLProxyPortInUse     WSLProxyState = "port-in-use"    // Windows でそのポートがほかに使われている
	WSLProxyListen        WSLProxyState = "listen"         // Windows で待てない（そのほか）
	WSLProxyStopped       WSLProxyState = "stopped"        // 版を確かめ合ったあとで終わった
)

// Ready は、版を確かめ合って動いている様子か（規則を読み書きでき、待ち始める頼みを受ける）
func (st WSLProxyState) Ready() bool {
	switch st {
	case WSLProxyNotListening, WSLProxyRunning, WSLProxyPortInUse, WSLProxyListen:
		return true
	}
	return false
}

// alive は、まだ終わっていない様子か
func (st WSLProxyState) alive() bool { return st == WSLProxyStarting || st.Ready() }

// WSLProxyFirewall は、WSLプロキシが WSL に代わって読み書きする、Windows のファイアウォールの規則（読んだ中身の形は WSL の側が知る）。
// Allow・Deny・Move は UAC を出し、利用者が答えるまで返らない
type WSLProxyFirewall interface {
	Read() (json.RawMessage, error)
	Allow(ports ...int) error
	Deny(ports ...int) error
	Move(from, to int) error
}

func wslHeader(secret, from string) string {
	return wslHeaderPrefix + " " + secret + " " + from + "\n"
}

// newWSLProxySecret は、頭の行に載せる使い捨ての秘密の文字列
func newWSLProxySecret() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// readWSLHeader は、頭の行を読み、秘密の文字列が合えば元の相手の番地を返す。r は頭の行のあとの中身も読む
func readWSLHeader(r *bufio.Reader, secret string) (netip.AddrPort, error) {
	var line []byte
	for {
		b, err := r.ReadByte()
		if err != nil {
			return netip.AddrPort{}, err
		}
		if b == '\n' {
			break
		}
		if len(line) >= wslHeaderMax {
			return netip.AddrPort{}, errors.New("the header line is too long")
		}
		line = append(line, b)
	}
	f := strings.Fields(string(line))
	if len(f) != 3 || f[0] != wslHeaderPrefix {
		return netip.AddrPort{}, errors.New("no header line")
	}
	if subtle.ConstantTimeCompare([]byte(f[1]), []byte(secret)) != 1 {
		return netip.AddrPort{}, errors.New("the secret does not match")
	}
	from, err := netip.ParseAddrPort(f[2])
	if err != nil {
		return netip.AddrPort{}, fmt.Errorf("the address in the header line: %w", err)
	}
	return netip.AddrPortFrom(from.Addr().Unmap(), from.Port()), nil
}
