package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"sync"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/mcp"
)

// httpAPI は、合言葉を付けて常駐のエンドポイント(MCP)を呼ぶ。
// 常駐を立て直すと合言葉もアドレスの先も変わるので、401 か、つなげなかった（送る前に断られた）ときは、
// reconnect でつなぎ方を取り直して（止まっていれば立て直して）1 度だけやり直す
type httpAPI struct {
	mu        sync.Mutex
	s         *home.Server // まだつながっていなければ nil
	reconnect func() (*home.Server, error)
	opening   *opening // begin が裏で始めたつなぎ（始めていないか、結果を受け取ったら nil）
	// notes は、初めてつながった常駐 s について AI に知らせる文（空の物は知らせない。nil なら無い）
	notes     func(s *home.Server) []string
	untold    []string // notes の答えのうち、AI にまだ添えていない物（初めの答えに添える）
	toldOther bool     // 常駐の版の違いを、AI にもう知らせたか
	// counterpartNote は、相手の OS の常駐 s の版が違うとき、古い方の OS で update するようにという知らせ（当たらなければ空。nil なら見ない）
	counterpartNote func(s *home.Server) string
	versionSeen     *home.Server // 版の違いをもう見た常駐（つなぎ直すまで見直さない）
	// titled は、常駐が見出しで返した作業名を、変わったら書く物（nil なら書かない。newTitleWriter）
	titled *titleWriter
}

// opening は、裏で始めた常駐へのつなぎ。done が閉じたら s と err が決まっている
type opening struct {
	done chan struct{}
	s    *home.Server
	err  error
}

// begin は、常駐へのつなぎ（止まっていれば立てる）を裏で始める。AI のプログラムは MCP の初めの答えを短い間しか待たないので、MCP は常駐を待たずに答え始め、常駐を呼ぶときに待つ
func (a *httpAPI) begin() {
	o := &opening{done: make(chan struct{})}
	a.opening = o
	go func() {
		defer close(o.done)
		o.s, o.err = a.reconnect()
	}()
}

// settle は、裏で始めたつなぎが途中なら、済むのを待つ（古い常駐を止めて立て直す途中でプロセスを終えると、常駐が止まったまま残る）
func (a *httpAPI) settle() {
	if a.opening != nil {
		<-a.opening.done
	}
}

// connect は、まだつながっていなければ、常駐のつなぎ方を得る。裏で始めたつなぎが途中なら、それを待って結果を使う。
// 呼ばれる前に失敗し終えていれば、そのあとで立てるようになったかもしれないので、やり直す
func (a *httpAPI) connect() error {
	if a.s != nil {
		return nil
	}
	if o := a.opening; o != nil {
		waited := !o.finished()
		<-o.done
		a.opening = nil
		if o.err == nil || waited {
			return a.connected(o.s, o.err)
		}
	}
	return a.connected(a.reconnect())
}

// finished は、裏で始めたつなぎが済んだか
func (o *opening) finished() bool {
	select {
	case <-o.done:
		return true
	default:
		return false
	}
}

// connected は、初めてのつなぎの結果 s・err を受け取る
func (a *httpAPI) connected(s *home.Server, err error) error {
	if err != nil {
		return notConnected(err)
	}
	a.s = s
	if a.notes != nil {
		a.untold = a.notes(s)
	}
	return nil
}

// notConnected は、常駐につなげなかった訳 err に、AI が次にする事を足す
func notConnected(err error) error {
	return fmt.Errorf("%w. This conversation stays connected to matomezu: if the tool fails again when you call it again, tell the user why", err)
}

// titleWriter は、常駐が返した作業名を、変わったときだけ、ADE のワークスペースの表示名に書く（書くのは遅いので、1 つの goroutine で、最後に受けた名前だけを順に書く）
type titleWriter struct {
	mu     sync.Mutex
	last   string
	wanted chan string
}

// newTitleWriter は、作業名 name を write で書く titleWriter（write は ADE の事情を抱える関数。renameAdeWorkspace）
func newTitleWriter(write func(name string)) *titleWriter {
	t := &titleWriter{wanted: make(chan string, 1)}
	go func() {
		for name := range t.wanted {
			write(name)
		}
	}()
	return t
}

// saw は、常駐の答えの見出し reply に作業名があり、前に受けた物と違えば、書くよう頼む（前の頼みがまだ書かれていなければ置き換える）
func (t *titleWriter) saw(reply http.Header) {
	if t == nil {
		return
	}
	name, err := url.QueryUnescape(reply.Get(aiwire.WorkTitleHeader))
	if err != nil || name == "" {
		return
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	if name == t.last {
		return
	}
	t.last = name
	select {
	case <-t.wanted:
	default:
	}
	t.wanted <- name
}

func (a *httpAPI) Get(path string, header http.Header) (json.RawMessage, http.Header, error) {
	return a.do(http.MethodGet, path, nil, header)
}

func (a *httpAPI) Post(path string, body any, header http.Header) (json.RawMessage, http.Header, error) {
	if raw, ok := body.(mcp.Bytes); ok {
		h := header.Clone()
		if h == nil {
			h = http.Header{}
		}
		h.Set("Content-Type", "application/octet-stream")
		return a.do(http.MethodPost, path, raw, h)
	}
	b, err := json.Marshal(body)
	if err != nil {
		return nil, nil, err
	}
	return a.do(http.MethodPost, path, b, header)
}

func (a *httpAPI) do(method, path string, body []byte, header http.Header) (json.RawMessage, http.Header, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if path == aiwire.RefusedPath && a.s == nil && (a.opening == nil || !a.opening.finished() || a.opening.err != nil) { // MCP の中で断った知らせのためには、常駐を待たず、立てもしない
		return nil, nil, errors.New("the matomezu server is not connected yet")
	}
	if err := a.connect(); err != nil {
		return nil, nil, err
	}
	out, reply, stale, err := send(a.s, method, path, body, header)
	if stale && path != aiwire.RefusedPath { // MCP の中で断った知らせのためには、常駐を立て直さない
		s, rerr := a.reconnect()
		if rerr != nil {
			return nil, nil, errors.Join(err, notConnected(rerr))
		}
		a.s = s
		out, reply, _, err = send(a.s, method, path, body, header)
	}
	if err == nil {
		a.titled.saw(reply)
	}
	if err == nil && !a.toldOther && a.versionSeen != a.s {
		a.versionSeen = a.s
		if note := a.versionDiffers(); note != "" {
			a.toldOther = true
			reply = withNotice(reply, note)
		}
	}
	if err == nil {
		for _, note := range a.untold {
			if note != "" {
				reply = withNotice(reply, note)
			}
		}
		a.untold = nil
	}
	return out, reply, err
}

// versionDiffers は、つながっている常駐の版の違いを AI に知らせる文（無ければ空）。
// 相手の OS の常駐と違うときは update の案内だけにする（入っている版が古ければ、会話を開き直しても直らない）
func (a *httpAPI) versionDiffers() string {
	if a.counterpartNote != nil {
		if note := a.counterpartNote(a.s); note != "" {
			return note
		}
	}
	return otherVersionNote(a.s.Version)
}

// otherVersionNote は、常駐の版 running がこの matomezu と違うときに AI に 1 度だけ添える文（開発の版どうしは比べない）
func otherVersionNote(running string) string {
	if running == version || running == "" || running == devVersion || version == devVersion {
		return ""
	}
	return fmt.Sprintf("matomezu: the matomezu server is version %s, but the matomezu of this conversation is %s. Tell the user that restarting this conversation uses the new version.", running, version)
}

// withNotice は、常駐が返した知らせ（あれば）の後ろに text を足した呼び出しの結果の見出し
func withNotice(h http.Header, text string) http.Header {
	out := h.Clone()
	if out == nil {
		out = http.Header{}
	}
	if v := out.Get(aiwire.NoticeHeader); v != "" {
		if was, err := url.QueryUnescape(v); err == nil {
			text = was + "\n" + text
		}
	}
	out.Set(aiwire.NoticeHeader, url.QueryEscape(text))
	return out
}

// send は 1 度だけ呼ぶ。stale は、つなぎ方が古いかもしれない（401 か、つなげなかった）とき。
// 送ったあとに答えが来なかったときは、常駐がもう行ったかもしれないので stale にしない。
// 常駐が呼び出しを断っても、見出しを返す（常駐は知らせを見出しに載せてキューから外しているので、捨てると知らせが消える）
func send(s *home.Server, method, path string, body []byte, header http.Header) (out json.RawMessage, reply http.Header, stale bool, err error) {
	res, err := request(s, method, path, body, 60*time.Second, header)
	if err != nil {
		var op *net.OpError
		return nil, nil, errors.As(err, &op) && op.Op == "dial", fmt.Errorf("the matomezu server did not answer: %w", err)
	}
	defer res.Body.Close()
	out, err = io.ReadAll(res.Body)
	if err != nil {
		return nil, nil, false, err
	}
	if res.StatusCode != http.StatusOK {
		return nil, res.Header, res.StatusCode == http.StatusUnauthorized, &mcp.HostError{Method: method, Path: path, Status: res.Status, Code: res.StatusCode, Text: string(bytes.TrimSpace(out))}
	}
	return out, res.Header, false, nil
}

// call は合言葉を付けて常駐の API を本文なしで呼ぶ（答えは 3 秒だけ待つ）
func call(s *home.Server, method, path string) (*http.Response, error) {
	res, err := request(s, method, path, nil, 3*time.Second, nil)
	if err != nil {
		return nil, err
	}
	res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s %s: %s", method, path, res.Status)
	}
	return res, nil
}

// request は合言葉を付けて常駐の API を 1 度呼ぶ（body があれば JSON で送る。答えは timeout だけ待つ）
func request(s *home.Server, method, path string, body []byte, timeout time.Duration, header http.Header) (*http.Response, error) {
	req, err := http.NewRequest(method, s.URL+path, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	for k, v := range header {
		req.Header[k] = v
	}
	identify(req, s)
	if body != nil && req.Header.Get("Content-Type") == "" {
		req.Header.Set("Content-Type", "application/json")
	}
	return (&http.Client{Timeout: timeout}).Do(req)
}

// identify は、常駐 s への頼み req に、合言葉と、この matomezu の版を添える
func identify(req *http.Request, s *home.Server) {
	req.Header.Set("Authorization", "Bearer "+s.Token)
	req.Header.Set(aiwire.VersionHeader, version)
}

// waitFor は合言葉を付けて常駐の API を 1 度呼び、ctx が終わるまで答えを待つ（長く待つ口に使う。終わったら接続を切るので、常駐も待つのをやめる）
func waitFor(ctx context.Context, s *home.Server, method, path string, body []byte) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, method, s.URL+path, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	identify(req, s)
	req.Header.Set("Content-Type", "application/json")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	out, err := io.ReadAll(res.Body)
	if err == nil && res.StatusCode != http.StatusOK {
		err = errors.New(res.Status)
	}
	return out, err
}
