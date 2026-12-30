package main

import (
	"errors"
	"net"
	"net/http"
	"sync"
	"time"
)

const (
	// shutdownWait は、止まる常駐が、受けた頼みに答え終えるのを待つ長さ
	shutdownWait = 5 * time.Second
	// stopWait は、止めた常駐が居なくなるのを待つ長さ。常駐は shutdownWait のあとに保管庫を閉じるので、それより長くする
	stopWait = 2 * shutdownWait
)

// unsentConns は、つないだだけで、まだ頼みが届いていない接続。
// http.Server の Shutdown は、これを http.Server の中で決まった長さ（5 秒）の間使用中と見なして待つので、止まるときにこちらで閉じる
// （止まり始めた http.Server は、あとから届いた頼みを動かさないので、閉じて失う頼みは無い）
type unsentConns struct {
	mu     sync.Mutex
	open   map[net.Conn]bool
	closed bool // 閉じ始めた。このあとに来た接続はすぐ閉じる
}

// follow は、http.Server の ConnState
func (u *unsentConns) follow(c net.Conn, state http.ConnState) {
	u.mu.Lock()
	defer u.mu.Unlock()
	if state != http.StateNew {
		delete(u.open, c)
		return
	}
	if u.closed {
		c.Close()
		return
	}
	if u.open == nil {
		u.open = map[net.Conn]bool{}
	}
	u.open[c] = true
}

// close は、頼みが届いていない接続を全部閉じる（srv.RegisterOnShutdown に渡す）
func (u *unsentConns) close() {
	u.mu.Lock()
	defer u.mu.Unlock()
	u.closed = true
	for c := range u.open {
		c.Close()
	}
	clear(u.open)
}

// waitStopped は、up が常駐は居ないと答えるまで、wait まで待つ
func waitStopped(wait time.Duration, up func() (bool, error)) error {
	for deadline := time.Now().Add(wait); time.Now().Before(deadline); time.Sleep(100 * time.Millisecond) {
		if still, err := up(); err != nil || !still {
			return err
		}
	}
	return errors.New("the server did not stop")
}
