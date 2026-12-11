package peer

// WSLプロキシの WSL の常駐の側: WSLプロキシを立てて頼みの行を送り、答えと様子を読み、WSLプロキシ専用の受け口で頭の行を確かめて接続を受ける。行の形と様子は wslproxy.go

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"strconv"
	"sync"
	"time"
)

// wslListener は、WSLプロキシ専用の受け口。頭の行の秘密の文字列が合った接続だけを、元の相手の番地を RemoteAddr にして渡す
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

func (c *headedConn) RemoteAddr() net.Addr { return c.from }

// WSLProxyProcess は、立てた WSLプロキシ: 標準入力（閉じると終わる）と標準出力と、すぐ終わらせる物
type WSLProxyProcess struct {
	Stdin  io.WriteCloser
	Stdout io.Reader // 終わったら EOF を返す
	// Kill は、標準入力を閉じても終わらないときに終わらせる（そのあと Stdout は EOF を返す）。WSL の側の中継が、Windows の側が消えても終わらないことがある
	Kill func()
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
	kill        func()
	ended       chan struct{} // 標準出力を読み終えたら閉じる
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
		found: map[string]Sighting{}, asks: map[int]chan wslFromProxy{}, state: WSLProxyStarting, stop: stop, kill: proc.Kill, ended: make(chan struct{})}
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
	wait := time.Duration(0) // allow・deny・move は利用者の UAC の答えを待つ
	if op == "read" {
		wait = WSLProxyAnswerWait
	}
	m, err := l.ask(wait, func(id int) wslToProxy {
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
	m, err := l.ask(WSLProxyAnswerWait, func(id int) wslToProxy { return wslToProxy{PortFree: &wslPortFreeAsk{ID: id, Port: port}} })
	if err != nil {
		return false, err
	}
	if m.PortFree == nil {
		return false, errors.New("the WSL proxy did not answer the port ask")
	}
	return m.PortFree.Free, nil
}

// ask は、番号を付けた頼みを送り、同じ番号の答えの行を待つ（wait が 0 でなければその間まで。過ぎたら WSLプロキシが答えないとみなして終わらせる）。
// WSLプロキシが終わったら ErrWSLProxyClosed
func (l *WSLProxyLink) ask(wait time.Duration, line func(id int) wslToProxy) (wslFromProxy, error) {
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
	var late <-chan time.Time
	if wait > 0 {
		t := time.NewTimer(wait)
		defer t.Stop()
		late = t.C
	}
	select {
	case m, ok := <-answer:
		if !ok {
			return wslFromProxy{}, ErrWSLProxyClosed
		}
		return m, nil
	case <-late:
		fmt.Fprintf(os.Stderr, "hosts: the WSL proxy did not answer within %s; ending it\n", wait)
		l.end()
		return wslFromProxy{}, ErrWSLProxyClosed
	}
}

// beat は、wslBeatEvery ごとに WSLプロキシが生きているか確かめる（答えが来なければ ask が終わらせる）。終わったら戻る
func (l *WSLProxyLink) beat(ctx context.Context) {
	t := time.NewTicker(wslBeatEvery)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
		if _, err := l.ask(WSLProxyAnswerWait, func(id int) wslToProxy { return wslToProxy{Beat: &wslBeat{ID: id}} }); err != nil {
			return
		}
	}
}

// end は、答えない WSLプロキシを終わらせる: 止まった様子を知らせてから（閉じたあとは様子を知らせない）閉じ、すぐ終わらせる
func (l *WSLProxyLink) end() {
	l.setState(WSLProxyStopped, nil, nil)
	l.Close()
	l.kill()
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
	defer close(l.ended)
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
				go l.beat(ctx)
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
		case m.Beat != nil:
			l.answered(m.Beat.ID, m)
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

// Close は、WSLプロキシを終わらせ（標準入力を閉じ、wslEndWait のあいだに終わらなければ Kill する）、専用の受け口を閉じ、待っている頼みに ErrWSLProxyClosed を返す。待たない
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
	go func() {
		t := time.NewTimer(wslEndWait)
		defer t.Stop()
		select {
		case <-l.ended:
		case <-t.C:
			l.kill()
		}
	}()
	if ln != nil {
		_ = ln.Close()
	}
	if screen != nil {
		_ = screen.Close()
	}
}
