package server

// ほかのマシンから届く入口（LAN の画面の入口とホストどうしの入口）が、同時に受ける接続の数の上限。
// 超えた新しい接続は、TLS を結ばずに閉じる。つながっている物は切らない

import (
	"fmt"
	"net"
	"net/netip"
	"os"
	"sync"
	"time"
)

// 同時に受ける接続の数の上限（all は入口の全体、each は相手の番地ごと）。
// ホストどうしの入口は、相手が頼むたびに接続を作り、使い終えた物が少しの間残る（peer.ClientIdleClose）ので、多くする
const (
	lanScreenConnsAll  = 256
	lanScreenConnsEach = 32
	peerConnsAll       = 512
	peerConnsEach      = 128
)

// connsRefusedLogGap は、接続を断ったことをログに書く間隔（断るたびに書くと、断られる相手がログを太らせられる）
const connsRefusedLogGap = time.Minute

// connLimit は、1 つの入口がつないでいる接続の数。入口が受け口をいくつ持っても（直の物と WSLプロキシの物）、同じ connLimit で包む
type connLimit struct {
	what      string // ログに書く入口の名前
	all, each int

	mu       sync.Mutex
	open     int
	from     map[string]int // 相手の番地 → つないでいる数
	loggedAt time.Time
}

func newConnLimit(what string, all, each int) *connLimit {
	return &connLimit{what: what, all: all, each: each, from: map[string]int{}}
}

// wrap は、上限を超えた接続を渡さない受け口。ln の接続の RemoteAddr は、元の相手の番地であること
func (l *connLimit) wrap(ln net.Listener) net.Listener { return &limitedListener{ln, l} }

// take は、番地 addr の接続を 1 つ数える。上限に届いていれば数えずに false
func (l *connLimit) take(addr string, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.open >= l.all || l.from[addr] >= l.each {
		if now.Sub(l.loggedAt) >= connsRefusedLogGap {
			l.loggedAt = now
			fmt.Fprintf(os.Stderr, "%s hosts: too many connections to %s (%d open, %d from %s); refusing new ones\n", stamp(), l.what, l.open, l.from[addr], addr)
		}
		return false
	}
	l.open++
	l.from[addr]++
	return true
}

func (l *connLimit) release(addr string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.open--
	if l.from[addr]--; l.from[addr] <= 0 {
		delete(l.from, addr)
	}
}

type limitedListener struct {
	net.Listener
	limit *connLimit
}

func (l *limitedListener) Accept() (net.Conn, error) {
	for {
		c, err := l.Listener.Accept()
		if err != nil {
			return nil, err
		}
		addr := connHost(c)
		if l.limit.take(addr, time.Now()) {
			return &limitedConn{Conn: c, release: sync.OnceFunc(func() { l.limit.release(addr) })}, nil
		}
		_ = c.Close()
	}
}

// limitedConn は、閉じたら数から外れる接続
type limitedConn struct {
	net.Conn
	release func()
}

func (c *limitedConn) Close() error {
	c.release()
	return c.Conn.Close()
}

// connHost は、接続 c の相手の番地（ポートを除く）
func connHost(c net.Conn) string {
	if at, err := netip.ParseAddrPort(c.RemoteAddr().String()); err == nil {
		return at.Addr().Unmap().String()
	}
	return c.RemoteAddr().String()
}
