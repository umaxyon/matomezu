package main

import (
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/home"
)

// fakeServer は合言葉 token のときだけ status で答える常駐。呼ばれた数を数える
func fakeServer(t *testing.T, token string, status int, calls *int) *home.Server {
	t.Helper()
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		*calls++
		if r.Header.Get("Authorization") != "Bearer "+token {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.WriteHeader(status)
		w.Write([]byte(`{"ok":true}`))
	}))
	t.Cleanup(ts.Close)
	return &home.Server{URL: ts.URL + "/", Token: token}
}

// closedServer は、もう誰も待っていないアドレス（立て直す前の常駐）
func closedServer(t *testing.T) *home.Server {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	addr := l.Addr().String()
	l.Close()
	return &home.Server{URL: "http://" + addr + "/", Token: "old"}
}

func TestStaleTokenIsReadAgainOnce(t *testing.T) {
	var calls, reconnects int
	now := fakeServer(t, "new", http.StatusOK, &calls)
	a := &httpAPI{
		s:         &home.Server{URL: now.URL, Token: "old"},
		reconnect: func() (*home.Server, error) { reconnects++; return now, nil },
	}
	out, _, err := a.Post("api/ai/perform", map[string]string{"x": "y"}, nil)
	if err != nil || string(out) != `{"ok":true}` {
		t.Fatalf("got %s, %v", out, err)
	}
	if reconnects != 1 || calls != 2 {
		t.Fatalf("reconnects %d, calls %d", reconnects, calls)
	}
	if _, _, err := a.Get("api/ai/books", nil); err != nil || reconnects != 1 {
		t.Fatalf("the new token is kept: %v, reconnects %d", err, reconnects)
	}
}

func TestStoppedServerIsStartedAgain(t *testing.T) {
	var calls, reconnects int
	now := fakeServer(t, "new", http.StatusOK, &calls)
	a := &httpAPI{
		s:         closedServer(t),
		reconnect: func() (*home.Server, error) { reconnects++; return now, nil },
	}
	if _, _, err := a.Get("api/ai/books", nil); err != nil {
		t.Fatal(err)
	}
	if reconnects != 1 || calls != 1 {
		t.Fatalf("reconnects %d, calls %d", reconnects, calls)
	}
}

func TestRetriesOnlyOnce(t *testing.T) {
	var calls, reconnects int
	s := fakeServer(t, "new", http.StatusOK, &calls)
	wrong := &home.Server{URL: s.URL, Token: "wrong"}
	a := &httpAPI{s: wrong, reconnect: func() (*home.Server, error) { reconnects++; return wrong, nil }}
	if _, _, err := a.Get("api/ai/books", nil); err == nil {
		t.Fatal("still unauthorized after reading again")
	}
	if reconnects != 1 || calls != 2 {
		t.Fatalf("reconnects %d, calls %d", reconnects, calls)
	}
}

func TestOtherFailuresAreNotRetried(t *testing.T) {
	var calls, reconnects int
	s := fakeServer(t, "new", http.StatusInternalServerError, &calls)
	a := &httpAPI{s: s, reconnect: func() (*home.Server, error) { reconnects++; return s, nil }}
	if _, _, err := a.Post("api/ai/perform", nil, nil); err == nil {
		t.Fatal("a 500 is an error")
	}
	if reconnects != 0 || calls != 1 {
		t.Fatalf("reconnects %d, calls %d", reconnects, calls)
	}
}

func TestReconnectFailureIsReported(t *testing.T) {
	a := &httpAPI{
		s:         closedServer(t),
		reconnect: func() (*home.Server, error) { return nil, errors.New("the server did not start") },
	}
	_, _, err := a.Get("api/ai/books", nil)
	if err == nil || !strings.Contains(err.Error(), "the server did not start") {
		t.Fatalf("got %v", err)
	}
}

// 裏のつなぎの途中に呼ばれたら、それを待って使う（2 つ目のつなぎを始めない）
func TestCallWaitsForTheConnectionBegun(t *testing.T) {
	var calls, reconnects int
	s := fakeServer(t, "k", http.StatusOK, &calls)
	ready := make(chan struct{})
	a := &httpAPI{reconnect: func() (*home.Server, error) { reconnects++; <-ready; return s, nil }}
	a.begin()
	if _, _, err := a.Post(aiwire.RefusedPath, nil, nil); err == nil || calls != 0 {
		t.Fatalf("a refused call waited or was sent: %v, calls %d", err, calls)
	}
	got := make(chan error, 1)
	go func() { _, _, err := a.Get("api/ai/books", nil); got <- err }()
	select {
	case err := <-got:
		t.Fatalf("answered before the server: %v", err)
	case <-time.After(50 * time.Millisecond):
	}
	close(ready)
	if err := <-got; err != nil || reconnects != 1 || calls != 1 {
		t.Fatalf("%v, reconnects %d, calls %d", err, reconnects, calls)
	}
}

// 裏のつなぎが失敗しても、途中で待っていた呼び出しにだけ訳を返し、次の呼び出しでつなぎ直す
func TestFailedConnectionIsTriedAgain(t *testing.T) {
	var calls, reconnects int
	s := fakeServer(t, "k", http.StatusOK, &calls)
	down := errors.New("the server stopped while starting: port in use")
	for _, waiting := range []bool{true, false} {
		calls, reconnects = 0, 0
		ready := make(chan struct{})
		a := &httpAPI{reconnect: func() (*home.Server, error) {
			reconnects++
			if reconnects == 1 {
				<-ready
				return nil, down
			}
			return s, nil
		}}
		a.begin()
		opening := a.opening
		if waiting {
			time.AfterFunc(50*time.Millisecond, func() { close(ready) })
			_, _, err := a.Get("api/ai/books", nil)
			if !errors.Is(err, down) || !strings.Contains(err.Error(), "when you call it again") || reconnects != 1 {
				t.Fatalf("got %v, reconnects %d", err, reconnects)
			}
		} else {
			close(ready)
			<-opening.done
		}
		if _, _, err := a.Get("api/ai/books", nil); err != nil || reconnects != 2 || calls != 1 {
			t.Fatalf("waiting %v: %v, reconnects %d, calls %d", waiting, err, reconnects, calls)
		}
	}
}

// 裏のつなぎが済んでいれば、断った知らせを送る。失敗し終えていれば、送るためにつなぎ直さない
func TestRefusedCallUsesTheFinishedConnection(t *testing.T) {
	var calls, reconnects int
	s := fakeServer(t, "k", http.StatusOK, &calls)
	for _, down := range []error{nil, errors.New("down")} {
		calls, reconnects = 0, 0
		a := &httpAPI{reconnect: func() (*home.Server, error) { reconnects++; return s, down }}
		a.begin()
		a.settle()
		_, _, err := a.Post(aiwire.RefusedPath, nil, nil)
		if sent := calls == 1; sent != (down == nil) || (err == nil) != sent || reconnects != 1 {
			t.Fatalf("down %v: %v, calls %d, reconnects %d", down, err, calls, reconnects)
		}
	}
}

// つないだ常駐についての知らせは、つないだときに 1 度だけ見て、初めの答えに添える。そのあとで常駐の版が変われば、それも知らせる
func TestServerNotesAreToldOnce(t *testing.T) {
	was := version
	t.Cleanup(func() { version = was })
	version = "1.1.0"
	var calls, looked int
	s := fakeServer(t, "k", http.StatusOK, &calls)
	s.Version = version
	a := &httpAPI{
		reconnect: func() (*home.Server, error) { return s, nil },
		notes:     func(*home.Server) []string { looked++; return []string{"", "built before the current engine"} },
	}
	for i, want := range []string{"built before the current engine", "", "version 1.2.0", ""} {
		if i == 2 {
			a.s = &home.Server{URL: s.URL, Token: s.Token, Version: "1.2.0"} // 新しい版の常駐につなぎ直した
		}
		_, h, err := a.Get("api/ai/books", nil)
		got, _ := url.QueryUnescape(h.Get(aiwire.NoticeHeader))
		if err != nil || !strings.Contains(got, want) || (want == "") != (got == "") || looked != 1 {
			t.Fatalf("answer %d: %q (%v), looked %d", i, got, err, looked)
		}
	}
}

// 相手の OS の常駐と版が違うときは update の案内だけを 1 度添え、「開き直せば」の案内は添えない。案内が無ければ（入っている版は同じ）、開き直しを案内する
func TestCounterpartVersionIsToldAlone(t *testing.T) {
	was := version
	t.Cleanup(func() { version = was })
	version = "1.1.0"
	var calls int
	s := fakeServer(t, "k", http.StatusOK, &calls)
	s.Version = "1.2.0"
	for _, update := range []string{"run matomezu update on WSL", ""} {
		a := &httpAPI{s: s, counterpartNote: func(*home.Server) string { return update }}
		for i := range 2 {
			_, h, err := a.Get("api/ai/books", nil)
			got, _ := url.QueryUnescape(h.Get(aiwire.NoticeHeader))
			want := update
			if want == "" {
				want = otherVersionNote(s.Version)
			}
			if i == 1 {
				want = ""
			}
			if err != nil || got != want {
				t.Fatalf("update %q, answer %d: %q (%v)", update, i, got, err)
			}
		}
	}
}

// 待つアノテーションは、ブックごとの見出しの下に 1 件 1 行（ページ・種類・id・1 行）で書き、中身の全文は書かない。1 行の無い物は種類と id だけ、ページの無い物は no page。待つ物が無ければ何も書かない

func TestOtherServerVersionIsToldOnce(t *testing.T) {
	was := version
	t.Cleanup(func() { version = was })
	version = "1.1.0"
	var calls int
	s := fakeServer(t, "k", http.StatusOK, &calls)
	s.Version = "1.2.0"
	a := &httpAPI{s: s}
	_, h, err := a.Get("api/ai/books", nil)
	if err != nil {
		t.Fatal(err)
	}
	note, _ := url.QueryUnescape(h.Get(aiwire.NoticeHeader))
	if !strings.Contains(note, "version 1.2.0") || !strings.Contains(note, "is 1.1.0") {
		t.Fatalf("first answer: %q", note)
	}
	if _, h, _ := a.Get("api/ai/books", nil); h.Get(aiwire.NoticeHeader) != "" {
		t.Fatalf("told again: %q", h.Get(aiwire.NoticeHeader))
	}
	s.Version = "1.1.0"
	if _, h, _ := (&httpAPI{s: s}).Get("api/ai/books", nil); h.Get(aiwire.NoticeHeader) != "" {
		t.Fatal("told when the versions are the same")
	}
}

// 常駐は、断った呼び出しの結果にも知らせを載せてキューから外すので、断られてもヘッダを捨てない（捨てると、知らせが誰にも届かずに消える）
func TestRefusedCallKeepsTheNotice(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set(aiwire.NoticeHeader, url.QueryEscape("the user left 1 note(s)"))
		http.Error(w, "not shown to AI", http.StatusBadRequest)
	}))
	t.Cleanup(ts.Close)
	a := &httpAPI{s: &home.Server{URL: ts.URL}, reconnect: func() (*home.Server, error) { return nil, errors.New("not called") }}
	_, reply, err := a.Get("/api/ai/records", nil)
	if err == nil {
		t.Fatal("the refusal is not told as an error")
	}
	if got := reply.Get(aiwire.NoticeHeader); got != url.QueryEscape("the user left 1 note(s)") {
		t.Errorf("notice = %q", got)
	}
}

// 常駐への頼みは、どちらの呼び方でも matomezu の版を名乗る
func TestRequestsTellTheVersion(t *testing.T) {
	var got []string
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got = append(got, r.Header.Get(aiwire.VersionHeader))
	}))
	defer ts.Close()
	s := &home.Server{URL: ts.URL + "/", Token: "t"}
	if _, err := call(s, http.MethodGet, "api/ping"); err != nil {
		t.Fatal(err)
	}
	if _, err := waitFor(t.Context(), s, http.MethodPost, aiwire.PermissionWaitPath, []byte("{}")); err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0] != version || got[1] != version {
		t.Fatalf("versions = %q", got)
	}
}
