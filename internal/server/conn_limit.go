package server

// ほかのマシンから届く入口（LAN の画面の入口とホストどうしの入口）が、同時に受ける接続の数の上限。
// 上限に届いていれば、頼みの済んだ一番古い接続を閉じて場所を空ける。それも無ければ、新しい接続を TLS を結ばずに閉じる（頼みの途中の物は切らない）

import (
	"crypto/tls"
	"fmt"
	"net"
	"net/http"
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

// connLimit は、1 つの入口がつないでいる接続。入口が受け口をいくつ持っても（直の物と WSLプロキシの物）、同じ connLimit で包む
type connLimit struct {
	what      string // ログに書く入口の名前
	all, each int

	mu       sync.Mutex
	open     map[*limitedConn]bool
	from     map[string]int // 相手の番地 → つないでいる数
	loggedAt time.Time
}

func newConnLimit(what string, all, each int) *connLimit {
	return &connLimit{what: what, all: all, each: each, open: map[*limitedConn]bool{}, from: map[string]int{}}
}

// wrap は、上限を超えた接続を渡さない受け口。ln の接続の RemoteAddr は、元の相手の番地であること
func (l *connLimit) wrap(ln net.Listener) net.Listener { return &limitedListener{ln, l} }

// follow は、入口の http.Server の ConnState: 頼みの済んだ接続を覚える
func (l *connLimit) follow(c net.Conn, state http.ConnState) {
	if t, ok := c.(*tls.Conn); ok {
		c = t.NetConn()
	}
	lc, ok := c.(*limitedConn)
	if !ok {
		return
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	lc.idleSince = time.Time{}
	if state == http.StateIdle {
		lc.idleSince = time.Now()
	}
}

// take は、接続 c を数える。上限に届いていれば、頼みの済んだ一番古い接続（番地の上限なら同じ番地の物）を数から外して spare に返す（呼んだ側が閉じる）。
// それも無ければ、数えずに ok が false
func (l *connLimit) take(c *limitedConn, now time.Time) (spare *limitedConn, ok bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	full := l.from[c.addr] >= l.each
	if full || len(l.open) >= l.all {
		for o := range l.open {
			if !o.idleSince.IsZero() && (!full || o.addr == c.addr) && (spare == nil || o.idleSince.Before(spare.idleSince)) {
				spare = o
			}
		}
		if spare == nil {
			if now.Sub(l.loggedAt) >= connsRefusedLogGap {
				l.loggedAt = now
				fmt.Fprintf(os.Stderr, "%s hosts: too many connections to %s (%d open, %d from %s); refusing new ones\n", stamp(), l.what, len(l.open), l.from[c.addr], c.addr)
			}
			return nil, false
		}
		l.releaseLocked(spare)
	}
	l.open[c] = true
	l.from[c.addr]++
	return spare, true
}

// releaseLocked は、接続 c を数から外す（もう外れていれば何もしない。l.mu を持って呼ぶ）
func (l *connLimit) releaseLocked(c *limitedConn) {
	if !l.open[c] {
		return
	}
	delete(l.open, c)
	if l.from[c.addr]--; l.from[c.addr] <= 0 {
		delete(l.from, c.addr)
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
		lc := &limitedConn{Conn: c, limit: l.limit, addr: connHost(c)}
		spare, ok := l.limit.take(lc, time.Now())
		if spare != nil {
			_ = spare.Conn.Close()
		}
		if ok {
			return lc, nil
		}
		_ = c.Close()
	}
}

// limitedConn は、閉じたら数から外れる接続
type limitedConn struct {
	net.Conn
	limit     *connLimit
	addr      string
	idleSince time.Time // 頼みの途中でなくなった時刻（頼みの途中ならゼロ。最初の頼みの前は、HTTP/1 ならゼロ、HTTP/2 ならつながった時刻。limit.mu で守る）
}

func (c *limitedConn) Close() error {
	c.limit.mu.Lock()
	c.limit.releaseLocked(c)
	c.limit.mu.Unlock()
	return c.Conn.Close()
}

// connHost は、接続 c の相手の番地（ポートを除く）
func connHost(c net.Conn) string {
	if at, err := netip.ParseAddrPort(c.RemoteAddr().String()); err == nil {
		return at.Addr().Unmap().String()
	}
	return c.RemoteAddr().String()
}
