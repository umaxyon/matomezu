package server

import (
	"bufio"
	"encoding/json"
	"io"
	"net"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/firewall"
	"github.com/umaxyon/matomezu/internal/peer"
)

// proxyListen・proxyAsk は、WSL が WSLプロキシへ送る行（テストが読む形）
type proxyListen struct {
	ID      int
	Port    int
	Secret  string
	Targets []string
	Advert  peer.Advert
}

type proxyFirewallAsk struct {
	ID    int
	Op    string
	Ports []int
	To    int
}

type proxyPortFreeAsk struct {
	ID   int
	Port int
}

type proxyAsk struct {
	Listen         *proxyListen
	Unlisten       bool
	ListenScreen   *proxyListen
	UnlistenScreen bool
	Firewall       *proxyFirewallAsk
	PortFree       *proxyPortFreeAsk
	Beat           *struct{ ID int }
}

// fakeWSLProxy は、WSLプロキシの代わり: 最初の行を start に渡して first の行を返し、待ち始める・やめる頼みを asked に渡して答え、
// 規則の読み書きは fw で行う。標準入力が閉じるか、end か endEach が閉じるまで動く（first の end なら、最初の行のあとで終わる）。
// 流すのはテストが LAN の相手の代わりに行う（forwardAs）
type fakeWSLProxy struct {
	first    func(n int) (line string, end bool) // 立てた回数 n（1 から）ごとの最初の答え（nil なら版だけ答えて動く）
	listened func(k int) string                  // 待ち始める k 回目（立て直しを通して 1 から）の失敗（"" なら待つ）
	taken    func(port int) bool                 // Windows でほかに使われているポートか（nil なら全部空いている）
	after    []string                            // 待ち始めたあとに返す行
	// stuck は、立てた回数 n の物が、版だけ答えてあとの頼みに答えず、標準入力を閉じても終わらないか（WSL の側の中継が、Windows の側が消えても残ったとき。Kill で終わる）
	stuck     func(n int) bool
	fw        *fakeFirewall
	dropAllow atomic.Bool // 次の許可の頼みで、規則を作ってから答えずに終わる（UAC の途中で終わった代わり）
	start     chan peer.WSLProxyStart
	asked     chan proxyAsk
	// screenAsked は、LAN の画面の入口の分を待ち始める・やめる頼み（待ち始める頼みには、Windows の番地 192.0.2.1 で待つと答える）
	screenAsked chan proxyAsk
	stopped     chan struct{}
	end         chan struct{}
	endEach     chan struct{} // 受けるたびに、そのとき動いている物が 1 つ終わる
	mu          sync.Mutex
	n           int
	listens     int
	probed      []int // 空いているか確かめたポート（順に）
}

func newFakeWSLProxy() *fakeWSLProxy {
	return &fakeWSLProxy{fw: newFakeFirewall(), start: make(chan peer.WSLProxyStart, 16), asked: make(chan proxyAsk, 32), screenAsked: make(chan proxyAsk, 32),
		stopped: make(chan struct{}, 16), end: make(chan struct{}), endEach: make(chan struct{}, 4)}
}

func (f *fakeWSLProxy) launch() (peer.WSLProxyProcess, error) {
	f.mu.Lock()
	f.n++
	n := f.n
	f.mu.Unlock()
	first, end := `{"v":5}`, false
	if f.first != nil {
		first, end = f.first(n)
	}
	inR, inW := io.Pipe()
	outR, outW := io.Pipe()
	var wmu sync.Mutex
	write := func(l string) {
		wmu.Lock()
		defer wmu.Unlock()
		_, _ = io.WriteString(outW, l+"\n")
	}
	go func() {
		sc := bufio.NewScanner(inR)
		if sc.Scan() {
			var s peer.WSLProxyStart
			_ = json.Unmarshal(sc.Bytes(), &s)
			f.start <- s
			write(first)
			if end {
				_ = outW.Close()
			}
			if f.stuck != nil && f.stuck(n) {
				_, _ = io.Copy(io.Discard, inR)
				return
			}
			go func() {
				select {
				case <-f.end:
				case <-f.endEach:
				}
				_ = outW.Close()
			}()
		}
		for sc.Scan() {
			var a proxyAsk
			if json.Unmarshal(sc.Bytes(), &a) != nil {
				continue
			}
			switch {
			case a.Listen != nil:
				f.asked <- a
				f.answerListen(*a.Listen, write)
			case a.Unlisten:
				f.asked <- a
			case a.ListenScreen != nil:
				f.screenAsked <- a
				b, _ := json.Marshal(map[string]any{"listenedScreen": map[string]any{"id": a.ListenScreen.ID, "addrs": []string{"192.0.2.1"}}})
				write(string(b))
			case a.UnlistenScreen:
				f.screenAsked <- a
			case a.Firewall != nil:
				go f.answerFirewall(*a.Firewall, write, outW)
			case a.PortFree != nil:
				f.answerPortFree(*a.PortFree, write)
			case a.Beat != nil:
				b, _ := json.Marshal(map[string]any{"beat": map[string]any{"id": a.Beat.ID}})
				write(string(b))
			}
		}
		_ = outW.Close()
		f.stopped <- struct{}{}
	}()
	return peer.WSLProxyProcess{Stdin: inW, Stdout: outR, Kill: func() { _ = outW.Close() }}, nil
}

func (f *fakeWSLProxy) answerListen(l proxyListen, write func(string)) {
	f.mu.Lock()
	f.listens++
	k := f.listens
	f.mu.Unlock()
	failed := ""
	if f.listened != nil {
		failed = f.listened(k)
	}
	done := map[string]any{"id": l.ID}
	if failed != "" {
		done["failed"] = failed
	} else {
		done["addrs"] = []string{"192.168.1.20"}
	}
	b, _ := json.Marshal(map[string]any{"listened": done})
	write(string(b))
	if failed == "" {
		for _, l := range f.after {
			write(l)
		}
	}
}

func (f *fakeWSLProxy) answerPortFree(a proxyPortFreeAsk, write func(string)) {
	f.mu.Lock()
	f.probed = append(f.probed, a.Port)
	f.mu.Unlock()
	free := f.taken == nil || !f.taken(a.Port)
	b, _ := json.Marshal(map[string]any{"portFree": map[string]any{"id": a.ID, "free": free}})
	write(string(b))
}

// probes は、空いているか確かめたポート（順に）
func (f *fakeWSLProxy) probes() []int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return slices.Clone(f.probed)
}

func (f *fakeWSLProxy) answerFirewall(a proxyFirewallAsk, write func(string), out *io.PipeWriter) {
	done := map[string]any{"id": a.ID}
	var err error
	switch a.Op {
	case "read":
		var r firewall.Reading
		r, err = f.fw.Read()
		done["reading"] = r
	case "allow":
		err = f.fw.Allow(a.Ports...)
		if f.dropAllow.CompareAndSwap(true, false) {
			_ = out.Close()
			return
		}
	case "deny":
		err = f.fw.Deny(a.Ports...)
	case "move":
		err = f.fw.Move(a.Ports[0], a.To)
	}
	if err != nil {
		done["err"] = err.Error()
	}
	b, _ := json.Marshal(map[string]any{"firewall": done})
	write(string(b))
}

// started は、WSLプロキシが立てられるのを待つ（5 秒で来なければ落とす）
func (f *fakeWSLProxy) started(t *testing.T) peer.WSLProxyStart {
	t.Helper()
	select {
	case s := <-f.start:
		return s
	case <-time.After(5 * time.Second):
		t.Fatal("the WSL proxy was not started")
		return peer.WSLProxyStart{}
	}
}

// waitAsk は、WSL が待ち始める・やめる頼みを送るのを待つ
func (f *fakeWSLProxy) waitAsk(t *testing.T) proxyAsk {
	t.Helper()
	select {
	case a := <-f.asked:
		return a
	case <-time.After(5 * time.Second):
		t.Fatal("WSL did not ask the WSL proxy to listen or stop")
		return proxyAsk{}
	}
}

// quickRestarts は、WSLプロキシの立て直しの間を waits にする（テストのあいだだけ）
func quickRestarts(t *testing.T, waits ...time.Duration) {
	t.Helper()
	old := wslRestartWaits
	wslRestartWaits = waits
	cleanup(t, func() { wslRestartWaits = old })
}

// quickRecheck は、版が合わない・立たない WSLプロキシを確かめ直すまでの間を wait にする（テストのあいだだけ）
func quickRecheck(t *testing.T, wait time.Duration) {
	t.Helper()
	old := wslRecheckWait
	wslRecheckWait = wait
	cleanup(t, func() { wslRecheckWait = old })
}

// connectWSLHost は、WSLプロキシを立てる WSL のホストを組み、つなぐを入れる（許可はしない）
func connectWSLHost(t *testing.T, f *fakeWSLProxy) *Hub {
	t.Helper()
	h := emptyHub(t)
	id, err := peer.LoadOrCreate(filepath.Join(t.TempDir(), "host.key"))
	if err != nil {
		t.Fatal(err)
	}
	h.SetBuild(Build{Version: "dev"})
	h.SetHostEntrance(HostConfig{Identity: id, OSHostName: "wsl", Loopback: true, WSL: true, WSLProxy: f.launch})
	cleanup(t, h.CloseHostEntrance)
	setHostSettings(t, h, `{"@matomezu/network:connect-hosts":true,"@matomezu/network:host-name":"wsl","@matomezu/base:user-name":"wsl-user"}`)
	return h
}

// openWSLHost は、WSL のホストを組んで許可し、入口が開いて WSLプロキシに待ち始めるよう頼むまで待つ
func openWSLHost(t *testing.T, f *fakeWSLProxy) (*Hub, HostStatus, proxyListen) {
	t.Helper()
	h := connectWSLHost(t, f)
	f.started(t)
	waitHost(t, h, func(s HostStatus) bool { return s.Firewall == firewall.Absent })
	if err := h.SetFirewall(true); err != nil {
		t.Fatal(err)
	}
	a := f.waitAsk(t)
	if a.Listen == nil {
		t.Fatalf("first ask = %+v", a)
	}
	return h, waitHost(t, h, func(s HostStatus) bool { return s.Open }), *a.Listen
}

// watchHostStatus は、これから窓に知らせる入口の様子のどれかが bad だったかを返す物
func watchHostStatus(t *testing.T, h *Hub, bad func(HostStatus) bool) func() bool {
	t.Helper()
	c := h.Join("")
	cleanup(t, func() { h.Leave(c.conn) })
	var seen atomic.Bool
	go func() {
		for ev := range c.ch {
			var s HostStatus
			if ev.name == "host-status" && json.Unmarshal(ev.data, &s) == nil && bad(s) {
				seen.Store(true)
			}
		}
	}()
	return seen.Load
}

// forwardAs は、LAN の相手の代わりに WSLプロキシの流しをする口を開く: 来た接続を、頭の行（元の相手の番地 from）を付けて WSL の受け口へ流す
func forwardAs(t *testing.T, l proxyListen, from string) string {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { ln.Close() })
	target := l.Targets[len(l.Targets)-1]
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go func() {
				defer c.Close()
				u, err := net.Dial("tcp", target)
				if err != nil {
					return
				}
				defer u.Close()
				_, _ = io.WriteString(u, "MZWP "+l.Secret+" "+from+"\n")
				go func() { _, _ = io.Copy(u, c) }()
				_, _ = io.Copy(c, u)
			}()
		}
	}()
	return ln.Addr().String()
}

// つなぐを入れると WSLプロキシを立て、版を確かめ合っても、許可するまでは入口を開かず、待ち始めるよう頼まず、ほかのホストへも頼みに行かない。
// 許可すると、WSL の入口と同じポートで WSL のホストの中身を名乗って待つよう頼む。取り消すとやめるよう頼み、つなぐを切ると WSLプロキシも終わる
func TestTheWSLProxyListensOnlyWhileAllowed(t *testing.T) {
	t.Parallel()
	crossesHosts(t)
	f := newFakeWSLProxy()
	h := connectWSLHost(t, f)
	if start := f.started(t); start.V != peer.WSLProxyVersion || !start.Loopback {
		t.Fatalf("start = %+v", start)
	}
	s := waitHost(t, h, func(s HostStatus) bool { return s.Firewall == firewall.Absent })
	if s.Open || s.WSLProxy != peer.WSLProxyNotListening || !s.Connect || h.entrance.Load().lan.Load() || len(f.asked) != 0 {
		t.Fatalf("before allowing: %+v, asked %d", s, len(f.asked))
	}
	if elevated, _ := f.fw.count(); elevated != 0 {
		t.Fatalf("UAC came up %d times before allowing", elevated)
	}

	if err := h.SetFirewall(true); err != nil {
		t.Fatal(err)
	}
	a := f.waitAsk(t)
	s = waitHost(t, h, func(s HostStatus) bool { return s.Open && s.WSLProxy == peer.WSLProxyRunning })
	if a.Listen == nil || a.Listen.Port != s.Port || a.Listen.Advert.HostID != s.HostID || a.Listen.Advert.Port != s.Port ||
		a.Listen.Advert.Name != "wsl" || a.Listen.Secret == "" || len(a.Listen.Targets) == 0 {
		t.Fatalf("listen = %+v, status = %+v", a.Listen, s)
	}
	if strings.Join(s.WSLProxyAddrs, ",") != "192.168.1.20" || s.Firewall != firewall.Allowed || !h.entrance.Load().lan.Load() {
		t.Fatalf("allowed status = %+v", s)
	}

	if err := h.SetFirewall(false); err != nil {
		t.Fatal(err)
	}
	if a := f.waitAsk(t); !a.Unlisten {
		t.Fatalf("ask after denying = %+v", a)
	}
	s = waitHost(t, h, func(s HostStatus) bool { return !s.Open })
	if s.WSLProxy != peer.WSLProxyNotListening || s.WSLProxyAddrs != nil || s.Firewall != firewall.Absent || h.entrance.Load().lan.Load() {
		t.Fatalf("denied status = %+v", s)
	}

	setHostSettings(t, h, `{"@matomezu/network:connect-hosts":false}`)
	s = waitHost(t, h, func(s HostStatus) bool { return s.WSLProxy == "" })
	if s.Firewall != "" || s.Open {
		t.Fatalf("not connecting: %+v", s)
	}
	<-f.stopped
}

// WSLプロキシが立たない（Windows に matomezu が無い）と、許可を見ずに入口を開く（押せる物が無いまま止めない）。
// ［立て直す］で立て直す間も、入口は開いたまま
func TestTheWSLProxyTellsWhenItCannotStart(t *testing.T) {
	t.Parallel()
	crossesHosts(t)
	f := newFakeWSLProxy()
	f.first = func(int) (string, bool) {
		return `'matomezu' is not recognized as an internal or external command`, true
	}
	h := connectWSLHost(t, f)
	f.started(t)
	s := waitHost(t, h, func(s HostStatus) bool { return s.WSLProxy == peer.WSLProxyUnavailable && s.Open })
	if s.Firewall != "" || !s.Connect || !h.entrance.Load().lan.Load() {
		t.Fatalf("unavailable status = %+v", s)
	}
	closed := watchHostStatus(t, h, func(s HostStatus) bool { return !s.Open })
	if err := h.RestartWSLProxy(); err != nil { // Windows の側を直したあとの［立て直す］
		t.Fatal(err)
	}
	f.started(t)
	waitHost(t, h, func(s HostStatus) bool { return s.WSLProxy == peer.WSLProxyUnavailable })
	if closed() {
		t.Fatal("the entrance closed while the WSL proxy was started again")
	}
}

// 許可していない間に WSLプロキシが止まって立て直しを使い切っても、入口は開かず、ほかのホストへも頼みに行かない
func TestAStoppedWSLProxyKeepsTheEntranceClosedUntilAllowed(t *testing.T) {
	serial(t, "WSLプロキシの立て直しの間（パッケージの変数）を替える")
	crossesHosts(t)
	quickRestarts(t)
	f := newFakeWSLProxy()
	h := connectWSLHost(t, f)
	f.started(t)
	waitHost(t, h, func(s HostStatus) bool { return s.Firewall == firewall.Absent })
	close(f.end)
	s := waitHost(t, h, func(s HostStatus) bool { return s.WSLProxy == peer.WSLProxyStopped })
	setHostSettings(t, h, `{"@matomezu/network:host-name":"renamed"}`) // 開け閉めし直させる
	s = waitHost(t, h, func(s HostStatus) bool { return s.Name == "renamed" })
	if s.Open || s.Firewall != "" || h.entrance.Load().lan.Load() {
		t.Fatalf("stopped status = %+v", s)
	}
}

// 許可を頼んだ UAC の途中で WSLプロキシが終わっても、許可が効かない様子にしない。立て直したら読み直し、規則ができていれば開く
func TestTheWSLProxyEndingWhileAllowingDoesNotFail(t *testing.T) {
	serial(t, "WSLプロキシの立て直しの間（パッケージの変数）を替える")
	crossesHosts(t)
	quickRestarts(t, 20*time.Millisecond)
	f := newFakeWSLProxy()
	f.dropAllow.Store(true)
	h := connectWSLHost(t, f)
	f.started(t)
	waitHost(t, h, func(s HostStatus) bool { return s.Firewall == firewall.Absent })
	ineffective := watchHostStatus(t, h, func(s HostStatus) bool { return s.Firewall == firewall.Ineffective })
	if err := h.SetFirewall(true); err != nil {
		t.Fatal(err)
	}
	f.started(t)
	s := waitHost(t, h, func(s HostStatus) bool { return s.Open && s.WSLProxy == peer.WSLProxyRunning })
	if s.Firewall != firewall.Allowed || ineffective() {
		t.Fatalf("after the WSL proxy came back: %+v, ineffective shown %v", s, ineffective())
	}
}

// ほかのホストが WSLプロキシごしに頼むと、WSL は頭の行の番地を頼みの来た番地にする（ペアリングの頼みに載る番地）。ペアリングしたあとの hello もそのまま通る
func TestARequestThroughTheWSLProxyComesFromTheHeaderAddress(t *testing.T) {
	t.Parallel()
	crossesHosts(t)
	f := newFakeWSLProxy()
	w, ws, listen := openWSLHost(t, f)
	m, ms := openHost(t, "mac")
	via := forwardAs(t, listen, "192.0.2.7:5555")
	if err := m.StartPairing(via, true); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "the request on WSL", func() bool { return len(requestsOf(w)) == 1 })
	r := requestsOf(w)[0]
	if r.HostID != ms.HostID || !strings.HasPrefix(r.Addr, "192.0.2.7:") {
		t.Fatalf("request %+v", r)
	}
	userDoes(t, w, "@matomezu/network:pairing-accept", r.ID)
	waitFor(t, "accepted", func() bool { return pairingPhase(m) == "accepted" })
	m.CheckPeers()
	waitFor(t, "Mac sees WSL connected", func() bool {
		l := m.HostPeers().Paired
		return len(l) == 1 && l[0].HostID == ws.HostID && l[0].State == PeerConnected
	})
}

// running のあとで WSLプロキシが終わると、WSLプロキシの見つけたホストは消えて窓に知らせる
func TestTheWSLProxyEndingDropsItsSightings(t *testing.T) {
	serial(t, "WSLプロキシの立て直しの間（パッケージの変数）を替える")
	crossesHosts(t)
	seen, _ := json.Marshal(map[string]any{"sighting": map[string]any{"HostID": "mac", "Protocol": peer.Protocol, "Name": "mac", "Addr": "192.0.2.9", "Port": 7300, "life": 120}})
	quickRestarts(t)
	f := newFakeWSLProxy()
	f.after = []string{string(seen)}
	h, _, _ := openWSLHost(t, f)
	waitFor(t, "the sighting through the WSL proxy", func() bool { return len(h.HostPeers().Found) == 1 })
	c := h.Join("")
	cleanup(t, func() { h.Leave(c.conn) })
	close(f.end)
	told := false
	for deadline := time.After(5 * time.Second); !told; {
		select {
		case ev := <-c.ch:
			var p HostPeers
			told = ev.name == "host-peers" && json.Unmarshal(ev.data, &p) == nil && len(p.Found) == 0
		case <-deadline:
			t.Fatal("the window was not told the host list without the sighting")
		}
	}
	if found := h.HostPeers().Found; len(found) != 0 {
		t.Fatalf("found = %+v", found)
	}
}

// WSL の入口がひとりでに止まったら（閉じたのでなく）、開き直さずに、WSLプロキシに待つのと名乗るのをやめるよう頼み、窓に知らせる。
// 止まる前に頼んだ開け閉めは止まったあとで開き直すので、窓に知らせた止まった様子を見る
func TestTheWSLProxyStopsListeningWhenTheEntranceStops(t *testing.T) {
	t.Parallel()
	crossesHosts(t)
	f := newFakeWSLProxy()
	h, _, _ := openWSLHost(t, f)
	waitHost(t, h, func(s HostStatus) bool { return s.WSLProxy == peer.WSLProxyRunning })
	c := h.Join("")
	cleanup(t, func() { h.Leave(c.conn) })
	e := h.entrance.Load()
	e.mu.Lock()
	e.ln.Close()
	e.mu.Unlock()
	if a := f.waitAsk(t); !a.Unlisten {
		t.Fatalf("ask after the entrance stopped = %+v", a)
	}
	for deadline := time.After(5 * time.Second); ; {
		select {
		case ev := <-c.ch:
			var s HostStatus
			if ev.name != "host-status" || json.Unmarshal(ev.data, &s) != nil || s.Open {
				continue
			}
			if s.Failed != HostListen || s.WSLProxy != peer.WSLProxyNotListening || s.WSLProxyAddrs != nil {
				t.Fatalf("stopped = %+v", s)
			}
			return
		case <-deadline:
			t.Fatal("the window was not told the entrance stopped")
		}
	}
}

// 版を確かめ合ったあとで終わった WSLプロキシは、間を置いて立て直す（そのあいだは starting で、許可した入口は開いたまま）。
// 使い切ったら stopped で止まり、［立て直す］でまた立つ。［立て直す］のあとと、つなぐを入れ直したあとは、立て直しの数を数え直す
func TestTheWSLProxyIsStartedAgainAfterItEnds(t *testing.T) {
	serial(t, "WSLプロキシの立て直しの間（パッケージの変数）を替える")
	crossesHosts(t)
	quickRestarts(t, 20*time.Millisecond, 20*time.Millisecond)
	f := newFakeWSLProxy()
	f.first = func(n int) (string, bool) { return `{"v":5}`, n != 1 && n != 8 }
	h, _, _ := openWSLHost(t, f)
	closed := watchHostStatus(t, h, func(s HostStatus) bool { return !s.Open })
	f.endEach <- struct{}{}
	stopsAfter := func(starts int) {
		t.Helper()
		for range starts {
			f.started(t)
		}
		s := waitHost(t, h, func(s HostStatus) bool { return s.WSLProxy == peer.WSLProxyStopped })
		if !s.Open || len(f.start) != 0 || closed() {
			t.Fatalf("status %+v, starts left %d, closed %v", s, len(f.start), closed())
		}
	}
	stopsAfter(2) // 1 回目は openWSLHost が受けた。2・3 回目が立て直し
	if err := h.RestartWSLProxy(); err != nil {
		t.Fatal(err)
	}
	stopsAfter(3) // 4 回目が［立て直す］、5・6 回目が立て直し
	setHostSettings(t, h, `{"@matomezu/network:connect-hosts":false}`)
	waitHost(t, h, func(s HostStatus) bool { return !s.Open && s.WSLProxy == "" })
	setHostSettings(t, h, `{"@matomezu/network:connect-hosts":true,"@matomezu/base:user-name":"u"}`)
	for range 2 { // 7 回目はつなぐを入れ直して立てた物、8 回目がその立て直し
		f.started(t)
	}
	waitHost(t, h, func(s HostStatus) bool { return s.Open && s.WSLProxy == peer.WSLProxyRunning })
	if err := h.RestartWSLProxy(); err == nil {
		t.Fatal("a running WSL proxy was started again")
	}
}

// 版を確かめ合ったあとで WSLプロキシが答えなくなり、終わりも来なければ、規則を読む頼みの時限で終わらせて立て直し、入口を開く
func TestAWSLProxyThatDoesNotAnswerIsStartedAgain(t *testing.T) {
	serial(t, "WSLプロキシの立て直しの間と答えの時限（パッケージの変数）を替える")
	crossesHosts(t)
	quickRestarts(t, 20*time.Millisecond)
	was := peer.WSLProxyAnswerWait
	peer.WSLProxyAnswerWait = 200 * time.Millisecond
	cleanup(t, func() { peer.WSLProxyAnswerWait = was })
	f := newFakeWSLProxy()
	f.stuck = func(n int) bool { return n == 1 }
	h := connectWSLHost(t, f)
	f.started(t)
	f.started(t) // 1 回目が答えず、時限で終わらせて立て直した
	waitHost(t, h, func(s HostStatus) bool { return s.Firewall == firewall.Absent })
	if err := h.SetFirewall(true); err != nil {
		t.Fatal(err)
	}
	waitHost(t, h, func(s HostStatus) bool { return s.Open })
}

// つなぐが入でも入口が開いていなければ（WSLプロキシが答えない間）、AI への断りは設定が切とは言わず、訳を見る所を添える
func TestARefusalWhileTheEntranceIsNotOpenSaysTheSettingIsOn(t *testing.T) {
	t.Parallel()
	f := newFakeWSLProxy()
	f.stuck = func(int) bool { return true }
	h := connectWSLHost(t, f)
	f.started(t)
	waitHost(t, h, func(s HostStatus) bool { return s.WSLProxy == peer.WSLProxyNotListening })
	_, target, refused := h.pairedByLabel("b")
	if target != nil || refused.Reason != "host-closed" || !strings.Contains(refused.Detail, "though the user's setting is on") || !strings.Contains(refused.Detail, "network settings") {
		t.Fatalf("refused = %+v", refused)
	}
}

// Windows でポートが使われていたら、［別のポートにする］で規則を Windows でも空いている番号へ付け替え（UAC 1 回）、WSL の入口ごと別の番号で開き直して、
// WSLプロキシにもその番号で待ち直すよう頼む。WSL では空いていても Windows で使われている番号は選ばない
func TestRepickingThePortForTheWSLProxy(t *testing.T) {
	t.Parallel()
	crossesHosts(t)
	f := newFakeWSLProxy()
	f.listened = func(k int) string {
		if k == 1 {
			return "port-in-use"
		}
		return ""
	}
	var repicking atomic.Bool
	var takenOnWindows atomic.Int64 // 付け替えで最初に確かめた番号
	f.taken = func(port int) bool { return repicking.Load() && takenOnWindows.CompareAndSwap(0, int64(port)) }
	h, s, _ := openWSLHost(t, f)
	waitHost(t, h, func(s HostStatus) bool { return s.WSLProxy == peer.WSLProxyPortInUse })
	before := len(f.probes())
	repicking.Store(true)
	if err := h.RepickHostPort(); err != nil {
		t.Fatal(err)
	}
	a := f.waitAsk(t)
	now := waitHost(t, h, func(s HostStatus) bool { return s.WSLProxy == peer.WSLProxyRunning })
	if a.Listen == nil || !now.Open || now.Port == s.Port || a.Listen.Port != now.Port || now.Firewall != firewall.Allowed {
		t.Fatalf("before %d, now %+v, the WSL proxy was asked %+v", s.Port, now, a.Listen)
	}
	if p := f.probes()[before:]; len(p) != 2 || now.Port == int(takenOnWindows.Load()) || p[1] != now.Port {
		t.Fatalf("probed %v (taken on Windows %d), now on %d", p, takenOnWindows.Load(), now.Port)
	}
	if elevated, _ := f.fw.count(); elevated != 2 {
		t.Fatalf("UAC came up %d times, want 2 (allow and move)", elevated)
	}
}

// しばらく動いてから終わった WSLプロキシは、立て直しの数を数え直す（まれに終わる物は、いつまでも立て直す）
func TestASteadyWSLProxyIsAlwaysStartedAgain(t *testing.T) {
	serial(t, "WSLプロキシの立て直しの間（パッケージの変数）を替える")
	crossesHosts(t)
	quickRestarts(t, 20*time.Millisecond)
	old := wslSteady
	wslSteady = 100 * time.Millisecond
	cleanup(t, func() { wslSteady = old })
	f := newFakeWSLProxy()
	h, _, _ := openWSLHost(t, f)
	for range 3 { // 動いてしばらくして終わる。1 回しか立て直せない数でも、毎回立て直す
		waitHost(t, h, func(s HostStatus) bool { return s.WSLProxy == peer.WSLProxyRunning })
		time.Sleep(150 * time.Millisecond)
		f.endEach <- struct{}{}
		f.started(t)
	}
}

// Windows の matomezu が古い・無いあいだは間を置いて確かめ直し、入れたり更新したりしたら［立て直す］を待たずに立つ（確かめ直しの間、窓に starting を見せない）
func TestTheWSLProxyIsCheckedAgainUntilWindowsIsUpdated(t *testing.T) {
	serial(t, "WSLプロキシを確かめ直すまでの間（パッケージの変数）を替える")
	crossesHosts(t)
	quickRecheck(t, 50*time.Millisecond)
	for _, c := range []struct {
		first string
		end   bool
		st    peer.WSLProxyState
	}{
		{`{"v":4}`, false, peer.WSLProxyUpdateWindows},
		{`'matomezu' is not recognized as an internal or external command`, true, peer.WSLProxyUnavailable},
	} {
		t.Run(string(c.st), func(t *testing.T) {
			f := newFakeWSLProxy()
			f.first = func(n int) (string, bool) {
				if n <= 2 {
					return c.first, c.end
				}
				return `{"v":5}`, false
			}
			h := connectWSLHost(t, f)
			f.started(t)
			waitHost(t, h, func(s HostStatus) bool { return s.WSLProxy == c.st })
			starting := watchHostStatus(t, h, func(s HostStatus) bool { return s.WSLProxy == peer.WSLProxyStarting })
			f.started(t) // 2 回目も古いまま
			f.started(t) // 3 回目で更新された
			s := waitHost(t, h, func(s HostStatus) bool { return s.WSLProxy == peer.WSLProxyNotListening && s.Firewall == firewall.Absent })
			if !s.Connect || starting() {
				t.Fatalf("status %+v, told starting %v", s, starting())
			}
		})
	}
}

// この WSL の matomezu が古いときは確かめ直さない（更新すると常駐が起動し直す）
func TestTheWSLProxyIsNotCheckedAgainWhenThisIsOld(t *testing.T) {
	serial(t, "WSLプロキシを確かめ直すまでの間（パッケージの変数）を替える")
	crossesHosts(t)
	quickRecheck(t, 20*time.Millisecond)
	f := newFakeWSLProxy()
	f.first = func(int) (string, bool) { return `{"v":6}`, false }
	h := connectWSLHost(t, f)
	f.started(t)
	waitHost(t, h, func(s HostStatus) bool { return s.WSLProxy == peer.WSLProxyUpdateThis })
	time.Sleep(200 * time.Millisecond)
	if len(f.start) != 0 {
		t.Fatal("the WSL proxy was checked again though this side is old")
	}
}
