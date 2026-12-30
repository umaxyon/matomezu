package ptyrun

import (
	"bytes"
	"context"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/privatefile"
)

// lockedBuffer は、matomezu run が疑似端末に書いたバイトを受ける
type lockedBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *lockedBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *lockedBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

func serveHost(t *testing.T, wait time.Duration) (*runner, *lockedBuffer, string) {
	return serveHostWith(t, wait, Options{})
}

func serveHostWith(t *testing.T, wait time.Duration, opts Options) (*runner, *lockedBuffer, string) {
	t.Helper()
	socket := filepath.Join(t.TempDir(), "s")
	ln, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	out := &lockedBuffer{}
	h := &runner{ptmx: out, wait: wait, startWait: 300 * time.Millisecond, busyWait: 300 * time.Millisecond, opts: opts}
	go h.serve(ln)
	return h, out, socket
}

// ほかのテストが、動いているプロセスとして起動する物
func TestSleepingProcess(t *testing.T) {
	if os.Getenv("PTYRUN_TEST_SLEEP") != "" {
		time.Sleep(10 * time.Second)
	}
}

// 入力を待っている会話には、括弧付きの貼り付けと Enter を書く。文の中の ESC・制御文字はキーとして効かないよう除き、打ったあとは次の頼みを重ねない
func TestTypeThroughSocket(t *testing.T) {
	h, out, socket := serveHost(t, 5*time.Second)
	ctx := context.Background()
	if err := Notify(ctx, socket, EventIdle, "s1", "", ""); err != nil {
		t.Fatal(err)
	}
	go turnAfterEnter(t, out, socket, "s1")
	got, err := Type(ctx, socket, "s1", "hello\r\nworld\x1b[201~\x03\x1b[A\tend")
	if err != nil || got != Delivered {
		t.Fatalf("idle: %s %v, want delivered", got, err)
	}
	if want := "\x1b[200~hello\nworld[201~[A\tend\x1b[201~\r"; out.String() != want {
		t.Errorf("typed %q, want %q", out.String(), want)
	}
	h.mu.Lock()
	phase := h.gate.Phase
	h.mu.Unlock()
	if phase != PhaseBusy {
		t.Errorf("phase after typing %q, want busy", phase)
	}
}

// turnAfterEnter は、matomezu run が Enter を書いたら、話しかけのフックの知らせ（セッション session）を送る（AI のプログラムが文を受けてターンを始めたように）
func turnAfterEnter(t *testing.T, out *lockedBuffer, socket, session string) {
	for end := time.Now().Add(5 * time.Second); time.Now().Before(end); time.Sleep(10 * time.Millisecond) {
		if strings.HasSuffix(out.String(), "\r") {
			if err := Notify(context.Background(), socket, EventTurn, session, "", ""); err != nil {
				t.Error(err)
			}
			return
		}
	}
	t.Error("no Enter was typed")
}

// 打って送っても話しかけのフックが来なければ（フックの来ない選ぶ画面が文を捨てたように）unstarted と答え、打ち直さない。
// ターンが動いていると見たままにし、次の頼みはターンの終わりのフックまで打たない
func TestTypeUnstarted(t *testing.T) {
	_, out, socket := serveHost(t, 300*time.Millisecond)
	ctx := context.Background()
	if err := Notify(ctx, socket, EventIdle, "s1", "", ""); err != nil {
		t.Fatal(err)
	}
	if got, err := Type(ctx, socket, "s1", "x"); err != nil || got != Unstarted {
		t.Fatalf("no turn hook: %s %v, want unstarted", got, err)
	}
	typed := out.String()
	if want := "\x1b[200~x\x1b[201~\r"; typed != want {
		t.Errorf("typed %q, want %q", typed, want)
	}
	if got, err := Type(ctx, socket, "s1", "y"); err != nil || got != Held {
		t.Errorf("after unstarted: %s %v, want held", got, err)
	}
	if out.String() != typed {
		t.Errorf("typed again %q", strings.TrimPrefix(out.String(), typed))
	}
}

// 打てなければ held と答え、何も書かない。ターンが動いているとき（許可を求めている間も）は、ほかの待ちより短く諦める
func TestTypeHeld(t *testing.T) {
	for _, c := range []struct {
		name   string
		events []Event
		keys   string
		least  time.Duration
		most   time.Duration
	}{
		{"busy", []Event{EventTurn}, "", 300 * time.Millisecond, 1200 * time.Millisecond},
		{"asking", []Event{EventTurn, EventAsk}, "", 300 * time.Millisecond, 1200 * time.Millisecond},
		{"draft", []Event{EventIdle}, "abc", 2 * time.Second, 10 * time.Second},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			h, out, socket := serveHost(t, 2*time.Second)
			ctx := context.Background()
			for _, e := range c.events {
				if err := Notify(ctx, socket, e, "s1", "", ""); err != nil {
					t.Fatal(err)
				}
			}
			if c.keys != "" {
				h.mu.Lock()
				h.gate.Keys([]byte(c.keys), time.Now())
				h.mu.Unlock()
			}
			from := time.Now()
			got, err := Type(ctx, socket, "s1", "x")
			if took := time.Since(from); err != nil || got != Held || took < c.least || took > c.most {
				t.Errorf("%s %v after %v, want held after %v to %v", got, err, took, c.least, c.most)
			}
			if out.String() != "" {
				t.Errorf("typed %q", out.String())
			}
		})
	}
}

// 諦める前にターンが終われば打つ（常駐が流した知らせは、ターンの終わりのフックより先に届く）
func TestTypeWhenTheTurnEndsSoon(t *testing.T) {
	h, out, socket := serveHost(t, 5*time.Second)
	h.busyWait = 3 * time.Second
	ctx := context.Background()
	if err := Notify(ctx, socket, EventTurn, "s1", "", ""); err != nil {
		t.Fatal(err)
	}
	time.AfterFunc(400*time.Millisecond, func() { _ = Notify(ctx, socket, EventIdle, "s1", "", "") })
	go turnAfterEnter(t, out, socket, "s1")
	if got, err := Type(ctx, socket, "s1", "x"); err != nil || got != Delivered {
		t.Errorf("%s %v, want delivered", got, err)
	}
}

// フックの知らせは使う側に回り、Hello はできる事を答える。会話を空にしてから打つ頼みは、すぐ受けて、空にするコマンドと文を順に打つ。
// 空にした会話に文を打ったあとは、新しい会話のフックが来るまで、前の会話あての頼みを打たない
func TestTypeAfterClear(t *testing.T) {
	var noted []string
	var mu sync.Mutex
	opts := Options{Watches: true, Noted: func(e Event, session, host string) {
		mu.Lock()
		defer mu.Unlock()
		noted = append(noted, string(e)+" "+session+" "+host)
	}}
	h, out, socket := serveHostWith(t, 2*time.Second, opts)
	ctx := context.Background()
	if err := Notify(ctx, socket, EventIdle, "s1", "", "77"); err != nil {
		t.Fatal(err)
	}
	mu.Lock()
	if len(noted) != 1 || noted[0] != "idle s1 77" {
		t.Errorf("noted %q", noted)
	}
	mu.Unlock()
	if got, err := Hello(ctx, socket); err != nil || !slices.Equal(got.Can, []Can{CanClear, CanCompact, CanWatch}) || got.Pending || got.Session != "s1" {
		t.Errorf("hello: %+v %v", got, err)
	}
	if err := Notify(ctx, socket, EventOther, "s1", "t1", ""); err != nil {
		t.Fatal(err)
	}
	if TurnMissed(ctx, socket, "t1") || !TurnMissed(ctx, socket, "t2") || TurnMissed(ctx, socket+".gone", "t2") {
		t.Error("TurnMissed, want true only for a turn whose hooks matomezu run did not hear")
	}
	if err := TypeAfterClear(ctx, socket, "s1", Clear{Command{Line: "/clear", Wait: 50 * time.Millisecond}}, "go on", 0); err != nil {
		t.Fatal(err)
	}
	want := "\x1b[200~/clear\x1b[201~\r\x1b[200~go on\x1b[201~\r"
	deadline := time.Now().Add(2 * time.Second)
	for out.String() != want && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if out.String() != want {
		t.Fatalf("typed %q, want %q", out.String(), want)
	}
	h.mu.Lock()
	phase, session := h.gate.Phase, h.gate.Session
	h.mu.Unlock()
	if phase != PhaseBusy || session != "" {
		t.Errorf("after: phase %q session %q, want busy and no session", phase, session)
	}
	h.mu.Lock()
	h.gate.Phase = PhaseIdle
	h.mu.Unlock()
	if got, err := Type(ctx, socket, "s1", "x"); err != nil || got != Held {
		t.Errorf("old conversation after clear: %s %v, want held", got, err)
	}
}

// matomezu run のソケットは、親たちのうち近い物から探す。自分の物でないフォルダ・ソケットでないファイル・つながらないソケットは使わない
func TestFindSocket(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "run")
	if err := privatefile.MakeDir(dir); err != nil {
		t.Fatal(err)
	}
	ln, err := net.Listen("unix", SocketPath(dir, 30))
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	if err := os.WriteFile(SocketPath(dir, 40), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	stale, err := net.Listen("unix", SocketPath(dir, 50))
	if err != nil {
		t.Fatal(err)
	}
	stale.(*net.UnixListener).SetUnlinkOnClose(false)
	stale.Close()
	ancestors := func(pids ...int) func() []int { return func() []int { return pids } }
	if got := FindSocket(dir, ancestors(50, 40, 30, 20)); got != SocketPath(dir, 30) {
		t.Errorf("FindSocket = %q, want the socket of 30", got)
	}
	if got := FindSocket(dir, ancestors(40, 20)); got != "" {
		t.Errorf("FindSocket = %q, want none", got)
	}
	if got := FindSocket(filepath.Join(dir, "missing"), func() []int { t.Error("walked the ancestors without the folder"); return nil }); got != "" {
		t.Errorf("FindSocket without the folder = %q", got)
	}
	openToOthers(t, dir)
	if got := FindSocket(dir, ancestors(30)); got != "" {
		t.Errorf("FindSocket in a folder others can read = %q, want none", got)
	}
}

// 会話を空にしてから打つ頼みは、下書きがある間、待ちの上限を過ぎても捨てずに待ち、下書きが消えたら打つ。次の頼みが来たら、前の頼みは降りる
func TestTypeAfterClearWaitsForDraft(t *testing.T) {
	h, out, socket := serveHost(t, 100*time.Millisecond)
	ctx := context.Background()
	if err := Notify(ctx, socket, EventIdle, "s1", "", ""); err != nil {
		t.Fatal(err)
	}
	h.mu.Lock()
	h.gate.Keys([]byte("ab"), time.Now().Add(-time.Minute))
	h.mu.Unlock()
	if err := TypeAfterClear(ctx, socket, "s1", Clear{Command{Line: "/clear", Wait: 10 * time.Millisecond}}, "first", 0); err != nil {
		t.Fatal(err)
	}
	if err := TypeAfterClear(ctx, socket, "s1", Clear{Command{Line: "/clear", Wait: 10 * time.Millisecond}}, "second", 0); err != nil {
		t.Fatal(err)
	}
	time.Sleep(500 * time.Millisecond) // 待ちの上限（100ms）を過ぎても
	if out.String() != "" {
		t.Fatalf("typed %q over a draft", out.String())
	}
	if got, err := Hello(ctx, socket); err != nil || !got.Pending {
		t.Errorf("hello while waiting: %+v %v, want clearing", got, err)
	}
	h.mu.Lock()
	h.gate.Keys([]byte("\x03"), time.Now().Add(-time.Minute))
	h.mu.Unlock()
	want := "\x1b[200~/clear\x1b[201~\r\x1b[200~second\x1b[201~\r"
	deadline := time.Now().Add(3 * time.Second)
	for out.String() != want && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	time.Sleep(300 * time.Millisecond) // 降りた頼みが遅れて打たないか
	if out.String() != want {
		t.Fatalf("typed %q, want %q", out.String(), want)
	}
	if got, err := Hello(ctx, socket); err != nil || got.Pending {
		t.Errorf("hello after typing: %+v %v, want not clearing", got, err)
	}
}

// 会話を空にしてから空にしたあとの文を打つまでの間に来た、ほかの頼みの文は、空にしたあとの文のあとに打つ
func TestTypeAfterClearComesFirst(t *testing.T) {
	_, out, socket := serveHost(t, 3*time.Second)
	ctx := context.Background()
	if err := Notify(ctx, socket, EventIdle, "s1", "", ""); err != nil {
		t.Fatal(err)
	}
	if err := TypeAfterClear(ctx, socket, "s1", Clear{Command{Line: "/clear", Wait: 500 * time.Millisecond}}, "handoff", 0); err != nil {
		t.Fatal(err)
	}
	clear := "\x1b[200~/clear\x1b[201~\r"
	deadline := time.Now().Add(3 * time.Second)
	for out.String() != clear && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if out.String() != clear {
		t.Fatalf("typed %q, want %q", out.String(), clear)
	}
	// 空にしたあとの文でターンが始まるので、ほかの頼みはそのあとも待つ
	if _, err := Type(ctx, socket, "s1", "wake"); err != nil {
		t.Fatal(err)
	}
	want := clear + "\x1b[200~handoff\x1b[201~\r"
	if out.String() != want {
		t.Errorf("typed %q, want %q", out.String(), want)
	}
}

// 会話を空にするのは、頼んだプロセス（ターンの終わりのフック）が終わってから
func TestTypeAfterClearWaitsForTheAsker(t *testing.T) {
	_, out, socket := serveHost(t, 3*time.Second)
	ctx := context.Background()
	if err := Notify(ctx, socket, EventIdle, "s1", "", ""); err != nil {
		t.Fatal(err)
	}
	asker := exec.Command(os.Args[0], "-test.run=^TestSleepingProcess$")
	asker.Env = append(os.Environ(), "PTYRUN_TEST_SLEEP=1")
	if err := asker.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = asker.Process.Kill() }()
	if err := TypeAfterClear(ctx, socket, "s1", Clear{Command{Line: "/clear", Wait: 10 * time.Millisecond}}, "handoff", asker.Process.Pid); err != nil {
		t.Fatal(err)
	}
	time.Sleep(500 * time.Millisecond)
	if out.String() != "" {
		t.Fatalf("typed %q while the asker ran", out.String())
	}
	_ = asker.Process.Kill()
	_ = asker.Wait()
	want := "\x1b[200~/clear\x1b[201~\r\x1b[200~handoff\x1b[201~\r"
	deadline := time.Now().Add(3 * time.Second)
	for out.String() != want && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if out.String() != want {
		t.Errorf("typed %q, want %q", out.String(), want)
	}
}

// 許可を求めた端末の知らせを読んだら、そのあとの答えのキーを下書きに数えず、ターンが終わったら打てる。知らせは、フォーカスがあれば利用者の端末に書かない
func TestOutputNotices(t *testing.T) {
	h := &runner{opts: Options{Notice: func(body string) Event {
		if body == "Approval requested: ls" {
			return EventAsk
		}
		return EventOther
	}}}
	h.gate.Note(EventTurn, "s")
	from, to := io.Pipe()
	var screen lockedBuffer
	done := make(chan struct{})
	go func() {
		h.output(from, &screen)
		close(done)
	}()
	_, _ = to.Write([]byte("a\x1b]9;Approval requested: ls\x07b"))
	_, _ = to.Write([]byte("c\x1b]9;"))
	_ = to.Close()
	<-done
	if got := screen.String(); got != "abc\x1b]9;" {
		t.Errorf("screen %q", got)
	}
	h.gate.Keys([]byte("3"), time.Unix(1000, 0))
	h.gate.Note(EventIdle, "s")
	if got := h.gate.Check("s", time.Unix(1000, 0).Add(Quiet)); got != VerdictType {
		t.Errorf("after the answer: %v", got)
	}
}

// refusingCLI は、会話を空にするコマンドが貼り付けられたら、始めの refuse 回は断りの文を出力に書く、AI のプログラムの代わり
type refusingCLI struct {
	typed  lockedBuffer
	output io.Writer
	mu     sync.Mutex
	refuse int
}

func (c *refusingCLI) Write(p []byte) (int, error) {
	if bytes.Contains(p, []byte("/clear")) {
		c.mu.Lock()
		refuse := c.refuse > 0
		c.refuse--
		c.mu.Unlock()
		if refuse {
			go c.output.Write([]byte("\x1b[31m\xe2\x96\xa0 '/clear' is disabled\x1b[0m while a task\r\n is in progress.\x1b[0m"))
		}
	}
	return c.typed.Write(p)
}

// 会話を空にするコマンドが断られたら（AI のプログラムがまだターンの中なら）打ち直し、断られ続けたら文を打たずに降りる
func TestTypeAfterClearRefused(t *testing.T) {
	clear := "\x1b[200~/clear\x1b[201~\r"
	for _, c := range []struct {
		name   string
		refuse int
		want   string
	}{
		{"refused once", 1, clear + clear + "\x1b[200~go on\x1b[201~\r"},
		{"refused always", refusedTries, strings.Repeat(clear, refusedTries)},
	} {
		t.Run(c.name, func(t *testing.T) {
			r, w := io.Pipe()
			t.Cleanup(func() { w.Close() })
			cli := &refusingCLI{output: w, refuse: c.refuse}
			h, _, socket := serveHost(t, time.Second)
			h.ptmx = cli
			go h.output(r, io.Discard)
			ctx := context.Background()
			if err := Notify(ctx, socket, EventIdle, "s1", "", ""); err != nil {
				t.Fatal(err)
			}
			if err := TypeAfterClear(ctx, socket, "s1", Clear{Command{Line: "/clear", Refused: "is disabled while a task is in progress", Wait: 100 * time.Millisecond}}, "go on", 0); err != nil {
				t.Fatal(err)
			}
			deadline := time.Now().Add(5 * time.Second)
			for time.Now().Before(deadline) {
				if got, err := Hello(ctx, socket); err == nil && !got.Pending {
					break
				}
				time.Sleep(20 * time.Millisecond)
			}
			if got := cli.typed.String(); got != c.want {
				t.Errorf("typed %q, want %q", got, c.want)
			}
			if got, err := Hello(ctx, socket); err != nil || got.Pending {
				t.Errorf("hello after: %+v %v, want not clearing", got, err)
			}
		})
	}
}

// 会話のコンパクトの頼みは、すぐ受けて、コマンドだけを打つ（文は打たない）。済んだ知らせ（EventCompacted）が来るまでは、頼みを待っていると答え、ほかの文を打たない。
// 済んだら、同じ会話への文を打つ。知らせが来なくても、ターンが始まるか上限を過ぎれば待つのをやめる
func TestTypeCompact(t *testing.T) {
	h, out, socket := serveHostWith(t, 300*time.Millisecond, Options{})
	ctx := context.Background()
	if err := Notify(ctx, socket, EventIdle, "s1", "", ""); err != nil {
		t.Fatal(err)
	}
	if err := TypeCompact(ctx, socket, "s1", Compact{Command: Command{Line: "/compact", Wait: 50 * time.Millisecond}, Most: time.Minute}, 0); err != nil {
		t.Fatal(err)
	}
	want := "\x1b[200~/compact\x1b[201~\r"
	deadline := time.Now().Add(2 * time.Second)
	for out.String() != want && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if out.String() != want {
		t.Fatalf("typed %q, want %q", out.String(), want)
	}
	for _, when := range []string{"just typed", "after the wait"} {
		h.mu.Lock()
		compacting := h.gate.Compacting
		h.mu.Unlock()
		if !compacting {
			t.Errorf("%s: the gate does not know it is compacting", when)
		}
		time.Sleep(100 * time.Millisecond)
	}
	if got, err := Hello(ctx, socket); err != nil || !got.Pending {
		t.Errorf("while compacting: %+v %v, want clearing", got, err)
	}
	if got, err := Type(ctx, socket, "s1", "x"); err != nil || got != Held {
		t.Errorf("while compacting: %s %v, want held", got, err)
	}
	if err := Notify(ctx, socket, EventCompacted, "s1", "", ""); err != nil {
		t.Fatal(err)
	}
	deadline = time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if got, _ := Hello(ctx, socket); !got.Pending {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	h.mu.Lock()
	session, compacting := h.gate.Session, h.gate.Compacting
	h.mu.Unlock()
	if session != "s1" || compacting {
		t.Errorf("after: session %q compacting %v, want s1 (compacting keeps the conversation) and no", session, compacting)
	}
	if got, err := Type(ctx, socket, "s1", "x"); err != nil || got == Held {
		t.Errorf("after compacted: %s %v, want typed", got, err)
	}

	// 済んだ知らせが来なくても、ターンが始まれば待つのをやめる
	_, _, socket3 := serveHostWith(t, 300*time.Millisecond, Options{})
	if err := Notify(ctx, socket3, EventIdle, "s1", "", ""); err != nil {
		t.Fatal(err)
	}
	if err := TypeCompact(ctx, socket3, "s1", Compact{Command: Command{Line: "/compact", Wait: 50 * time.Millisecond}, Most: time.Minute}, 0); err != nil {
		t.Fatal(err)
	}
	time.Sleep(200 * time.Millisecond)
	if err := Notify(ctx, socket3, EventTurn, "s1", "", ""); err != nil {
		t.Fatal(err)
	}
	deadline = time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if got, _ := Hello(ctx, socket3); !got.Pending {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if got, _ := Hello(ctx, socket3); got.Pending {
		t.Error("still waiting for the compaction after a turn started")
	}

	// 済んだ知らせが来なければ、上限で待つのをやめる
	_, _, socket2 := serveHostWith(t, 300*time.Millisecond, Options{})
	if err := Notify(ctx, socket2, EventIdle, "s1", "", ""); err != nil {
		t.Fatal(err)
	}
	if err := TypeCompact(ctx, socket2, "s1", Compact{Command: Command{Line: "/compact", Wait: 50 * time.Millisecond}, Most: 200 * time.Millisecond}, 0); err != nil {
		t.Fatal(err)
	}
	deadline = time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if got, _ := Hello(ctx, socket2); !got.Pending {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Error("still waiting for the compaction after its most")
}

// opts.PromptShown があると、出力を画面の写しに書き、写しから読んだ CLIプロンプトの様子を gate に覚えさせる（出力はそのまま書く）
func TestOutputScreen(t *testing.T) {
	h := &runner{opts: Options{PromptShown: func(rows []string) bool {
		return slices.Contains(rows, "ready")
	}}}
	h.screen = newScreen(20, 5)
	defer h.screen.close()
	h.gate.Screen = ScreenOther
	from, to := io.Pipe()
	var screen lockedBuffer
	done := make(chan struct{})
	go func() {
		h.output(from, &screen)
		close(done)
	}()
	// shown は、gate の覚えた様子が want になるまで少し待ってから返す（出力は読んだあとに写す）
	shown := func(want Screen) Screen {
		deadline := time.Now().Add(time.Second)
		for {
			h.mu.Lock()
			got := h.gate.Screen
			h.mu.Unlock()
			if got == want || time.Now().After(deadline) {
				return got
			}
			time.Sleep(5 * time.Millisecond)
		}
	}
	_, _ = to.Write([]byte("rea"))
	_, _ = to.Write([]byte("dy"))
	if got := shown(ScreenPrompt); got != ScreenPrompt {
		t.Errorf("after ready: %v", got)
	}
	_, _ = to.Write([]byte("\x1b[2J\x1b[Hpicker"))
	if got := shown(ScreenOther); got != ScreenOther {
		t.Errorf("after the picker: %v", got)
	}
	_ = to.Close()
	<-done
	if got := screen.String(); got != "ready\x1b[2J\x1b[Hpicker" {
		t.Errorf("screen %q", got)
	}
}

// 写しが止まったら、画面を読まず、会話を替えないコマンドも使わない（キーとフックだけで決める）
func TestOutputScreenBroken(t *testing.T) {
	now := time.Unix(1000, 0)
	h := &runner{opts: Options{PromptShown: func(rows []string) bool { return true }}}
	h.screen = newScreen(20, 5)
	defer h.screen.close()
	h.gate.Keeps = []string{"/model"}
	h.gate.Screen = ScreenOther
	h.gate.Note(EventIdle, "s")
	h.gate.Keys([]byte("/model\r"), now.Add(-time.Minute))
	h.screen.broken = true
	_, _ = screenWriter{h}.Write([]byte("x"))
	if h.gate.Screen != ScreenUnread || h.gate.Keeps != nil || h.gate.KeepOpen || h.gate.Session != "" {
		t.Errorf("after broken: screen %q keeps %v open %v session %q", h.gate.Screen, h.gate.Keeps, h.gate.KeepOpen, h.gate.Session)
	}
	h.gate.Note(EventIdle, "s")
	h.gate.Keys([]byte("ab"), now.Add(-time.Minute))
	if got := h.gate.Check("s", now); got != VerdictWait {
		t.Errorf("draft after broken: %v", got)
	}
	h.gate.Keys([]byte("\x7f\x7f"), now.Add(-time.Minute))
	if got := h.gate.Check("s", now); got != VerdictType {
		t.Errorf("erased after broken: %v", got)
	}
}

// Hello は、run の本体が入れ替わったかを、訊かれたときに見て答える
func TestHelloTellsTheRunWasReplaced(t *testing.T) {
	var replaced atomic.Bool
	_, _, socket := serveHostWith(t, 2*time.Second, Options{Replaced: replaced.Load})
	ctx := context.Background()
	if got, err := Hello(ctx, socket); err != nil || got.Replaced {
		t.Fatalf("hello before the replace: %+v %v", got, err)
	}
	replaced.Store(true)
	if got, err := Hello(ctx, socket); err != nil || !got.Replaced {
		t.Fatalf("hello after the replace: %+v %v", got, err)
	}
}

// 中の MCP の起動の知らせで、開き直した会話を調べてから Noted を呼び、最初のターンの前でも打ち込める。フックの知らせのあとは調べない
func TestReopenedConversationIsTypedInto(t *testing.T) {
	ctx := context.Background()
	asked, noted := make(chan string, 4), make(chan string, 4)
	_, out, socket := serveHostWith(t, 300*time.Millisecond, Options{
		Reopened: func(host string) string { asked <- host; return "S1" },
		Noted:    func(_ Event, _, host string) { noted <- host },
	})
	if err := Notify(ctx, socket, EventOther, "", "", "42"); err != nil {
		t.Fatal(err)
	}
	if got := <-noted; got != "42" || len(asked) != 1 {
		t.Fatalf("noted %q after %d looks", got, len(asked))
	}
	go turnAfterEnter(t, out, socket, "S1")
	if got, err := Type(ctx, socket, "S1", "hello"); err != nil || got != Delivered {
		t.Fatalf("%s %v, want delivered", got, err)
	}
	if err := Notify(ctx, socket, EventOther, "", "", "42"); err != nil {
		t.Fatal(err)
	}
	<-noted
	if len(asked) != 1 {
		t.Fatal("looked again")
	}
}
