package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/alecthomas/kong"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/process"
)

// watch は SSE の wake の知らせの文だけを 1 行ずつ書き、ほかの知らせ（keep）は書かない
func TestReadWatchPrintsOnlyWakeLines(t *testing.T) {
	in := "event: keep\ndata: {}\n\nevent: wake\ndata: {\"text\":\"matomezu: the user accepted\"}\n\nevent: wake\ndata: {\"text\":\"\"}\n\n"
	var out bytes.Buffer
	p := printDeliverer{out: &out}
	if err := readWatch(strings.NewReader(in), func() bool { return true }, func(w aiwire.WakeOut) { p.deliver(w) }, nil, nil); err != nil {
		t.Fatal(err)
	}
	if out.String() != "matomezu: the user accepted\n" {
		t.Fatalf("out = %q", out.String())
	}
}

// --escaped では、知らせ 1 つを JSON の文字列の 1 行で書く（改行を含む知らせも 1 行）
func TestEscapedPrintsOneJSONLinePerNotice(t *testing.T) {
	var out bytes.Buffer
	printDeliverer{out: &out, escaped: true}.deliver(aiwire.WakeOut{Text: "matomezu from AI \"a\":\n\"x\""})
	if out.String() != `"matomezu from AI \"a\":\n\"x\""`+"\n" {
		t.Fatalf("out = %q", out.String())
	}
}

// 読む側が結果を返す watch は、知らせの番号を添えた 1 行を書き、結果は返さない。書けなければ失敗
func TestReaderAcksPrintsTheIDAndLeavesTheResult(t *testing.T) {
	var out bytes.Buffer
	w := aiwire.WakeOut{Line: 3, ID: "12", Session: "S", Text: "a\n\"b\"", With: []string{"13"}}
	if got := (printDeliverer{out: &out, escaped: true, readerAcks: true}).deliver(w); got != deliverLater {
		t.Fatalf("result = %q", got)
	}
	if out.String() != `{"line":3,"id":"12","text":"a\n\"b\"","with":["13"]}`+"\n" {
		t.Fatalf("out = %q", out.String())
	}
	r, closed := io.Pipe()
	r.Close()
	if got := (printDeliverer{out: closed, readerAcks: true}).deliver(w); got != aiwire.WakeFailed {
		t.Fatalf("result = %q", got)
	}
}

// watch-ack は、番号と結果を常駐に渡し、常駐が居なければ誤り（mod が返し直す）
func TestWatchAckTellsTheServer(t *testing.T) {
	var got string
	if err := watchAck(3, "12", aiwire.WakeFailed, func(body []byte) ([]byte, error) { got = string(body); return nil, nil }); err != nil || got != `{"line":3,"id":"12","result":"failed"}` {
		t.Fatalf("%v %s", err, got)
	}
	if watchAck(3, "12", aiwire.WakeFailed, nil) == nil {
		t.Fatal("no error without a server")
	}
}

// プロセス id のプロセスが居なければ、読むのをやめる。居るプロセス（自分）と、数でない id は居るとみなす
func TestAliveAndReadWatchStops(t *testing.T) {
	if !process.Alive(strconv.Itoa(os.Getpid())) || !process.Alive("x") || process.Alive("999999999") {
		t.Fatal("process.Alive")
	}
	called := false
	if err := readWatch(strings.NewReader("event: wake\ndata: {\"text\":\"a\"}\n\n"), func() bool { return false }, func(aiwire.WakeOut) { called = true }, nil, nil); err != nil || called {
		t.Fatal("read after the host was gone")
	}
}

// 受け取る側の流し方は、名乗った物だけを常駐の口に渡す
func TestWatchQueryCarriesTheLimits(t *testing.T) {
	c := watchCmd{Host: "42", Session: "S", MaxLine: 480, MaxNotice: 2800, Gap: time.Second}
	space := url.QueryEscape(process.Space())
	if got := c.query(); got != "gap=1000&host=42&hostSpace="+space+"&maxLine=480&maxNotice=2800&session=S" {
		t.Fatalf("query = %s", got)
	}
	if got := (&watchCmd{Host: "42"}).query(); got != "host=42&hostSpace="+space+"&session=" {
		t.Fatalf("query = %s", got)
	}
	if got := (&watchCmd{Host: "42", ClearIn: aiwire.ClearInSame, Refresh: []string{aiwire.RefreshClear}}).query(); got != "clearIn=same&host=42&hostSpace="+space+"&refresh=clear&session=" {
		t.Errorf("query with clearing in the same conversation = %s", got)
	}
	if got := (&watchCmd{Host: "42", ReaderAcks: true}).query(); got != "ahead=1&host=42&hostSpace="+space+"&session=" {
		t.Fatalf("query = %s", got)
	}
	if got := (&watchCmd{Host: "42", Escaped: true}).query(); got != "breaks=1&host=42&hostSpace="+space+"&session=" {
		t.Fatalf("query = %s", got)
	}
}

// TestMain は、渡すコマンドの代わりに、このテストの実行ファイル自身を呼ぶ（MATOMEZU_TEST_DELIVER が付いたとき）
func TestMain(m *testing.M) {
	switch os.Getenv("MATOMEZU_TEST_DELIVER") {
	case "each":
		text, _ := io.ReadAll(os.Stdin)
		switch string(text) {
		case "absent":
			os.Exit(deliverAbsentExit)
		case "woken":
			os.Exit(deliverWokenExit)
		case "fail":
			os.Exit(1)
		}
		if os.Getenv("MATOMEZU_SESSION") != "S1" {
			os.Exit(1)
		}
		os.Exit(0)
	case "resident":
		scan := bufio.NewScanner(os.Stdin)
		for scan.Scan() {
			var in struct{ ID, Session, Text string }
			_ = json.Unmarshal(scan.Bytes(), &in)
			result := "delivered"
			if in.Text == "woken" {
				result = "woken"
			}
			if in.Text == "absent" {
				result = "absent"
			} else if in.Session != "S1" {
				result = "failed"
			}
			out, _ := json.Marshal(map[string]string{"id": in.ID, "result": result})
			fmt.Println(string(out))
		}
		os.Exit(0)
	}
	os.Exit(m.Run())
}

// 渡すコマンドは、知らせごとに起動するときも立てたままにするときも、本文とセッション id を受け、終わり方（答え）が結果の名前になる
func TestDeliverCommands(t *testing.T) {
	self, _ := os.Executable()
	for _, mode := range []string{"each", "resident"} {
		t.Setenv("MATOMEZU_TEST_DELIVER", mode)
		c := watchCmd{Deliver: []string{self}, Resident: mode == "resident"}
		d := c.deliverer(io.Discard)
		got := []string{
			d.deliver(aiwire.WakeOut{ID: "1", Session: "S1", Text: "hello"}),
			d.deliver(aiwire.WakeOut{ID: "2", Session: "S1", Text: "absent"}),
			d.deliver(aiwire.WakeOut{ID: "3", Session: "S2", Text: "hello"}),
			d.deliver(aiwire.WakeOut{ID: "4", Session: "S1", Text: "woken"}),
		}
		d.close()
		if strings.Join(got, ",") != "delivered,absent,failed,woken" {
			t.Fatalf("%s: %v", mode, got)
		}
	}
}

// 渡すコマンドは、watch でも mcp でも、コマンドの行の -- のあとから受け、区切りの -- は含めない
func TestDeliverCommandFromTheCommandLine(t *testing.T) {
	var c cli
	p, err := kong.New(&c, cliOptions()...)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := p.Parse([]string{"watch", "--host", "1", "--", "/bin/m", "codex", "deliver"}); err != nil {
		t.Fatal(err)
	}
	if got := deliverCommand(c.Watch.Deliver); strings.Join(got, " ") != "/bin/m codex deliver" {
		t.Fatalf("watch = %q", got)
	}
	if _, err := p.Parse([]string{"mcp", "--", "/bin/m", "codex", "deliver"}); err != nil {
		t.Fatal(err)
	}
	if got := deliverCommand(c.MCP.Deliver); strings.Join(got, " ") != "/bin/m codex deliver" {
		t.Fatalf("mcp = %q", got)
	}
}

// 通り道がつながるたびに、そのとき開いている会話を調べて伝え、確かめられなければ何も伝えない
func TestTellOpened(t *testing.T) {
	var got []aiwire.Opened
	srv := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		var o aiwire.Opened
		_ = json.NewDecoder(r.Body).Decode(&o)
		got = append(got, o)
	}))
	defer srv.Close()
	s := &home.Server{URL: srv.URL + "/"}
	open := []string{"S1"}
	c := &watchCmd{Host: "42", Opened: &openedLook{sessions: func() []string { return open }, waits: []time.Duration{0}, endWithHost: true}}
	c.tellOpened(t.Context(), s)
	if len(got) != 1 || got[0].Host != "42" || !slices.Equal(got[0].Sessions, []string{"S1"}) || !got[0].EndWithHost {
		t.Fatalf("open: %+v", got)
	}
	open = nil
	c.tellOpened(t.Context(), s)
	if len(got) != 1 {
		t.Fatalf("not open: %+v", got)
	}
	open = []string{"S1"}
	c.tellOpened(t.Context(), s)
	if len(got) != 2 {
		t.Fatalf("connected again: %+v", got)
	}
}

// every があれば、伝え終えたあとも調べ続け、開いている会話が変わったときだけ伝える
func TestTellOpenedKeepsLooking(t *testing.T) {
	var got [][]string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var o aiwire.Opened
		_ = json.NewDecoder(r.Body).Decode(&o)
		got = append(got, o.Sessions)
		if len(got) == 3 { // 受け取られなければ、変わらなくても伝え直す
			w.WriteHeader(http.StatusServiceUnavailable)
		}
	}))
	defer srv.Close()
	looks := [][]string{{"S1"}, {"S1"}, {"S1"}, nil, {"S1"}, {"S1", "S2"}, {"S1", "S2"}, {"S1", "S2"}}
	ctx, stop := context.WithCancel(t.Context())
	look := 0
	c := &watchCmd{Host: "42", Opened: &openedLook{waits: []time.Duration{0, 0}, every: time.Millisecond, sessions: func() []string {
		look++
		if look == len(looks) {
			stop()
		}
		return looks[look-1]
	}}}
	c.tellOpened(ctx, &home.Server{URL: srv.URL + "/"})
	if want := [][]string{{"S1"}, {"S1"}, {"S1", "S2"}, {"S1", "S2"}}; !reflect.DeepEqual(got, want) {
		t.Fatalf("told %v, want %v", got, want)
	}
}

// OnSessions・Refresh が設定された watch はクエリに sessions=1・refresh=... を添え、SSE の event: sessions・event: refresh を受け取る
func TestReadWatchDeliversSessionsAndQuery(t *testing.T) {
	space := url.QueryEscape(process.Space())
	c := &watchCmd{Host: "42", OnSessions: func([]string) {}, Refresh: []string{aiwire.RefreshClear}}
	if got := c.query(); got != "host=42&hostSpace="+space+"&refresh=clear&session=&sessions=1" {
		t.Fatalf("query = %s", got)
	}
	in := "event: sessions\ndata: {\"sessions\":[\"s1\",\"s2\"]}\n\nevent: refresh\ndata: {\"session\":\"s1\",\"mode\":\"clear\",\"text\":\"matomezu: refreshed\",\"title\":\"work\"}\n\nevent: wake\ndata: {\"text\":\"hi\"}\n\nevent: sessions\ndata: {\"sessions\":[]}\n\n"
	var wakes []string
	var sessions [][]string
	var refreshes []aiwire.WatchRefresh
	if err := readWatch(strings.NewReader(in), func() bool { return true }, func(w aiwire.WakeOut) {
		wakes = append(wakes, w.Text)
	}, func(list []string) {
		sessions = append(sessions, list)
	}, func(r aiwire.WatchRefresh) {
		refreshes = append(refreshes, r)
	}); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(wakes, []string{"hi"}) {
		t.Fatalf("wakes = %v", wakes)
	}
	if len(sessions) != 2 || !slices.Equal(sessions[0], []string{"s1", "s2"}) || len(sessions[1]) != 0 {
		t.Fatalf("sessions = %v", sessions)
	}
	if len(refreshes) != 1 || refreshes[0].Session != "s1" || refreshes[0].Mode != aiwire.RefreshClear || refreshes[0].Text != "matomezu: refreshed" || refreshes[0].Title != "work" {
		t.Fatalf("refreshes = %+v", refreshes)
	}
}

// 知らせを渡して続けなくてよくなったら、次の行を読まずに終える（あとに続く頼みを、受けたまま捨てない）
func TestReadWatchEndsRightAfterTheLastWake(t *testing.T) {
	in := strings.NewReader("event: wake\ndata: {\"text\":\"hi\"}\n\n")
	more, w := io.Pipe()
	defer w.Close()
	done := false
	ended := make(chan error, 1)
	go func() {
		ended <- readWatch(io.MultiReader(in, more), func() bool { return !done }, func(aiwire.WakeOut) { done = true }, nil, nil)
	}()
	select {
	case err := <-ended:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("waits for the next line")
	}
}

// fixedDeliverer は、いつも同じ結果を答える渡し方
type fixedDeliverer string

func (d fixedDeliverer) deliver(aiwire.WakeOut) string { return string(d) }
func (fixedDeliverer) close()                          {}

// 結果 woken を知らない古い常駐（400 で断る）には、absent を返し直す。知っている常駐には 1 度だけ返す
func TestWatchTellsAnOldServerAbsent(t *testing.T) {
	for _, c := range []struct {
		old  bool
		want string
	}{{true, "woken,absent"}, {false, "woken"}} {
		var got []string
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method == http.MethodGet {
				fmt.Fprint(w, "event: wake\ndata: {\"line\":1,\"id\":\"2\",\"text\":\"a\"}\n\n")
				return
			}
			var ack aiwire.WakeAck
			_ = json.NewDecoder(r.Body).Decode(&ack)
			got = append(got, ack.Result)
			if c.old && ack.Result == aiwire.WakeWoken {
				http.Error(w, "result is delivered, absent, failed or held", http.StatusBadRequest)
			}
		}))
		err := watchOnce(&home.Server{URL: srv.URL + "/"}, "", func() bool { return true }, fixedDeliverer(aiwire.WakeWoken), nil, func(context.Context, *home.Server) {}, nil, nil)
		srv.Close()
		if err != nil || strings.Join(got, ",") != c.want {
			t.Errorf("old %v: %v, %v", c.old, got, err)
		}
	}
}

// 起こす知らせが届かないままだと伝える文は、訳を 1 行に収め、直し方で終える
func TestWakesStoppedText(t *testing.T) {
	if text := wakesStoppedText("a\r\nb", "FIX."); strings.ContainsAny(text, "\r\n") || !strings.Contains(text, "(a b)") || !strings.HasSuffix(text, "FIX.") {
		t.Errorf("text = %q", text)
	}
}
