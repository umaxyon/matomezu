package peer

import (
	"context"
	"io"
	"net"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// serveCounting は、serve と同じ入口を立て、閉じた接続の数を数える
func serveCounting(t *testing.T, id *Identity, h http.Handler) (url string, closed *atomic.Int32) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	closed = new(atomic.Int32)
	srv := Server(id, h)
	srv.ConnState = func(_ net.Conn, s http.ConnState) {
		if s == http.StateClosed {
			closed.Add(1)
		}
	}
	go srv.ServeTLS(ln, "", "")
	t.Cleanup(func() { srv.Close() })
	return "https://" + ln.Addr().String(), closed
}

func waitConnClosed(t *testing.T, closed *atomic.Int32, what string) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for closed.Load() == 0 {
		if time.Now().After(deadline) {
			t.Fatal(what + ": the connection was not closed")
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func okHandler() http.Handler {
	return Unpinned(Protocol, func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, "ok") })
}

// 頼み元が先に閉じ、入口は閉じ残しを閉じる順になっている
func TestTheAskerClosesBeforeTheEntrance(t *testing.T) {
	if ClientIdleClose <= 0 || EntranceIdleClose <= ClientIdleClose {
		t.Fatalf("ClientIdleClose = %v, EntranceIdleClose = %v", ClientIdleClose, EntranceIdleClose)
	}
}

// Client は、頼みが済んだ接続を、入口が閉じるのを待たずに閉じる
func TestClientClosesItsConnectionAfterTheAsk(t *testing.T) {
	shorten(t, &ClientIdleClose, 100*time.Millisecond)
	shorten(t, &EntranceIdleClose, time.Hour)
	a, b := newIdentity(t), newIdentity(t)
	url, closed := serveCounting(t, a, okHandler())
	if code, body, err := get(t, Client(b, a.HostID, Protocol, 5*time.Second), url+"/"); err != nil || code != 200 || body != "ok" {
		t.Fatalf("ask: %d %q %v", code, body, err)
	}
	waitConnClosed(t, closed, "after the ask")
}

// 入口は、頼み元が閉じない接続も、何も来なければ閉じる
func TestTheEntranceClosesAnIdleConnection(t *testing.T) {
	shorten(t, &ClientIdleClose, time.Hour)
	shorten(t, &EntranceIdleClose, 150*time.Millisecond)
	a, b := newIdentity(t), newIdentity(t)
	url, closed := serveCounting(t, a, okHandler())
	if code, _, err := get(t, Client(b, a.HostID, Protocol, 5*time.Second), url+"/"); err != nil || code != 200 {
		t.Fatalf("ask: %d %v", code, err)
	}
	waitConnClosed(t, closed, "an idle connection")
}

// 入口は、答えるのに閉じるまでの間より長くかかる頼みの途中では閉じない
func TestTheEntranceKeepsAConnectionWhileAnswering(t *testing.T) {
	shorten(t, &ClientIdleClose, time.Hour)
	shorten(t, &EntranceIdleClose, 150*time.Millisecond)
	a, b := newIdentity(t), newIdentity(t)
	url, closed := serveCounting(t, a, Unpinned(Protocol, func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(600 * time.Millisecond)
		io.WriteString(w, "late")
	}))
	if code, body, err := get(t, Client(b, a.HostID, Protocol, 5*time.Second), url+"/"); err != nil || code != 200 || body != "late" {
		t.Fatalf("ask: %d %q %v", code, body, err)
	}
	if n := closed.Load(); n != 0 {
		t.Fatalf("closed %d connections while answering", n)
	}
}

// リバース接続を張る頼みが断られたら、その接続を残さない
func TestARefusedReverseConnectionIsNotLeftOpen(t *testing.T) {
	shorten(t, &EntranceIdleClose, time.Hour)
	a, b := newIdentity(t), newIdentity(t)
	mux := http.NewServeMux()
	mux.Handle("POST "+ReversePath, Unpinned(Protocol, func(w http.ResponseWriter, r *http.Request) { http.Error(w, "no", http.StatusBadRequest) }))
	url, closed := serveCounting(t, a, mux)
	if _, err := DialReverse(context.Background(), b, a.HostID, Protocol, strings.TrimPrefix(url, "https://")); err == nil {
		t.Fatal("a refused reverse connection was taken")
	}
	waitConnClosed(t, closed, "after the refusal")
}

// 入口は、本文を少しずつ送る頼みを読む期限で終える。長く待って答える頼みは、読む期限を過ぎても切らない（本文を読み終えているので）
func TestTheEntranceLimitsReadingNotAnswering(t *testing.T) {
	shorten(t, &EntranceReadWait, 200*time.Millisecond)
	a, b := newIdentity(t), newIdentity(t)
	read := make(chan error, 2)
	url, _ := serveCounting(t, a, Unpinned(Protocol, func(w http.ResponseWriter, r *http.Request) {
		_, err := io.ReadAll(r.Body)
		read <- err
		select {
		case <-r.Context().Done():
		case <-time.After(700 * time.Millisecond):
			io.WriteString(w, "late")
		}
	}))
	c := Client(b, a.HostID, Protocol, 5*time.Second)
	res, err := c.Post(url+"/", "application/json", strings.NewReader("{}"))
	if err != nil {
		t.Fatal(err)
	}
	body, err := io.ReadAll(res.Body)
	res.Body.Close()
	if err != nil || string(body) != "late" || <-read != nil {
		t.Fatalf("a long answer = %q %v", body, err)
	}
	slow, stop := io.Pipe()
	defer stop.Close()
	go func() { _, _ = stop.Write([]byte("{")) }()
	go func() {
		if res, err := c.Post(url+"/", "application/json", slow); err == nil {
			res.Body.Close()
		}
	}()
	select {
	case err := <-read:
		if err == nil {
			t.Fatal("an unfinished body was read as finished")
		}
	case <-time.After(3 * time.Second):
		t.Fatal("the entrance goes on waiting for the body")
	}
}
