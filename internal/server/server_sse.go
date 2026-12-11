package server

// 窓への知らせ（SSE）: 窓の知らせの口と、SSE の送り・つなぎ続けの合図。口の一覧は server.go

import (
	"context"
	"fmt"
	"net/http"
	"time"
)

func (o Options) events(w http.ResponseWriter, r *http.Request) {
	owner := hashOf(cookieSecret(r))
	var c *conn
	if roleOf(r) == CookieRoleVisitor {
		c = o.Hub.JoinVisitor(owner)
	} else {
		c = o.Hub.Join(owner).conn
	}
	defer o.Hub.Leave(c)
	// 画面 cookie を取り消したら、その鍵でつないでいる知らせを切る（ブラウザはつなぎ直して断られ、開き方の案内になる）
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	go func() {
		select {
		case <-o.Cookies.Revoked(cookieSecret(r)):
			cancel()
		case <-ctx.Done():
		}
	}()
	o.stream(w, r.WithContext(ctx), c.ch)
}

// stream は、知らせの通り道 ch を SSE で書き出す（間が空けば keep を送る）。ch が閉じるか、頼んだ側が切れたら終える
func (o Options) stream(w http.ResponseWriter, r *http.Request, ch <-chan event) {
	out, ok := openSSE(w)
	if !ok {
		return
	}
	tick := o.keepTicker()
	defer tick.Stop()
	for {
		select {
		case ev, ok := <-ch:
			if !ok {
				return
			}
			if out.send(ev.name, ev.data) != nil {
				return
			}
		case <-tick.C:
			if out.keep() != nil {
				return
			}
		case <-r.Context().Done():
			return
		}
	}
}

// sse は、SSE で書き出す返事（openSSE で開く）
type sse struct {
	w       http.ResponseWriter
	flusher http.Flusher
}

// openSSE は、返事を SSE にして、つながったことを最初の知らせを待たずに返す。書き出せない返事なら断って ok が false
func openSSE(w http.ResponseWriter) (out sse, ok bool) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming is not supported", http.StatusInternalServerError)
		return sse{}, false
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.WriteHeader(http.StatusOK)
	flusher.Flush()
	return sse{w, flusher}, true
}

// send は、知らせ name を本文 data で書き出す（書けなければ、頼んだ側が切れた）
func (s sse) send(name string, data []byte) error {
	if _, err := fmt.Fprintf(s.w, "event: %s\ndata: %s\n\n", name, data); err != nil {
		return err
	}
	s.flusher.Flush()
	return nil
}

// keep は、間が空いたときの知らせを書き出す
func (s sse) keep() error {
	return s.send("keep", []byte("{}"))
}

// keepTicker は、keep を送る間隔の時計（Options.Keep。0 なら keepAlive）
func (o Options) keepTicker() *time.Ticker {
	every := o.Keep
	if every == 0 {
		every = keepAlive
	}
	return time.NewTicker(every)
}
