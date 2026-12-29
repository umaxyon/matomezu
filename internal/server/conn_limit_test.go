package server

import (
	"bufio"
	"context"
	"crypto/tls"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/peer"
)

// fromConn は、相手の番地が at の接続（閉じたかを closed に残す）
type fromConn struct {
	net.Conn
	at     string
	closed bool
}

func (c *fromConn) RemoteAddr() net.Addr {
	a, _ := net.ResolveTCPAddr("tcp", c.at)
	return a
}
func (c *fromConn) Close() error { c.closed = true; return nil }

// givenListener は、並べた接続を順に渡す受け口（無くなれば閉じている）
type givenListener struct{ conns []*fromConn }

func (l *givenListener) Accept() (net.Conn, error) {
	if len(l.conns) == 0 {
		return nil, net.ErrClosed
	}
	c := l.conns[0]
	l.conns = l.conns[1:]
	return c, nil
}
func (*givenListener) Close() error   { return nil }
func (*givenListener) Addr() net.Addr { return &net.TCPAddr{} }

// 番地ごとと全体の上限を超えた接続は、渡さずに閉じる。閉じた接続は 1 回だけ数から外れる。2 つの受け口を同じ connLimit で包めば、合わせて数える
func TestConnLimit(t *testing.T) {
	t.Parallel()
	limit := newConnLimit("the test entrance", 3, 2)
	accept := func(at ...string) (taken []net.Conn, refused int) {
		t.Helper()
		var given []*fromConn
		for _, a := range at {
			given = append(given, &fromConn{at: a})
		}
		ln := limit.wrap(&givenListener{conns: given})
		for {
			c, err := ln.Accept()
			if err != nil {
				break
			}
			taken = append(taken, c)
		}
		for _, c := range given {
			if c.closed {
				refused++
			}
		}
		return taken, refused
	}
	first, refused := accept("10.0.0.1:1", "10.0.0.1:2", "[::ffff:10.0.0.1]:3")
	if len(first) != 2 || refused != 1 {
		t.Fatalf("one address: taken %d, refused %d; want 2, 1", len(first), refused)
	}
	second, refused := accept("10.0.0.2:1", "10.0.0.3:1")
	if len(second) != 1 || refused != 1 {
		t.Fatalf("all: taken %d, refused %d; want 1, 1", len(second), refused)
	}
	// 頼みの済んだ接続があれば、それを閉じて受ける（番地の上限なら、同じ番地の物だけ）
	limit.follow(second[0], http.StateIdle)
	if again, refused := accept("10.0.0.1:4"); len(again) != 0 || refused != 1 {
		t.Fatalf("another address made room: taken %d, refused %d; want 0, 1", len(again), refused)
	}
	limit.follow(first[1], http.StateIdle)
	limit.follow(first[1], http.StateActive)
	limit.follow(first[0], http.StateIdle)
	again, refused := accept("10.0.0.1:5")
	if len(again) != 1 || refused != 0 || !first[0].(*limitedConn).Conn.(*fromConn).closed || first[1].(*limitedConn).Conn.(*fromConn).closed {
		t.Fatalf("a finished connection did not make room: taken %d, refused %d", len(again), refused)
	}
	limit.follow(second[0], http.StateActive)
	first[0].Close() // 場所を空けた物は、閉じても二度は引かない
	again[0].Close()
	again[0].Close()
	if third, refused := accept("10.0.0.3:2", "10.0.0.4:1"); len(third) != 1 || refused != 1 {
		t.Fatalf("after one closed: taken %d, refused %d; want 1, 1", len(third), refused)
	}
}

// openedLANScreen は、開いた LAN の画面の入口の番地と、ビジターの画面 cookie
func openedLANScreen(t *testing.T) (l *lanScreenHost, host, cookie string) {
	t.Helper()
	l = newLANScreenHost(t, nil, 0)
	setHostSettings(t, l.hub, `{"@matomezu/network:lan-screen":true}`)
	s := waitHost(t, l.hub, func(s HostStatus) bool { return s.Screen.Open })
	secret, _ := l.cookies.Redeem(l.cookies.NewCode(), "", Visit{})
	port := strconv.Itoa(s.Screen.Port)
	return l, net.JoinHostPort("127.0.0.1", port), "matomezu-" + port + "=" + secret
}

// LAN の画面の入口は、本文を少しずつ送る頼みと、何も頼まない接続を閉じる。窓への知らせは、どちらの期限を過ぎても切れない
func TestTheLANScreenLimitsReadingNotTheEvents(t *testing.T) {
	serial(t, "入口の期限（パッケージの変数）を縮める")
	readWait, idle := peer.EntranceReadWait, peer.EntranceIdleClose
	peer.EntranceReadWait, peer.EntranceIdleClose = 300*time.Millisecond, 300*time.Millisecond
	cleanup(t, func() { peer.EntranceReadWait, peer.EntranceIdleClose = readWait, idle })
	l, host, cookie := openedLANScreen(t)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	c := &http.Client{Transport: &http.Transport{TLSClientConfig: &tls.Config{InsecureSkipVerify: true}, ForceAttemptHTTP2: true}}
	req, _ := http.NewRequestWithContext(ctx, "GET", "https://"+host+"/api/events", nil)
	req.Header.Set("Cookie", cookie)
	res, err := c.Do(req)
	if err != nil || res.StatusCode != 200 || res.ProtoMajor != 2 {
		t.Fatalf("events = %v %v; want 200 over HTTP/2", res, err)
	}
	defer res.Body.Close()
	events := bufio.NewReader(res.Body)
	if line, _ := events.ReadString('\n'); line != "event: hello\n" {
		t.Fatalf("the first event = %q", line)
	}

	for what, sent := range map[string]string{
		"an unfinished body": "POST /cookie/code HTTP/1.1\r\nHost: " + host + "\r\nOrigin: https://" + host + "\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{",
		"an idle connection": "GET / HTTP/1.1\r\nHost: " + host + "\r\n\r\n",
	} {
		conn, err := tls.Dial("tcp", host, &tls.Config{InsecureSkipVerify: true})
		if err != nil {
			t.Fatal(err)
		}
		_, _ = io.WriteString(conn, sent)
		_ = conn.SetReadDeadline(time.Now().Add(5 * time.Second))
		if _, err := io.Copy(io.Discard, conn); err != nil {
			t.Errorf("%s is not closed: %v", what, err)
		}
		conn.Close()
	}

	time.Sleep(500 * time.Millisecond)
	l.hub.mu.Lock()
	for _, conn := range l.hub.conns {
		l.hub.send(conn, "still-here", nil)
	}
	l.hub.mu.Unlock()
	got := make(chan bool, 1)
	go func() {
		for {
			line, err := events.ReadString('\n')
			if err != nil || line == "event: still-here\n" {
				got <- err == nil
				return
			}
		}
	}()
	select {
	case ok := <-got:
		if !ok {
			t.Fatal("the events were cut")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("no event came")
	}
}

// LAN の画面の入口は、大きすぎる本文を断る。同じ本文でも、手元の画面の入口には効かない
func TestTheLANScreenRefusesALargeBody(t *testing.T) {
	t.Parallel()
	_, host, cookie := openedLANScreen(t)
	body := `{"client":"none","entries":["` + strings.Repeat("a", lanBodyMax) + `"]}`
	headers := map[string]string{"Cookie": cookie, "Content-Type": "application/json", "Origin": "https://" + host}
	large, _, _ := lanDo(t, lanClient(nil), "POST", "https://"+host+"/api/hold", "", body, headers)
	small, _, _ := lanDo(t, lanClient(nil), "POST", "https://"+host+"/api/hold", "", `{"client":"none","entries":[]}`, headers)
	s := newServer(t, nil)
	local, _ := send(t, "POST", s.URL+"/api/hold", body, nil)
	if large == small || local != small {
		t.Errorf("hold: large on the LAN %d, small on the LAN %d, large here %d; want only the first refused for its size", large, small, local)
	}
}

// 1 つのブラウザのビジターの窓は visitorWindowsMax まで。超えた窓には訳を知らせて閉じ、前からの窓は残す。1 つ閉じれば、また 1 つつながる
func TestTooManyVisitorWindowsAreTold(t *testing.T) {
	t.Parallel()
	l, host, cookie := openedLANScreen(t)
	_, secret, _ := strings.Cut(cookie, "=")
	var opened []*conn
	for range visitorWindowsMax {
		opened = append(opened, l.hub.JoinVisitor(hashOf(secret)))
	}
	code, body, _ := lanDo(t, lanClient(nil), "GET", "https://"+host+"/api/events", "", "", map[string]string{"Cookie": cookie})
	if code != 200 || !strings.HasPrefix(body, "event: too-many-windows") || strings.Contains(body, "hello") {
		t.Fatalf("one window too many = %d %q", code, body)
	}
	if other := l.hub.JoinVisitor("another browser"); other == nil {
		t.Error("another browser was refused")
	}
	l.hub.Leave(opened[0])
	if l.hub.JoinVisitor(hashOf(secret)) == nil {
		t.Error("no window can join after one left")
	}
}

// ペアリングしたホストが、上限より多く続けて頼んでも（使い終えた接続は少しの間残る）、断られない
func TestAPairedHostIsNotRefusedForItsFinishedAsks(t *testing.T) {
	t.Parallel()
	_, _, a, b := pairedWorlds(t)
	e, to := a.entrance.Load(), b.entrance.Load()
	to.mu.Lock()
	host, port, conns := to.status.HostID, to.status.Port, to.conns
	to.mu.Unlock()
	conns.mu.Lock()
	conns.each = 5
	conns.mu.Unlock()
	addr := net.JoinHostPort("127.0.0.1", strconv.Itoa(port))
	for i := range 20 {
		res, err := peerClient(e, host).Get("https://" + addr + peer.WorkroomsPath)
		if err != nil {
			t.Fatalf("ask %d: %v", i, err)
		}
		_, _ = io.Copy(io.Discard, res.Body)
		res.Body.Close()
		if res.StatusCode != 200 {
			t.Fatalf("ask %d = %d", i, res.StatusCode)
		}
	}
}
