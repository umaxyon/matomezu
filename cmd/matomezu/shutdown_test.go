package main

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"testing"
	"time"
)

// serveForShutdown は、handler で答えるサーバーを立てる。seen には、接続が届くたびに 1 つ入る
func serveForShutdown(t *testing.T, handler http.HandlerFunc) (srv *http.Server, addr string, seen chan struct{}) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	unsent := &unsentConns{}
	seen = make(chan struct{}, 8)
	srv = &http.Server{Handler: handler, ConnState: func(c net.Conn, s http.ConnState) {
		unsent.follow(c, s)
		if s == http.StateNew {
			seen <- struct{}{}
		}
	}}
	srv.RegisterOnShutdown(unsent.close)
	go srv.Serve(ln)
	t.Cleanup(func() { srv.Close() })
	return srv, ln.Addr().String(), seen
}

func shutdownWithin(srv *http.Server, wait time.Duration) error {
	ctx, cancel := context.WithTimeout(context.Background(), wait)
	defer cancel()
	return srv.Shutdown(ctx)
}

// 何も送らない接続が残っていても、期限を待たずに止まる
func TestShutdownClosesConnectionsThatSentNothing(t *testing.T) {
	t.Parallel()
	srv, addr, seen := serveForShutdown(t, func(http.ResponseWriter, *http.Request) {})
	c, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	<-seen
	start := time.Now()
	if err := shutdownWithin(srv, shutdownWait); err != nil {
		t.Fatal(err)
	}
	if took := time.Since(start); took > shutdownWait/2 {
		t.Errorf("took %s", took)
	}
}

// 答えている途中の頼みは、接続を閉じずに待つ。期限までに終わらなければ、止まれなかったと返す
func TestShutdownWaitsForARunningRequest(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name string
		wait time.Duration
		want error
	}{
		{"finishes", shutdownWait, nil},
		{"does not finish", 100 * time.Millisecond, context.DeadlineExceeded},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			running := make(chan struct{})
			release := make(chan struct{})
			srv, addr, _ := serveForShutdown(t, func(w http.ResponseWriter, _ *http.Request) {
				close(running)
				<-release
				io.WriteString(w, "done")
			})
			answer := make(chan string, 1)
			go func() {
				r, err := http.Get("http://" + addr)
				if err != nil {
					answer <- err.Error()
					return
				}
				defer r.Body.Close()
				b, _ := io.ReadAll(r.Body)
				answer <- string(b)
			}()
			<-running
			if c.want == nil {
				time.AfterFunc(300*time.Millisecond, func() { close(release) })
			} else {
				defer close(release)
			}
			if err := shutdownWithin(srv, c.wait); !errors.Is(err, c.want) {
				t.Fatalf("err = %v, want %v", err, c.want)
			}
			if c.want == nil {
				if got := <-answer; got != "done" {
					t.Errorf("answer %q", got)
				}
			}
		})
	}
}

// 止める側は、常駐が頼みを待つ期限より長く待つ。居なくなれば成功、待っても居れば止まらなかったと返す
func TestWaitStopped(t *testing.T) {
	t.Parallel()
	if stopWait <= shutdownWait {
		t.Errorf("stopWait %s is not longer than shutdownWait %s", stopWait, shutdownWait)
	}
	calls := 0
	if err := waitStopped(shutdownWait, func() (bool, error) { calls++; return calls < 3, nil }); err != nil {
		t.Error(err)
	}
	if err := waitStopped(150*time.Millisecond, func() (bool, error) { return true, nil }); err == nil {
		t.Error("a server that stays is told as stopped")
	}
}
