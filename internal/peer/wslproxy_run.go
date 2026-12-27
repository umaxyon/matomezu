package peer

// WSLプロキシの Windows の側（matomezu wsl-proxy）: WSL の頼みの行を受け、規則を読み書きし、LAN の口で待って、来た接続を頭の行を付けて WSL の受け口へ流す。行の形と様子は wslproxy.go

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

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
		if l.Beat != nil {
			p.write(wslFromProxy{Beat: l.Beat})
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

// listenTCP は、LAN の待ち受けを開く。開けなければ失敗の種類（listen か port-in-use）
func (p *wslProxy) listenTCP(port int) (net.Listener, WSLProxyState, error) {
	ln, err := net.Listen("tcp4", net.JoinHostPort(p.bind(), strconv.Itoa(port)))
	if err != nil {
		failed := WSLProxyListen
		if PortTaken(err) {
			failed = WSLProxyPortInUse
		}
		return nil, failed, err
	}
	return ln, "", nil
}

// listen は、LAN で待ち始め、名乗り始めて答える（待っていれば、やめて待ち直す）
func (p *wslProxy) listen(l wslListenAsk) {
	p.unlisten()
	ln, failed, err := p.listenTCP(l.Port)
	if err != nil {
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
	ln, failed, err := p.listenTCP(l.Port)
	if err != nil {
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

// pipeLinger は、常駐が閉じたあと、LAN の相手が閉じるのを待つ上限（黙って開いたままの相手の接続を、WSLプロキシにためない）
var pipeLinger = 5 * time.Second

// pipe は、LAN の相手 lan と WSL の常駐 wsl の間を両方の向きに流す。片方の向きが終わったら、その向きの書き手を半分だけ閉じる
// （リバース接続のような長い接続にも間合いを設けない）。常駐が閉じたら、pipeLinger 待って両方を閉じる
func pipe(lan, wsl net.Conn) {
	flow := func(dst, src net.Conn, done chan<- struct{}) {
		_, _ = io.Copy(dst, src)
		if cw, ok := dst.(interface{ CloseWrite() error }); ok {
			_ = cw.CloseWrite()
		} else {
			_ = dst.Close()
		}
		close(done)
	}
	fromWSL, fromLAN := make(chan struct{}), make(chan struct{})
	go flow(lan, wsl, fromWSL)
	go flow(wsl, lan, fromLAN)
	<-fromWSL
	select {
	case <-fromLAN:
	case <-time.After(pipeLinger):
		_ = lan.Close()
		_ = wsl.Close()
		<-fromLAN
	}
}
