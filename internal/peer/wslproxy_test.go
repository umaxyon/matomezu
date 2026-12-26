package peer

import (
	"bufio"
	"encoding/json"
	"errors"
	"io"
	"net"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestReadWSLHeader(t *testing.T) {
	cases := []struct {
		name, in, want string
		ok             bool
	}{
		{"ok", "MZWP s3cret 192.168.1.5:50000\nrest", "192.168.1.5:50000", true},
		{"mapped", "MZWP s3cret [::ffff:192.168.1.5]:50000\n", "192.168.1.5:50000", true},
		{"wrong secret", "MZWP other 192.168.1.5:50000\n", "", false},
		{"no header", "\x16\x03\x01 tls hello\n", "", false},
		{"bad address", "MZWP s3cret somewhere\n", "", false},
		{"too long", "MZWP s3cret " + strings.Repeat("1", 300) + "\n", "", false},
		{"no newline", "MZWP s3cret 192.168.1.5:50000", "", false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			r := bufio.NewReader(strings.NewReader(c.in))
			from, err := readWSLHeader(r, "s3cret")
			if (err == nil) != c.ok {
				t.Fatalf("err = %v, want ok %v", err, c.ok)
			}
			if c.ok && from.String() != c.want {
				t.Fatalf("from = %s, want %s", from, c.want)
			}
		})
	}
}

// inProcessProxy は、RunWSLProxy をこのプロセスの中で走らせる WSLProxyLaunch。done は RunWSLProxy が戻ったら閉じる
func inProcessProxy(done chan struct{}, fw WSLProxyFirewall) WSLProxyLaunch {
	return func() (WSLProxyProcess, error) {
		inR, inW := io.Pipe()
		outR, outW := io.Pipe()
		go func() {
			_ = RunWSLProxy(inR, outW, fw)
			_ = outW.Close()
			_ = inR.Close()
			close(done)
		}()
		return WSLProxyProcess{Stdin: inW, Stdout: outR, Kill: func() { _ = outW.Close() }}, nil
	}
}

func freePort(t *testing.T) int {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	return ln.Addr().(*net.TCPAddr).Port
}

func waitState(t *testing.T, states chan WSLProxyState, want WSLProxyState) {
	t.Helper()
	select {
	case st := <-states:
		if st != want {
			t.Fatalf("state = %s, want %s", st, want)
		}
	case <-time.After(5 * time.Second):
		t.Fatalf("no state, want %s", want)
	}
}

// startInProcess は、このプロセスの中の WSLプロキシを立て、版を確かめ合うまで待つ
func startInProcess(t *testing.T, fw WSLProxyFirewall) (*WSLProxyLink, chan WSLProxyState, chan struct{}) {
	t.Helper()
	link, states, _, done := startInProcessWith(t, fw, false)
	return link, states, done
}

// startInProcessScreens は、画面の入口の分の答えも受け取る
func startInProcessScreens(t *testing.T) (*WSLProxyLink, chan WSLProxyState, chan WSLProxyState, chan struct{}) {
	t.Helper()
	return startInProcessWith(t, nil, true)
}

func startInProcessWith(t *testing.T, fw WSLProxyFirewall, screen bool) (*WSLProxyLink, chan WSLProxyState, chan WSLProxyState, chan struct{}) {
	t.Helper()
	states := make(chan WSLProxyState, 8)
	screenStates := make(chan WSLProxyState, 8)
	done := make(chan struct{})
	opts := WSLProxyOptions{Launch: inProcessProxy(done, fw), Loopback: true,
		OnState: func(st WSLProxyState, _ []string) { states <- st }}
	var link *WSLProxyLink
	if screen {
		opts.OnScreen = func() {
			st, _ := link.ScreenState()
			screenStates <- st
		}
	}
	var err error
	link, err = StartWSLProxy(opts)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(link.Close)
	waitState(t, states, WSLProxyNotListening)
	return link, states, screenStates, done
}

func listenWSL(link *WSLProxyLink, port int, screen bool) (net.Listener, error) {
	if screen {
		return link.ListenScreen(port)
	}
	return link.Listen(port, Advert{HostID: "wsl"})
}

func unlistenWSL(link *WSLProxyLink, screen bool) {
	if screen {
		link.UnlistenScreen()
		return
	}
	link.Unlisten()
}

func waitListen(t *testing.T, states, screenStates chan WSLProxyState, screen bool, want WSLProxyState) {
	t.Helper()
	if screen {
		waitState(t, screenStates, want)
		return
	}
	waitState(t, states, want)
}

// echoThrough は、port へつないで流した物が受け口 ln の側で折り返り、相手の番地が RemoteAddr に見えるか確かめる
func echoThrough(t *testing.T, ln net.Listener, port int) {
	t.Helper()
	seen := make(chan string, 1)
	go func() {
		c, err := ln.Accept()
		if err != nil {
			return
		}
		defer c.Close()
		seen <- c.RemoteAddr().String()
		_, _ = io.Copy(c, c)
	}()
	c, err := net.Dial("tcp", "127.0.0.1:"+strconv.Itoa(port))
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	if _, err := io.WriteString(c, "ping"); err != nil {
		t.Fatal(err)
	}
	_ = c.(*net.TCPConn).CloseWrite()
	got, err := io.ReadAll(c)
	if err != nil || string(got) != "ping" {
		t.Fatalf("echo = %q, %v", got, err)
	}
	if from := <-seen; from != c.LocalAddr().String() {
		t.Fatalf("RemoteAddr = %s, want %s", from, c.LocalAddr())
	}
}

// 版を確かめ合っただけでは LAN で待たない。待ち始めると、WSLプロキシの口へつないだ相手の番地が WSL の受け口で RemoteAddr として見え、
// 中身はそのまま両方の向きに流れる。やめると口は閉じ、また待ち始められる。閉じたら WSLプロキシも終わる
func TestWSLProxyForwards(t *testing.T) {
	for _, screen := range []bool{false, true} {
		t.Run(map[bool]string{false: "hosts", true: "screen"}[screen], func(t *testing.T) {
			port := freePort(t)
			link, states, screenStates, done := startInProcessScreens(t)
			if c, err := net.Dial("tcp", "127.0.0.1:"+strconv.Itoa(port)); err == nil {
				c.Close()
				t.Fatal("the WSL proxy listened before it was asked")
			}
			ln, err := listenWSL(link, port, screen)
			if err != nil {
				t.Fatal(err)
			}
			waitListen(t, states, screenStates, screen, WSLProxyRunning)
			echoThrough(t, ln, port)

			unlistenWSL(link, screen)
			if screen {
				if st, _ := link.ScreenState(); st != "" || link.ScreenListenAsked() {
					t.Fatalf("after UnlistenScreen: %s, listening %v", st, link.ScreenListenAsked())
				}
			} else if link.State() != WSLProxyNotListening || link.ListenAsked() {
				t.Fatalf("after Unlisten: %s, listening %v", link.State(), link.ListenAsked())
			}
			if _, err := ln.Accept(); err == nil {
				t.Fatal("the listener for the old listen still accepts")
			}
			waitClosed(t, port)
			ln, err = listenWSL(link, port, screen)
			if err != nil {
				t.Fatal(err)
			}
			waitListen(t, states, screenStates, screen, WSLProxyRunning)
			echoThrough(t, ln, port)

			link.Close()
			select {
			case <-done:
			case <-time.After(5 * time.Second):
				t.Fatal("the WSL proxy did not stop when its stdin closed")
			}
		})
	}
}

// waitClosed は、port で誰も待たなくなるまで待つ
func waitClosed(t *testing.T, port int) {
	t.Helper()
	for range 100 {
		c, err := net.Dial("tcp", "127.0.0.1:"+strconv.Itoa(port))
		if err != nil {
			return
		}
		c.Close()
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatal("the WSL proxy still listens")
}

// 頭の行の無い接続と秘密の文字列の違う接続は、受け口が渡さない
func TestWSLListenerRefuses(t *testing.T) {
	raw, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	l := newWSLListener(raw, "right")
	defer l.Close()
	accepted := make(chan net.Conn, 3)
	go func() {
		for {
			c, err := l.Accept()
			if err != nil {
				return
			}
			accepted <- c
		}
	}()
	for _, head := range []string{"GET / HTTP/1.1\n", wslHeader("wrong", "10.0.0.1:1")} {
		c, err := net.Dial("tcp", raw.Addr().String())
		if err != nil {
			t.Fatal(err)
		}
		_, _ = io.WriteString(c, head)
		if _, err := c.Read(make([]byte, 1)); err == nil {
			t.Fatalf("%q: the connection was kept", head)
		}
		c.Close()
	}
	c, err := net.Dial("tcp", raw.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	_, _ = io.WriteString(c, wslHeader("right", "10.0.0.1:1"))
	select {
	case a := <-accepted:
		if a.RemoteAddr().String() != "10.0.0.1:1" {
			t.Fatalf("RemoteAddr = %s", a.RemoteAddr())
		}
		a.Close()
	case <-time.After(5 * time.Second):
		t.Fatal("the connection with the right secret was not handed over")
	}
	if len(accepted) != 0 {
		t.Fatal("a refused connection was handed over")
	}
}

// scriptedProxy は、out の行を返す偽の WSLプロキシ（out を閉じると終わる）。WSL が送った行は sent に入る
func scriptedProxy(out chan string, sent chan string) WSLProxyLaunch {
	return func() (WSLProxyProcess, error) {
		inR, inW := io.Pipe()
		outR, outW := io.Pipe()
		go func() {
			sc := bufio.NewScanner(inR)
			for sc.Scan() {
				if sent != nil {
					sent <- sc.Text()
				}
			}
			_ = outW.Close()
		}()
		go func() {
			for l := range out {
				_, _ = io.WriteString(outW, l+"\n")
			}
			_ = outW.Close()
		}()
		return WSLProxyProcess{Stdin: inW, Stdout: outR, Kill: func() { _ = outW.Close() }}, nil
	}
}

func lines(keep bool, ls ...string) chan string {
	out := make(chan string, len(ls)+8)
	for _, l := range ls {
		out <- l
	}
	if !keep {
		close(out)
	}
	return out
}

func TestWSLProxyStates(t *testing.T) {
	cases := []struct {
		name string
		out  chan string
		want []WSLProxyState
	}{
		{"missing", lines(false, "'matomezu' is not recognized"), []WSLProxyState{WSLProxyUnavailable}},
		{"old", lines(false), []WSLProxyState{WSLProxyUnavailable}},
		{"newer Windows", lines(true, `{"v":6,"failed":"version"}`), []WSLProxyState{WSLProxyUpdateThis}},
		{"older Windows", lines(true, `{"v":0}`, `{"v":4,"failed":"version"}`), []WSLProxyState{WSLProxyUpdateWindows}},
		{"ended", lines(false, `{"v":5}`), []WSLProxyState{WSLProxyNotListening, WSLProxyStopped}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			states := make(chan WSLProxyState, 4)
			link, err := StartWSLProxy(WSLProxyOptions{Launch: scriptedProxy(c.out, nil), Loopback: true,
				OnState: func(st WSLProxyState, _ []string) { states <- st }})
			if err != nil {
				t.Fatal(err)
			}
			defer link.Close()
			for _, want := range c.want {
				waitState(t, states, want)
			}
		})
	}
}

func sentLine(t *testing.T, sent chan string) string {
	t.Helper()
	select {
	case l := <-sent:
		return l
	case <-time.After(5 * time.Second):
		t.Fatal("no line was sent")
		return ""
	}
}

// 最初の行は版と mDNS の有無だけ。待ち始める頼みに、ポート・秘密の文字列・受け口の番地・名乗る中身を載せる。
// 待つあいだに見つけたホストは Found に寿命つきで入り、「いなくなる」で消え、やめると全部消える。名乗りの替えと問いは行で WSLプロキシへ送る。
// 前の待ち始める頼みへの答えは捨てる
func TestWSLProxySightings(t *testing.T) {
	seen := func(id string, gone bool) string {
		b, _ := json.Marshal(wslFromProxy{Sighting: &wslSeen{Sighting: Sighting{HostID: id, Name: id, Addr: "192.168.1.9", Port: 7300}, Life: 120, Gone: gone}})
		return string(b)
	}
	sent := make(chan string, 8)
	changes := make(chan bool, 4)
	states := make(chan WSLProxyState, 4)
	out := lines(true, `{"v":5}`)
	link, err := StartWSLProxy(WSLProxyOptions{Loopback: true, Launch: scriptedProxy(out, sent),
		OnChange: func(_ Sighting, gone bool) { changes <- gone },
		OnState:  func(st WSLProxyState, _ []string) { states <- st }})
	if err != nil {
		t.Fatal(err)
	}
	defer link.Close()
	if l := sentLine(t, sent); l != `{"v":5,"discover":false,"loopback":true}` {
		t.Fatalf("start = %s", l)
	}
	waitState(t, states, WSLProxyNotListening)
	if _, err := link.Listen(7300, Advert{HostID: "wsl"}); err != nil {
		t.Fatal(err)
	}
	var first wslToProxy
	if err := json.Unmarshal([]byte(sentLine(t, sent)), &first); err != nil || first.Listen == nil || first.Listen.Port != 7300 ||
		first.Listen.Secret == "" || len(first.Listen.Targets) == 0 || first.Listen.Advert.HostID != "wsl" {
		t.Fatalf("listen = %+v, %v", first.Listen, err)
	}
	if _, err := link.Listen(7301, Advert{HostID: "wsl"}); err != nil {
		t.Fatal(err)
	}
	sentLine(t, sent)
	out <- `{"listened":{"id":` + strconv.Itoa(first.Listen.ID) + `,"failed":"port-in-use"}}`
	out <- `{"listened":{"id":` + strconv.Itoa(first.Listen.ID+1) + `,"addrs":["192.168.1.2"]}}`
	waitState(t, states, WSLProxyRunning)
	if a := link.Addrs(); len(a) != 1 || a[0] != "192.168.1.2" {
		t.Fatalf("Addrs = %v", a)
	}
	out <- seen("mac", false)
	out <- seen("pc", false)
	out <- seen("pc", true)
	for i, want := range []bool{false, false, true} {
		if gone := <-changes; gone != want {
			t.Fatalf("change %d: gone = %v", i, gone)
		}
	}
	if f := link.Found(); len(f) != 1 || f[0].HostID != "mac" || f[0].Port != 7300 {
		t.Fatalf("Found = %+v", f)
	}
	link.Query()
	link.Update(Advert{HostID: "wsl", Name: "renamed"})
	if l := sentLine(t, sent); !strings.Contains(l, `"query":true`) {
		t.Fatalf("query line = %s", l)
	}
	if l := sentLine(t, sent); !strings.Contains(l, `"renamed"`) {
		t.Fatalf("update line = %s", l)
	}
	link.Unlisten()
	if l := sentLine(t, sent); l != `{"unlisten":true}` {
		t.Fatalf("unlisten line = %s", l)
	}
	if f := link.Found(); len(f) != 0 {
		t.Fatalf("Found after Unlisten = %+v", f)
	}
}

// WSLプロキシは、待つポートがほかに使われていれば port-in-use と答え、終わらない（別のポートで待ち直せる）
func TestWSLProxyPortInUse(t *testing.T) {
	for _, screen := range []bool{false, true} {
		t.Run(map[bool]string{false: "hosts", true: "screen"}[screen], func(t *testing.T) {
			taken, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			defer taken.Close()
			link, states, screenStates, _ := startInProcessScreens(t)
			if _, err := listenWSL(link, taken.Addr().(*net.TCPAddr).Port, screen); err != nil {
				t.Fatal(err)
			}
			waitListen(t, states, screenStates, screen, WSLProxyPortInUse)
			port := freePort(t)
			ln, err := listenWSL(link, port, screen)
			if err != nil {
				t.Fatal(err)
			}
			waitListen(t, states, screenStates, screen, WSLProxyRunning)
			echoThrough(t, ln, port)
		})
	}
}

// WSLプロキシは、ポートがほかに使われていれば空いていないと答え、空いていれば空いていると答える。確かめたポートは押さえたままにしない。
// 終わったら ErrWSLProxyClosed
func TestWSLProxyPortFree(t *testing.T) {
	taken, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer taken.Close()
	link, states, _ := startInProcess(t, nil)
	if free, err := link.PortFree(taken.Addr().(*net.TCPAddr).Port); err != nil || free {
		t.Fatalf("a taken port: free %v, %v", free, err)
	}
	port := freePort(t)
	if free, err := link.PortFree(port); err != nil || !free {
		t.Fatalf("a free port: free %v, %v", free, err)
	}
	ln, err := link.Listen(port, Advert{})
	if err != nil {
		t.Fatal(err)
	}
	waitState(t, states, WSLProxyRunning)
	echoThrough(t, ln, port)
	link.Close()
	if _, err := link.PortFree(port); !errors.Is(err, ErrWSLProxyClosed) {
		t.Fatalf("after the end = %v", err)
	}
}

// fakeRules は、WSLプロキシが読み書きする規則の代わり。Allow は hold が閉じるまで返らない（UAC の答えを待つ代わり）
type fakeRules struct {
	hold    chan struct{}
	allowed chan int
}

func (f *fakeRules) Read() (json.RawMessage, error) { return json.RawMessage(`{"active":[]}`), nil }
func (f *fakeRules) Allow(ports ...int) error {
	f.allowed <- ports[0]
	<-f.hold
	return nil
}
func (f *fakeRules) Deny(...int) error   { return errors.New("denied") }
func (f *fakeRules) Move(int, int) error { return nil }

// 規則の読み書きは WSLプロキシの側で行い、答えを頼みごとに返す。UAC の答えを待つあいだも、ほかの頼みは通る。
// 答える前に WSLプロキシが終わったら、待っている頼みは ErrWSLProxyClosed で返る
func TestWSLProxyFirewall(t *testing.T) {
	fw := &fakeRules{hold: make(chan struct{}), allowed: make(chan int, 1)}
	link, states, _ := startInProcess(t, fw)
	if r, err := link.Firewall("read", nil, 0); err != nil || string(r) != `{"active":[]}` {
		t.Fatalf("read = %s, %v", r, err)
	}
	if _, err := link.Firewall("deny", []int{7300}, 0); err == nil || err.Error() != "denied" {
		t.Fatalf("deny = %v", err)
	}
	allowed := make(chan error, 1)
	go func() {
		_, err := link.Firewall("allow", []int{7300}, 0)
		allowed <- err
	}()
	if p := <-fw.allowed; p != 7300 {
		t.Fatalf("allowed port %d", p)
	}
	if _, err := link.Firewall("read", nil, 0); err != nil {
		t.Fatalf("read while asking: %v", err)
	}
	if _, err := link.Listen(freePort(t), Advert{}); err != nil {
		t.Fatal(err)
	}
	waitState(t, states, WSLProxyRunning)
	link.Close()
	select {
	case err := <-allowed:
		if !errors.Is(err, ErrWSLProxyClosed) {
			t.Fatalf("allow after the end = %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the waiting ask did not return")
	}
	close(fw.hold)
	if _, err := link.Firewall("read", nil, 0); !errors.Is(err, ErrWSLProxyClosed) {
		t.Fatalf("read after the end = %v", err)
	}
}

// 規則の無い OS の WSLプロキシは、読み書きの頼みにエラーで答える
func TestWSLProxyWithoutFirewall(t *testing.T) {
	link, _, _ := startInProcess(t, nil)
	if _, err := link.Firewall("read", nil, 0); err == nil || errors.Is(err, ErrWSLProxyClosed) {
		t.Fatalf("read = %v", err)
	}
}

// WSLプロキシは、版の違う最初の行には自分の版と version を返して終わる
func TestWSLProxyRefusesAnotherVersion(t *testing.T) {
	var out strings.Builder
	if err := RunWSLProxy(strings.NewReader(`{"v":99}`+"\n"), &out, nil); err == nil {
		t.Fatal("no error")
	}
	var m wslFromProxy
	if err := json.Unmarshal([]byte(out.String()), &m); err != nil || m.V != WSLProxyVersion || m.Failed != "version" {
		t.Fatalf("answer = %q, %v", out.String(), err)
	}
}

// 届かない番地が先に並んでいても、届く番地へ待たずにつなぐ
func TestDialFirstDoesNotWaitForDeadAddresses(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			c.Close()
		}
	}()
	began := time.Now()
	c, err := dialFirst([]string{"192.0.2.1:9", "127.0.0.1:" + strconv.Itoa(freePort(t)), ln.Addr().String()}) // 192.0.2.1 は届かない番地（RFC 5737）
	if err != nil {
		t.Fatal(err)
	}
	c.Close()
	if d := time.Since(began); d > time.Second {
		t.Fatalf("took %s", d)
	}
}

// stuckProxy は、版だけ答えてあとの頼みに答えず、標準入力を閉じても終わらない偽の WSLプロキシ（WSL の側の中継が、Windows の側が消えても残ったとき）。
// Kill で終わり、killed が閉じる
func stuckProxy(killed chan struct{}) WSLProxyLaunch {
	return func() (WSLProxyProcess, error) {
		inR, inW := io.Pipe()
		outR, outW := io.Pipe()
		go func() { _, _ = io.Copy(io.Discard, inR) }()
		go func() { _, _ = io.WriteString(outW, `{"v":5}`+"\n") }()
		var once sync.Once
		kill := func() {
			once.Do(func() {
				_ = outW.Close()
				close(killed)
			})
		}
		return WSLProxyProcess{Stdin: inW, Stdout: outR, Kill: kill}, nil
	}
}

func shorten(t *testing.T, v *time.Duration, d time.Duration) {
	was := *v
	*v = d
	t.Cleanup(func() { *v = was })
}

func waitKilled(t *testing.T, killed chan struct{}) {
	t.Helper()
	select {
	case <-killed:
	case <-time.After(5 * time.Second):
		t.Fatal("the WSL proxy was not killed")
	}
}

// 規則を読む頼みに答えが来なければ、時限で ErrWSLProxyClosed を返し、止まった様子を知らせてから終わらせる（立て直しに乗る）
func TestWSLProxyEndsWhenItDoesNotAnswer(t *testing.T) {
	shorten(t, &WSLProxyAnswerWait, 200*time.Millisecond)
	killed := make(chan struct{})
	states := make(chan WSLProxyState, 4)
	link, err := StartWSLProxy(WSLProxyOptions{Launch: stuckProxy(killed), Loopback: true,
		OnState: func(st WSLProxyState, _ []string) { states <- st }})
	if err != nil {
		t.Fatal(err)
	}
	defer link.Close()
	waitState(t, states, WSLProxyNotListening)
	if _, err := link.Firewall("read", nil, 0); !errors.Is(err, ErrWSLProxyClosed) {
		t.Fatalf("read = %v", err)
	}
	waitState(t, states, WSLProxyStopped)
	waitKilled(t, killed)
	if _, err := link.PortFree(7300); !errors.Is(err, ErrWSLProxyClosed) {
		t.Fatalf("port ask after the end = %v", err)
	}
}

// ポートが空いているかの頼みも同じ時限で終わらせる。UAC を待つ頼み（allow）は時限で切らない
func TestWSLProxyAnswerWaitIsOnlyForAsksWithoutUAC(t *testing.T) {
	shorten(t, &WSLProxyAnswerWait, 200*time.Millisecond)
	killed := make(chan struct{})
	states := make(chan WSLProxyState, 4)
	link, err := StartWSLProxy(WSLProxyOptions{Launch: stuckProxy(killed), Loopback: true,
		OnState: func(st WSLProxyState, _ []string) { states <- st }})
	if err != nil {
		t.Fatal(err)
	}
	defer link.Close()
	waitState(t, states, WSLProxyNotListening)
	allowed := make(chan error, 1)
	go func() {
		_, err := link.Firewall("allow", []int{7300}, 0)
		allowed <- err
	}()
	select {
	case err := <-allowed:
		t.Fatalf("allow returned before the end: %v", err)
	case <-time.After(3 * WSLProxyAnswerWait):
	}
	if _, err := link.PortFree(7300); !errors.Is(err, ErrWSLProxyClosed) {
		t.Fatalf("port ask = %v", err)
	}
	waitState(t, states, WSLProxyStopped)
	waitKilled(t, killed)
	if err := <-allowed; !errors.Is(err, ErrWSLProxyClosed) {
		t.Fatalf("allow after the end = %v", err)
	}
}

// 閉じても終わらない WSLプロキシは、wslEndWait のあとで Kill する
func TestWSLProxyIsKilledWhenClosingDoesNotEndIt(t *testing.T) {
	shorten(t, &wslEndWait, 100*time.Millisecond)
	killed := make(chan struct{})
	states := make(chan WSLProxyState, 4)
	link, err := StartWSLProxy(WSLProxyOptions{Launch: stuckProxy(killed), Loopback: true,
		OnState: func(st WSLProxyState, _ []string) { states <- st }})
	if err != nil {
		t.Fatal(err)
	}
	waitState(t, states, WSLProxyNotListening)
	link.Close()
	waitKilled(t, killed)
}

// 版を確かめ合ったあとは wslBeatEvery ごとに生きているか確かめ、答えるあいだは動いたまま。頼みが無くても、答えが来なくなれば終わらせる
func TestWSLProxyBeats(t *testing.T) {
	shorten(t, &wslBeatEvery, 30*time.Millisecond)
	shorten(t, &WSLProxyAnswerWait, 200*time.Millisecond)
	t.Run("answered", func(t *testing.T) {
		link, states, _ := startInProcess(t, nil)
		time.Sleep(10 * wslBeatEvery)
		select {
		case st := <-states:
			t.Fatalf("state %s while it answers", st)
		default:
		}
		if st := link.State(); st != WSLProxyNotListening {
			t.Fatalf("state = %s", st)
		}
	})
	t.Run("silent", func(t *testing.T) {
		killed := make(chan struct{})
		states := make(chan WSLProxyState, 4)
		link, err := StartWSLProxy(WSLProxyOptions{Launch: stuckProxy(killed), Loopback: true,
			OnState: func(st WSLProxyState, _ []string) { states <- st }})
		if err != nil {
			t.Fatal(err)
		}
		defer link.Close()
		waitState(t, states, WSLProxyNotListening)
		waitState(t, states, WSLProxyStopped)
		waitKilled(t, killed)
	})
}

// tcpPair は、つないだ TCP の両端
func tcpPair(t *testing.T) (near, far net.Conn) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	if near, err = net.Dial("tcp", ln.Addr().String()); err != nil {
		t.Fatal(err)
	}
	if far, err = ln.Accept(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { near.Close(); far.Close() })
	return near, far
}

// 常駐が閉じたら、LAN の相手が黙って開いたままでも、WSLプロキシは両方を閉じる。LAN の相手が送り終えただけなら、常駐の答えを待つ
func TestPipeEndsAfterTheResidentCloses(t *testing.T) {
	shorten(t, &pipeLinger, 100*time.Millisecond)
	peerEnd, lan := tcpPair(t)
	wsl, resident := tcpPair(t)
	ended := make(chan struct{})
	go func() { pipe(lan, wsl); close(ended) }()
	_ = peerEnd.(*net.TCPConn).CloseWrite()
	select {
	case <-ended:
		t.Fatal("the pipe ended before the resident answered")
	case <-time.After(400 * time.Millisecond):
	}
	if _, err := resident.Write([]byte("ok")); err != nil {
		t.Fatal(err)
	}
	b := make([]byte, 2)
	if _, err := io.ReadFull(peerEnd, b); err != nil || string(b) != "ok" {
		t.Fatalf("the answer = %q %v", b, err)
	}
	resident.Close()
	<-ended

	_, lan = tcpPair(t) // 黙って開いたままの相手
	wsl, resident = tcpPair(t)
	ended = make(chan struct{})
	go func() { pipe(lan, wsl); close(ended) }()
	resident.Close()
	select {
	case <-ended:
	case <-time.After(3 * time.Second):
		t.Fatal("the pipe goes on after the resident closed")
	}
}
