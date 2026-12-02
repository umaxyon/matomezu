package peer

// WSLプロキシ: NAT の WSL の常駐が、ほかのホストとつなぐあいだ Windows で立てる matomezu（matomezu wsl-proxy）。
// WSL に頼まれて Windows のファイアウォールの規則を読み書きし（UAC は Windows に出る）、ポートが Windows で空いているか確かめ、頼まれたら Windows の LAN の口で待つ。
// 来た接続は TLS を解かずに WSL の常駐の WSLプロキシ専用の受け口へ流す。流す前に頭の 1 行（合い言葉と元の相手の番地）を送る。
// 待つあいだは、Windows の LAN で WSL の代わりに mDNS で名乗り、見つけたホストを WSL へ返す。
// WSL とのやり取りは WSLプロキシの標準入力と標準出力の JSON の行で、最初の行どうしで版を確かめ合う。標準入力が閉じたら終わる

import (
	"bufio"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/netip"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

// WSLProxyVersion は、WSL と WSLプロキシの間のやり取りの版（行の形を変えたら上げる）
const WSLProxyVersion = 4

const (
	wslHeaderPrefix = "MZWP"           // 頭の行の印（版は最初の行で確かめ合う）
	wslHeaderMax    = 256              // 頭の行の長さの上限
	wslHeaderWait   = 5 * time.Second  // 頭の行を待つ上限
	wslDialWait     = 3 * time.Second  // WSL の受け口へつなぐ上限（受け口の番地ごと）
	wslReadyWait    = 30 * time.Second // WSLプロキシの最初の行を待つ上限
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
	Secret  string   `json:"secret"`           // 頭の行に載せる使い捨ての合い言葉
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

// wslToProxy は、最初の行のあとに WSL が送る行
type wslToProxy struct {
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

// RunWSLProxy は、WSLプロキシの受け持ち（matomezu wsl-proxy）。in が閉じるまで頼みを受ける。fw は Windows のほかでは nil
func RunWSLProxy(in io.Reader, out io.Writer, fw WSLProxyFirewall) error {
	lines := bufio.NewScanner(in)
	lines.Buffer(make([]byte, 64*1024), 64*1024)
	if !lines.Scan() {
		return errors.New("no start line")
	}
	var start WSLProxyStart
	if err := json.Unmarshal(lines.Bytes(), &start); err != nil {
		return fmt.Errorf("the start line could not be read: %w", err)
	}
	p := &wslProxy{out: out, start: start}
	if start.V != WSLProxyVersion {
		p.write(wslFromProxy{V: WSLProxyVersion, Failed: "version"})
		return fmt.Errorf("WSL speaks version %d, this speaks %d", start.V, WSLProxyVersion)
	}
	p.write(wslFromProxy{V: WSLProxyVersion})
	defer p.unlisten()
	defer p.unlistenScreen()
	for lines.Scan() {
		var l wslToProxy
		if json.Unmarshal(lines.Bytes(), &l) != nil {
			continue
		}
		if l.Listen != nil {
			p.listen(*l.Listen)
		}
		if l.Unlisten {
			p.unlisten()
		}
		if l.ListenScreen != nil {
			p.listenScreen(*l.ListenScreen)
		}
		if l.UnlistenScreen {
			p.unlistenScreen()
		}
		if l.Firewall != nil {
			go p.firewall(fw, *l.Firewall) // UAC の答えを待つあいだも、ほかの行を読む
		}
		if l.PortFree != nil {
			p.write(wslFromProxy{PortFree: &wslPortFreeDone{ID: l.PortFree.ID, Free: portFree(p.bind(), l.PortFree.Port)}})
		}
		if l.Update != nil && p.beacon != nil {
			p.beacon.Update(*l.Update)
		}
		if l.Query && p.beacon != nil {
			p.beacon.Query()
		}
	}
	return nil
}

// wslProxy は、WSLプロキシの側。ln と beacon は行を読む goroutine だけが触る
type wslProxy struct {
	mu     sync.Mutex // out に書く鍵
	out    io.Writer
	start  WSLProxyStart
	ln     net.Listener
	beacon *Beacon
	screen net.Listener // LAN の画面の入口の分
}

// bind は、LAN で待つ番地（空いているかの確かめも同じ番地で bind する）。Windows の 0.0.0.0:P は、WSL の localhost 転送が取る 127.0.0.1:P とぶつからない
func (p *wslProxy) bind() string {
	if p.start.Loopback {
		return "127.0.0.1"
	}
	return ""
}

// listen は、LAN で待ち始め、名乗り始めて答える（待っていれば、やめて待ち直す）
func (p *wslProxy) listen(l wslListenAsk) {
	p.unlisten()
	ln, err := net.Listen("tcp4", net.JoinHostPort(p.bind(), strconv.Itoa(l.Port)))
	if err != nil {
		failed := WSLProxyListen
		if PortTaken(err) {
			failed = WSLProxyPortInUse
		}
		fmt.Fprintln(os.Stderr, "wsl-proxy: could not listen:", err)
		p.write(wslFromProxy{Listened: &wslListened{ID: l.ID, Failed: string(failed)}})
		return
	}
	p.ln = ln
	if p.start.Discover && l.Advert != nil {
		if p.beacon, err = StartBeacon(*l.Advert, p.sighted); err != nil {
			fmt.Fprintln(os.Stderr, "wsl-proxy: mDNS could not start:", err) // mDNS が立たなくても流すことはできる
			p.beacon = nil
		}
	}
	p.write(wslFromProxy{Listened: &wslListened{ID: l.ID, Addrs: ReachableAddrs()}})
	go p.accept(ln, l.Secret, l.Targets)
}

// listenScreen は、LAN の画面の入口の分を待ち始めて答える（名乗らない。待っていれば、やめて待ち直す）
func (p *wslProxy) listenScreen(l wslListenAsk) {
	p.unlistenScreen()
	ln, err := net.Listen("tcp4", net.JoinHostPort(p.bind(), strconv.Itoa(l.Port)))
	if err != nil {
		failed := WSLProxyListen
		if PortTaken(err) {
			failed = WSLProxyPortInUse
		}
		fmt.Fprintln(os.Stderr, "wsl-proxy: could not listen for the screen:", err)
		p.write(wslFromProxy{ListenedScreen: &wslListened{ID: l.ID, Failed: string(failed)}})
		return
	}
	p.screen = ln
	p.write(wslFromProxy{ListenedScreen: &wslListened{ID: l.ID, Addrs: ReachableAddrs()}})
	go p.accept(ln, l.Secret, l.Targets)
}

// unlistenScreen は、LAN の画面の入口の分を待つのをやめる
func (p *wslProxy) unlistenScreen() {
	if p.screen != nil {
		_ = p.screen.Close()
		p.screen = nil
	}
}

// unlisten は、待つのと名乗るのをやめる
func (p *wslProxy) unlisten() {
	if p.ln != nil {
		_ = p.ln.Close()
		p.ln = nil
	}
	if p.beacon != nil {
		p.beacon.Close()
		p.beacon = nil
	}
}

// firewall は、規則を読み書きして答える
func (p *wslProxy) firewall(fw WSLProxyFirewall, a wslFirewallAsk) {
	done := &wslFirewallDone{ID: a.ID}
	var err error
	switch {
	case fw == nil:
		err = errors.New("there are no firewall rules to set on this OS")
	case a.Op == "read":
		done.Reading, err = fw.Read()
	case a.Op == "allow":
		err = fw.Allow(a.Ports...)
	case a.Op == "deny":
		err = fw.Deny(a.Ports...)
	case a.Op == "move" && len(a.Ports) == 1:
		err = fw.Move(a.Ports[0], a.To)
	default:
		err = fmt.Errorf("unknown firewall op %q", a.Op)
	}
	if err != nil {
		done.Err = err.Error()
	}
	p.write(wslFromProxy{Firewall: done})
}

func (p *wslProxy) write(l wslFromProxy) {
	b, err := json.Marshal(l)
	if err != nil {
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	_, _ = p.out.Write(append(b, '\n'))
}

func (p *wslProxy) sighted(s Sighting, gone bool) {
	seen := &wslSeen{Sighting: s, Gone: gone}
	if !gone {
		seen.Life = time.Until(s.until).Seconds()
	}
	p.write(wslFromProxy{Sighting: seen})
}

func (p *wslProxy) accept(ln net.Listener, secret string, targets []string) {
	for {
		c, err := ln.Accept()
		if err != nil {
			return
		}
		go func() {
			defer c.Close()
			u, err := dialFirst(targets)
			if err != nil {
				fmt.Fprintln(os.Stderr, "wsl-proxy: no address of WSL answered:", strings.Join(targets, ", "))
				return
			}
			defer u.Close()
			if _, err := io.WriteString(u, wslHeader(secret, c.RemoteAddr().String())); err != nil {
				return
			}
			pipe(c, u)
		}()
	}
}

// dialFirst は、targets のどれにも同時につなぎ、最初につながった物を返す（届かない番地を順に待たない）
func dialFirst(targets []string) (net.Conn, error) {
	type result struct {
		c   net.Conn
		err error
	}
	results := make(chan result, len(targets))
	for _, t := range targets {
		go func() {
			c, err := net.DialTimeout("tcp", t, wslDialWait)
			results <- result{c, err}
		}()
	}
	var last error = errors.New("no address")
	for i := range targets {
		r := <-results
		if r.err != nil {
			last = r.err
			continue
		}
		go func(left int) { // 遅れてつながった物は閉じる
			for range left {
				if r := <-results; r.err == nil {
					_ = r.c.Close()
				}
			}
		}(len(targets) - i - 1)
		return r.c, nil
	}
	return nil, last
}

// pipe は、a と b の間を両方の向きに流す。片方の向きが終わったら、その向きの書き手を半分だけ閉じる（リバース接続のような長い接続にも間合いを設けない）
func pipe(a, b net.Conn) {
	done := make(chan struct{}, 2)
	flow := func(dst, src net.Conn) {
		_, _ = io.Copy(dst, src)
		if cw, ok := dst.(interface{ CloseWrite() error }); ok {
			_ = cw.CloseWrite()
		} else {
			_ = dst.Close()
		}
		done <- struct{}{}
	}
	go flow(a, b)
	go flow(b, a)
	<-done
	<-done
}

func wslHeader(secret, from string) string {
	return wslHeaderPrefix + " " + secret + " " + from + "\n"
}

// newWSLProxySecret は、頭の行に載せる使い捨ての合い言葉
func newWSLProxySecret() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// readWSLHeader は、頭の行を読み、合い言葉が合えば元の相手の番地を返す。r は頭の行のあとの中身も読む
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

// wslListener は、WSLプロキシ専用の受け口。頭の行の合い言葉が合った接続だけを、元の相手の番地を RemoteAddr にして渡す
type wslListener struct {
	ln     net.Listener
	secret string
	conns  chan net.Conn
	done   chan struct{}
	close  sync.Once
}

func newWSLListener(ln net.Listener, secret string) *wslListener {
	l := &wslListener{ln: ln, secret: secret, conns: make(chan net.Conn), done: make(chan struct{})}
	go l.serve()
	return l
}

func (l *wslListener) serve() {
	for {
		c, err := l.ln.Accept()
		if err != nil {
			l.Close()
			return
		}
		go l.admit(c) // 頭の行の遅い相手が、ほかの接続を待たせない
	}
}

func (l *wslListener) admit(c net.Conn) {
	_ = c.SetReadDeadline(time.Now().Add(wslHeaderWait))
	r := bufio.NewReader(c)
	from, err := readWSLHeader(r, l.secret)
	if err != nil {
		_ = c.Close()
		return
	}
	_ = c.SetReadDeadline(time.Time{})
	hc := &headedConn{Conn: c, r: r, from: net.TCPAddrFromAddrPort(from)}
	select {
	case l.conns <- hc:
	case <-l.done:
		_ = c.Close()
	}
}

func (l *wslListener) Accept() (net.Conn, error) {
	select {
	case c := <-l.conns:
		return c, nil
	case <-l.done:
		return nil, net.ErrClosed
	}
}

func (l *wslListener) Close() error {
	l.close.Do(func() {
		close(l.done)
		_ = l.ln.Close()
	})
	return nil
}

func (l *wslListener) Addr() net.Addr { return l.ln.Addr() }

// headedConn は、頭の行を読んだあとの接続。RemoteAddr は頭の行の元の相手の番地
type headedConn struct {
	net.Conn
	r    *bufio.Reader
	from net.Addr
}

func (c *headedConn) Read(b []byte) (int, error) { return c.r.Read(b) }
func (c *headedConn) RemoteAddr() net.Addr       { return c.from }

// WSLProxyProcess は、立てた WSLプロキシ: 標準入力（閉じると終わる）と標準出力
type WSLProxyProcess struct {
	Stdin  io.WriteCloser
	Stdout io.Reader // 終わったら EOF を返す
}

// WSLProxyLaunch は、WSLプロキシを立てる（Windows の matomezu wsl-proxy。テストは偽の物）
type WSLProxyLaunch func() (WSLProxyProcess, error)

// ErrWSLProxyClosed は、WSLプロキシが終わって、頼みを運べなかった（頼んだ操作がされたかは分からない）
var ErrWSLProxyClosed = errors.New("the WSL proxy has ended")

// WSLProxyLink は、WSL の常駐の側から見た WSLプロキシ: 規則の読み書きの頼み、待つあいだの専用の受け口、WSLプロキシごしの mDNS（Beacon と同じ形）
type WSLProxyLink struct {
	stdin    io.WriteCloser
	loopback bool
	onChange func(s Sighting, gone bool)
	onState  func(st WSLProxyState, addrs []string)
	onScreen func()

	wmu sync.Mutex // stdin に書く鍵

	mu       sync.Mutex
	found    map[string]Sighting
	state    WSLProxyState
	addrs    []string                  // Windows の待ち受けアドレスの番地（running のときだけ）
	ln       *wslListener              // 待ち始める頼みを送ってからの専用の受け口（待っていなければ nil）
	listenID int                       // 最後に送った、待ち始める頼み・やめる頼みの番号（古い答えを捨てる）
	asks     map[int]chan wslFromProxy // 答えを待っている頼み（規則の読み書き・空いているかの確かめ）
	// LAN の画面の入口の分: 専用の受け口（待っていなければ nil）・最後に送った頼みの番号・様子（running・port-in-use・listen。答えの前は not-listening）・Windows の待ち受けアドレスの番地
	screenLn    *wslListener
	screenID    int
	screenState WSLProxyState
	screenAddrs []string
	askID       int
	closed      bool
	stop        context.CancelFunc
}

// WSLProxyOptions は、StartWSLProxy に渡す物
type WSLProxyOptions struct {
	Launch   WSLProxyLaunch
	Discover bool
	Loopback bool
	OnChange func(s Sighting, gone bool) // WSLプロキシが見つけたホストの知らせ（Beacon の onChange と同じ）
	// OnState は、WSLプロキシの答えで様子が変わったとき（addrs は Windows の待ち受けアドレスの番地。running のときだけ）。
	// Listen・Unlisten が自分で替えた様子は知らせない（呼んだ側が State を読む）。読みの goroutine から呼ぶので、OnState が待つ鍵を持ったまま、
	// WSLプロキシの答えを待つ物（Firewall）を呼ばない（答えを読む goroutine が OnState で止まっていて、詰まる）
	OnState func(st WSLProxyState, addrs []string)
	// OnScreen は、LAN の画面の入口の分の、待ち始める頼みの答えが来たとき（ScreenState で読む）。OnState と同じく読みの goroutine から呼ぶ
	OnScreen func()
}

// StartWSLProxy は、WSLプロキシを立てる。最初の行は待たない（様子は OnState で知らせる）
func StartWSLProxy(o WSLProxyOptions) (*WSLProxyLink, error) {
	proc, err := o.Launch()
	if err != nil {
		return nil, err
	}
	ctx, stop := context.WithCancel(context.Background())
	l := &WSLProxyLink{stdin: proc.Stdin, loopback: o.Loopback, onChange: o.OnChange, onState: o.OnState, onScreen: o.OnScreen,
		found: map[string]Sighting{}, asks: map[int]chan wslFromProxy{}, state: WSLProxyStarting, stop: stop}
	if err := l.send(WSLProxyStart{V: WSLProxyVersion, Discover: o.Discover, Loopback: o.Loopback}); err != nil {
		l.Close()
		return nil, err
	}
	go l.read(ctx, proc.Stdout)
	return l, nil
}

// State は、今の様子
func (l *WSLProxyLink) State() WSLProxyState {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.state
}

// Addrs は、Windows の待ち受けアドレスの番地（running のときだけ）
func (l *WSLProxyLink) Addrs() []string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.addrs
}

// ListenAsked は、待ち始める頼みを送ったあとか（やめる頼みを送るまで。待てなかったときも）
func (l *WSLProxyLink) ListenAsked() bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.ln != nil
}

// Listen は、専用の受け口を開き、port で LAN で待ち始めるよう頼む（答えは待たず、OnState で知らせる）。
// 返す受け口は、頭の行を読んだ接続を渡す（TLS は解いていない）。待っていれば、前の受け口を閉じて待ち直す
func (l *WSLProxyLink) Listen(port int, ad Advert) (net.Listener, error) {
	ln, ask, err := l.receiver(port)
	if err != nil {
		return nil, err
	}
	ask.Advert = &ad
	l.mu.Lock()
	if l.closed || !l.state.Ready() {
		l.mu.Unlock()
		_ = ln.Close()
		return nil, ErrWSLProxyClosed
	}
	old := l.ln
	l.ln = ln
	l.listenID++
	id := l.listenID
	l.state, l.addrs = WSLProxyNotListening, nil
	l.mu.Unlock()
	if old != nil {
		_ = old.Close()
	}
	ask.ID = id
	if err := l.send(wslToProxy{Listen: ask}); err != nil {
		return nil, ErrWSLProxyClosed
	}
	return ln, nil
}

// receiver は、WSLプロキシが流してくる先の専用の受け口と、port で待ち始める頼み（番号は呼ぶ側が付ける）
func (l *WSLProxyLink) receiver(port int) (*wslListener, *wslListenAsk, error) {
	bind := ""
	if l.loopback {
		bind = "127.0.0.1"
	}
	raw, err := net.Listen("tcp", net.JoinHostPort(bind, "0"))
	if err != nil {
		return nil, nil, err
	}
	own := strconv.Itoa(raw.Addr().(*net.TCPAddr).Port)
	var targets []string
	if !l.loopback {
		for _, a := range ReachableAddrs() {
			targets = append(targets, net.JoinHostPort(a, own))
		}
	}
	targets = append(targets, net.JoinHostPort("127.0.0.1", own)) // WSL の localhost 転送
	secret := newWSLProxySecret()
	return newWSLListener(raw, secret), &wslListenAsk{Port: port, Secret: secret, Targets: targets}, nil
}

// ListenScreen は、LAN の画面の入口の分の専用の受け口を開き、port で LAN で待ち始めるよう頼む（名乗らない。答えは待たず、OnScreen で知らせる）。
// 返す受け口は、頭の行を読んだ接続を渡す（TLS は解いていない）。待っていれば、前の受け口を閉じて待ち直す
func (l *WSLProxyLink) ListenScreen(port int) (net.Listener, error) {
	ln, ask, err := l.receiver(port)
	if err != nil {
		return nil, err
	}
	l.mu.Lock()
	if l.closed || !l.state.Ready() {
		l.mu.Unlock()
		_ = ln.Close()
		return nil, ErrWSLProxyClosed
	}
	old := l.screenLn
	l.screenLn = ln
	l.screenID++
	ask.ID = l.screenID
	l.screenState, l.screenAddrs = WSLProxyNotListening, nil
	l.mu.Unlock()
	if old != nil {
		_ = old.Close()
	}
	if err := l.send(wslToProxy{ListenScreen: ask}); err != nil {
		return nil, ErrWSLProxyClosed
	}
	return ln, nil
}

// UnlistenScreen は、LAN の画面の入口の分を待つのをやめるよう頼み、専用の受け口を閉じる
func (l *WSLProxyLink) UnlistenScreen() {
	l.mu.Lock()
	if l.closed {
		l.mu.Unlock()
		return
	}
	ln := l.screenLn
	l.screenLn = nil
	l.screenID++
	l.screenState, l.screenAddrs = "", nil
	l.mu.Unlock()
	if ln != nil {
		_ = ln.Close()
	}
	_ = l.send(wslToProxy{UnlistenScreen: true})
}

// ScreenListenAsked は、LAN の画面の入口の分を待ち始める頼みを送ったあとか（やめる頼みを送るまで。待てなかったときも）
func (l *WSLProxyLink) ScreenListenAsked() bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.screenLn != nil
}

// ScreenState は、LAN の画面の入口の分の様子（running・port-in-use・listen。答えを待つ間は not-listening、頼んでいなければ空）と、Windows の待ち受けアドレスの番地（running のときだけ）
func (l *WSLProxyLink) ScreenState() (WSLProxyState, []string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.screenState, l.screenAddrs
}

// listenedScreen は、LAN の画面の入口の分の、待ち始める頼みの答え。そのあとで待ち直す・やめる頼みを送っていれば捨てる
func (l *WSLProxyLink) listenedScreen(m wslListened) {
	st := WSLProxyRunning
	if m.Failed != "" {
		st = WSLProxyListen
		if WSLProxyState(m.Failed) == WSLProxyPortInUse {
			st = WSLProxyPortInUse
		}
	}
	l.mu.Lock()
	if l.closed || m.ID != l.screenID || l.screenLn == nil {
		l.mu.Unlock()
		return
	}
	l.screenState, l.screenAddrs = st, nil
	if st == WSLProxyRunning {
		l.screenAddrs = m.Addrs
	}
	l.mu.Unlock()
	if l.onScreen != nil {
		l.onScreen()
	}
}

// Unlisten は、LAN で待つのと名乗るのをやめるよう頼み、専用の受け口を閉じる（WSLプロキシは終わらせない）
func (l *WSLProxyLink) Unlisten() {
	l.mu.Lock()
	if l.closed {
		l.mu.Unlock()
		return
	}
	ln := l.ln
	l.ln = nil
	l.listenID++
	if l.state.Ready() {
		l.state, l.addrs = WSLProxyNotListening, nil
	}
	clear(l.found)
	l.mu.Unlock()
	if ln != nil {
		_ = ln.Close()
	}
	_ = l.send(wslToProxy{Unlisten: true})
}

// Firewall は、Windows のファイアウォールの規則を読み書きするよう頼み、答えを待つ（op は read・allow・deny・move。allow・deny は ports のどれも、move は ports の 1 つから to へ。allow・deny・move は UAC の答えまで）。
// 読んだ中身は WSLプロキシの側の形のまま返す。WSLプロキシが終わったら ErrWSLProxyClosed
func (l *WSLProxyLink) Firewall(op string, ports []int, to int) (json.RawMessage, error) {
	m, err := l.ask(func(id int) wslToProxy {
		return wslToProxy{Firewall: &wslFirewallAsk{ID: id, Op: op, Ports: ports, To: to}}
	})
	if err != nil {
		return nil, err
	}
	if m.Firewall == nil {
		return nil, errors.New("the WSL proxy did not answer the firewall ask")
	}
	if m.Firewall.Err != "" {
		return nil, errors.New(m.Firewall.Err)
	}
	return m.Firewall.Reading, nil
}

// PortFree は、port が Windows で空いているか（WSLプロキシが LAN で待つ番地に bind できるか。listen しないので、ファイアウォールのダイアログを出さない）。
// WSLプロキシが終わったら ErrWSLProxyClosed
func (l *WSLProxyLink) PortFree(port int) (bool, error) {
	m, err := l.ask(func(id int) wslToProxy { return wslToProxy{PortFree: &wslPortFreeAsk{ID: id, Port: port}} })
	if err != nil {
		return false, err
	}
	if m.PortFree == nil {
		return false, errors.New("the WSL proxy did not answer the port ask")
	}
	return m.PortFree.Free, nil
}

// ask は、番号を付けた頼みを送り、同じ番号の答えの行を待つ。WSLプロキシが終わったら ErrWSLProxyClosed
func (l *WSLProxyLink) ask(line func(id int) wslToProxy) (wslFromProxy, error) {
	l.mu.Lock()
	if l.closed {
		l.mu.Unlock()
		return wslFromProxy{}, ErrWSLProxyClosed
	}
	l.askID++
	id := l.askID
	answer := make(chan wslFromProxy, 1)
	l.asks[id] = answer
	l.mu.Unlock()
	if err := l.send(line(id)); err != nil {
		l.mu.Lock()
		delete(l.asks, id)
		l.mu.Unlock()
		return wslFromProxy{}, ErrWSLProxyClosed
	}
	m, ok := <-answer
	if !ok {
		return wslFromProxy{}, ErrWSLProxyClosed
	}
	return m, nil
}

func (l *WSLProxyLink) send(v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	l.wmu.Lock()
	defer l.wmu.Unlock()
	_, err = l.stdin.Write(append(b, '\n'))
	return err
}

func (l *WSLProxyLink) read(ctx context.Context, out io.Reader) {
	first := make(chan struct{})
	go func() { // 最初の行が来ないまま待ち続けない
		select {
		case <-first:
		case <-ctx.Done():
		case <-time.After(wslReadyWait):
			l.setState(WSLProxyUnavailable, nil, nil)
			l.Close()
		}
	}()
	lines := bufio.NewScanner(out)
	lines.Buffer(make([]byte, 64*1024), 64*1024)
	gotFirst := false
	for lines.Scan() {
		var m wslFromProxy
		if json.Unmarshal(lines.Bytes(), &m) != nil {
			continue // cmd.exe などが混ぜた行
		}
		if !gotFirst {
			if m.V == 0 {
				continue
			}
			gotFirst = true
			close(first)
			switch {
			case m.V < WSLProxyVersion:
				l.setState(WSLProxyUpdateWindows, nil, nil)
			case m.V > WSLProxyVersion:
				l.setState(WSLProxyUpdateThis, nil, nil)
			case m.Failed == "":
				l.setState(WSLProxyNotListening, nil, nil)
				continue
			default:
				l.setState(WSLProxyListen, nil, nil)
			}
			l.Close()
			continue
		}
		switch {
		case m.Listened != nil:
			l.listened(*m.Listened)
		case m.ListenedScreen != nil:
			l.listenedScreen(*m.ListenedScreen)
		case m.Firewall != nil:
			l.answered(m.Firewall.ID, m)
		case m.PortFree != nil:
			l.answered(m.PortFree.ID, m)
		case m.Sighting != nil:
			l.sighted(m.Sighting)
		}
	}
	l.mu.Lock()
	clear(l.found) // 様子を知らせる前に消す（知らせを受けた側が読み直す）
	l.mu.Unlock()
	if !gotFirst {
		close(first)
		l.setState(WSLProxyUnavailable, nil, nil)
	} else {
		l.setState(WSLProxyStopped, nil, nil)
	}
	l.Close()
}

// listened は、待ち始める頼みの答え。そのあとで待ち直す・やめる頼みを送っていれば捨てる
func (l *WSLProxyLink) listened(m wslListened) {
	st := WSLProxyRunning
	if m.Failed != "" {
		st = WSLProxyListen
		if WSLProxyState(m.Failed) == WSLProxyPortInUse {
			st = WSLProxyPortInUse
		}
	}
	l.setState(st, m.Addrs, func() bool { return m.ID == l.listenID && l.ln != nil })
}

// answered は、頼みの答えの行を、番号 id で待っている頼みへ渡す
func (l *WSLProxyLink) answered(id int, m wslFromProxy) {
	l.mu.Lock()
	answer := l.asks[id]
	delete(l.asks, id)
	l.mu.Unlock()
	if answer != nil {
		answer <- m
	}
}

// setState は、様子を替えて知らせる。閉じたあと・同じ様子・終わりの様子のあと・when が偽（l.mu を持って呼ぶ）のときは知らせない
func (l *WSLProxyLink) setState(st WSLProxyState, addrs []string, when func() bool) {
	l.mu.Lock()
	if l.closed || l.state == st || !l.state.alive() || (when != nil && !when()) {
		l.mu.Unlock()
		return
	}
	l.state, l.addrs = st, addrs
	l.mu.Unlock()
	if l.onState != nil {
		l.onState(st, addrs)
	}
}

func (l *WSLProxyLink) sighted(seen *wslSeen) {
	s := seen.Sighting
	gone := seen.Gone
	if !gone {
		s.until = time.Now().Add(time.Duration(seen.Life * float64(time.Second)))
	}
	l.mu.Lock()
	if l.closed || l.ln == nil {
		l.mu.Unlock()
		return
	}
	if gone {
		delete(l.found, s.HostID)
	} else {
		l.found[s.HostID] = s
	}
	l.mu.Unlock()
	if l.onChange != nil {
		l.onChange(s, gone)
	}
}

// Update は、名乗る中身を替える
func (l *WSLProxyLink) Update(ad Advert) { _ = l.send(wslToProxy{Update: &ad}) }

// Query は、mDNS で今すぐ問う
func (l *WSLProxyLink) Query() { _ = l.send(wslToProxy{Query: true}) }

// Found は、WSLプロキシが見つけた、寿命の切れていないホスト（ホスト id の順）
func (l *WSLProxyLink) Found() []Sighting {
	l.mu.Lock()
	defer l.mu.Unlock()
	return liveSightings(l.found)
}

// Close は、WSLプロキシを終わらせ（標準入力を閉じる）、専用の受け口を閉じ、待っている頼みに ErrWSLProxyClosed を返す。待たない
func (l *WSLProxyLink) Close() {
	l.mu.Lock()
	if l.closed {
		l.mu.Unlock()
		return
	}
	l.closed = true
	ln, screen := l.ln, l.screenLn
	l.ln, l.screenLn = nil, nil
	for id, answer := range l.asks {
		close(answer)
		delete(l.asks, id)
	}
	l.mu.Unlock()
	l.stop()
	_ = l.stdin.Close()
	if ln != nil {
		_ = ln.Close()
	}
	if screen != nil {
		_ = screen.Close()
	}
}
