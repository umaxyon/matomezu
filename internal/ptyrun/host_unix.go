//go:build !windows

package ptyrun

import (
	"bufio"
	"encoding/json"
	"errors"
	"io"
	"net"
	"os"
	"os/exec"
	"os/signal"
	"sync"
	"syscall"
	"time"

	"github.com/creack/pty"
	"golang.org/x/term"
)

// submitDelay は、貼り付けてから Enter を送るまでの間（AI のプログラムが貼り付けを読み終えるのを待つ）
const submitDelay = 100 * time.Millisecond

// refusedTries は、会話のクリアかコンパクトのコマンドが断られたとき（まだターンの中だったとき）、打ち直す回数の上限（間は頼みの Wait）
const refusedTries = 10

// outputDrain は、AI のプログラムが終わってから、画面に残りの出力を書き終えるのを待つ上限
const outputDrain = 2 * time.Second

// Runs は、matomezu run がこの OS で動くか
const Runs = true

// runner は、matomezu run の動いている間の覚え（疑似端末・打ってよいかの覚え）
type runner struct {
	mu   sync.Mutex // gate と、疑似端末への書き込み
	gate Gate
	ptmx io.Writer
	wait time.Duration // 打てるようになるのを待つ上限（TypeWait）
	// startWait は、打ってから話しかけのフックを待つ上限（StartWait）
	startWait time.Duration
	// busyWait は、ターンが動いている間に、打てるようになるのを待つ上限（BusyWait）
	busyWait time.Duration
	opts     Options
	// asked は、会話のクリアかコンパクトの頼みを受けた数（mu を持って読み書きする）。待っている頼みは、次の頼みが来たら降りる
	asked int
	// settled は、済んだか降りた、最後の頼みの番号（asked と同じなら、待っている頼みは無い。mu を持って読み書きする）
	settled int
	// refusal は、会話のクリアかコンパクトのコマンドを打ったあとの出力に、その断りが出たかを見る
	refusal textWatch
	// screen は、opts.PromptShown があるときの、利用者の端末に出ている画面の写し（無ければ nil）
	screen *screen
}

// Run は、args（実行ファイルと引数）を疑似端末の中で起動し、終わるまで利用者の端末と素通しする。
// ソケットは置き場 dir に置く。返すのは AI のプログラムの終わりの値
func Run(args []string, dir string, opts Options) (int, error) {
	in := os.Stdin
	if !term.IsTerminal(int(in.Fd())) || !term.IsTerminal(int(os.Stdout.Fd())) {
		return 1, errors.New("matomezu run needs a terminal")
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return 1, err
	}
	if err := ownDir(dir); err != nil {
		return 1, err
	}
	socket := SocketPath(dir, os.Getpid())
	_ = os.Remove(socket) // 同じプロセス id で前に動いた matomezu run の残り
	ln, err := net.Listen("unix", socket)
	if err != nil {
		return 1, err
	}
	defer os.Remove(socket)
	defer ln.Close()

	cmd := exec.Command(args[0], args[1:]...)
	ptmx, err := pty.StartWithSize(cmd, size(in))
	if err != nil {
		return 1, err
	}
	defer ptmx.Close()
	h := &runner{ptmx: ptmx, wait: TypeWait, startWait: StartWait, busyWait: BusyWait, opts: opts}
	h.gate.Clears = opts.Clears
	if opts.PromptShown != nil {
		cols, rows := 0, 0
		if s := size(in); s != nil {
			cols, rows = int(s.Cols), int(s.Rows)
		}
		h.screen = newScreen(cols, rows)
		defer h.screen.close()
		h.gate.Keeps = opts.Keeps
		h.gate.InterruptIdles = opts.InterruptIdles
		h.gate.Screen = ScreenOther // 初めの画面が書かれるまで
	}

	old, err := term.MakeRaw(int(in.Fd()))
	if err != nil {
		_ = cmd.Process.Kill()
		return 1, err
	}
	defer term.Restore(int(in.Fd()), old)

	winch := make(chan os.Signal, 1)
	signal.Notify(winch, syscall.SIGWINCH)
	defer signal.Stop(winch)
	go func() {
		for range winch {
			_ = pty.InheritSize(in, ptmx)
			if s := size(in); s != nil && h.screen != nil {
				h.screen.resize(int(s.Cols), int(s.Rows))
			}
		}
	}()
	// 端末を閉じた・止めるよう頼まれたときは、AI のプログラムに回し、その終わりを待って片付ける
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGHUP, syscall.SIGTERM)
	defer signal.Stop(stop)
	go func() {
		for s := range stop {
			_ = cmd.Process.Signal(s)
		}
	}()
	go h.serve(ln)
	drained := make(chan struct{})
	go func() {
		h.output(ptmx, os.Stdout)
		close(drained)
	}()
	go h.keys(in)

	err = cmd.Wait()
	select {
	case <-drained:
	case <-time.After(outputDrain):
	}
	var exit *exec.ExitError
	if errors.As(err, &exit) {
		return exit.ExitCode(), nil
	}
	if err != nil {
		return 1, err
	}
	return 0, nil
}

// ownedBySelf は、st がこのプロセスの利用者の物か
func ownedBySelf(st os.FileInfo) bool {
	sys, ok := st.Sys().(*syscall.Stat_t)
	return ok && int(sys.Uid) == os.Getuid()
}

func size(f *os.File) *pty.Winsize {
	s, err := pty.GetsizeFull(f)
	if err != nil {
		return nil
	}
	return s
}

// noticeWait は、知らせかもしれない列の続きを待つ上限（来なければ、知らせと見ずに書く）
const noticeWait = 50 * time.Millisecond

// output は、AI のプログラムの出力 from を、利用者の端末 to に書く。opts.Notice があれば、端末の知らせを拾って覚え、書くかを決める
func (h *runner) output(from io.Reader, to io.Writer) {
	from = io.TeeReader(from, &h.refusal)
	if h.screen != nil {
		from = io.TeeReader(from, screenWriter{h})
	}
	if h.opts.Notice == nil {
		_, _ = io.Copy(to, from)
		return
	}
	chunks := make(chan []byte)
	go func() {
		defer close(chunks)
		buf := make([]byte, 32*1024)
		for {
			n, err := from.Read(buf)
			if n > 0 {
				chunks <- append([]byte(nil), buf[:n]...)
			}
			if err != nil {
				return
			}
		}
	}()
	var notices Notices
	seen := func(body string) bool {
		event := h.opts.Notice(body)
		h.mu.Lock()
		defer h.mu.Unlock()
		return h.gate.Noticed(event)
	}
	var flush <-chan time.Time
	for {
		select {
		case b, ok := <-chunks:
			if !ok {
				_, _ = to.Write(notices.Flush())
				return
			}
			if _, err := to.Write(notices.Feed(b, seen)); err != nil {
				return
			}
		case <-flush:
			if _, err := to.Write(notices.Flush()); err != nil {
				return
			}
		}
		flush = nil
		if notices.Waiting() {
			flush = time.After(noticeWait)
		}
	}
}

// screenWriter は、AI のプログラムの出力を画面の写しに書き、CLIプロンプトの様子を gate に覚えさせる
type screenWriter struct{ h *runner }

func (w screenWriter) Write(b []byte) (int, error) {
	h := w.h
	shown := ScreenUnread
	if h.screen.write(b) {
		if rows, ok := h.screen.rows(); ok {
			shown = ScreenOther
			if h.opts.PromptShown(rows) {
				shown = ScreenPrompt
			}
		}
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if shown == ScreenUnread && h.gate.Screen != ScreenUnread {
		// 写しが止まった: 会話を替えないコマンドも、ほかのコマンドと同じく、送ったあとはどの会話かを話しかけのフックまで分からないと見る
		h.gate.Keeps = nil
		if h.gate.KeepOpen {
			h.gate.Session = ""
		}
	}
	h.gate.Shown(shown)
	return len(b), nil
}

// keys は、利用者の端末の入力を下書きの覚えに通してから、疑似端末に書く
func (h *runner) keys(in *os.File) {
	buf := make([]byte, 4096)
	for {
		n, err := in.Read(buf)
		if n > 0 {
			h.mu.Lock()
			session := h.gate.Session // 問いに答えたキーが会話を分からなくする（Session を空にする）前の物
			answered := h.gate.Keys(buf[:n], time.Now())
			_, werr := h.ptmx.Write(buf[:n])
			h.mu.Unlock()
			if answered && h.opts.Answered != nil {
				// 知らせるのを待たずに、次のキーを読む
				go h.opts.Answered(session)
			}
			if werr != nil {
				return
			}
		}
		if err != nil {
			return
		}
	}
}

// serve は、ソケットの頼みを受ける
func (h *runner) serve(ln net.Listener) {
	for {
		conn, err := ln.Accept()
		if err != nil {
			return
		}
		go h.handle(conn)
	}
}

func (h *runner) handle(conn net.Conn) {
	defer conn.Close()
	_ = conn.SetReadDeadline(time.Now().Add(5 * time.Second))
	line, err := bufio.NewReader(conn).ReadBytes('\n')
	if err != nil {
		return
	}
	var req request
	if json.Unmarshal(line, &req) != nil {
		return
	}
	var got reply
	switch {
	case req.Hello:
		got.Can = h.can()
		h.mu.Lock()
		got.Pending = h.settled != h.asked
		got.Away = h.gate.Away
		got.Missed = h.gate.Missed(req.Turn)
		h.mu.Unlock()
		got.Replaced = h.opts.Replaced != nil && h.opts.Replaced()
	case req.Compact && req.Clear != "":
		h.mu.Lock()
		h.asked++
		mine := h.asked
		h.mu.Unlock()
		go h.typeCompact(mine, req.After, req.Session, Compact{Command: Command{Line: req.Clear, Refused: req.ClearRefused, Wait: time.Duration(req.ClearMs) * time.Millisecond}, Most: time.Duration(req.CompactMs) * time.Millisecond})
		got.Result = Accepted
	case req.Text != "" && req.Clear != "":
		h.mu.Lock()
		h.asked++
		mine := h.asked
		h.mu.Unlock()
		go h.typeAfterClear(mine, req.After, req.Session, Clear{Command{Line: req.Clear, Refused: req.ClearRefused, Wait: time.Duration(req.ClearMs) * time.Millisecond}}, req.Text)
		got.Result = Accepted
	case req.Text != "":
		got.Result = h.typeText(req.Session, req.Text)
	case req.Event != "":
		h.mu.Lock()
		h.gate.Note(req.Event, req.Session)
		h.gate.NoteTurn(req.Event, req.Turn)
		unheard := h.gate.Unheard()
		h.mu.Unlock()
		if unheard && req.Host != "" && h.opts.Reopened != nil {
			session := h.opts.Reopened(req.Host)
			h.mu.Lock()
			h.gate.Reopened(session)
			h.mu.Unlock()
		}
		if h.opts.Noted != nil {
			h.opts.Noted(req.Event, req.Session, req.Host)
		}
	}
	b, _ := json.Marshal(got)
	_ = conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
	_, _ = conn.Write(append(b, '\n'))
}

// typeText は、打てるようになるまで h.wait まで（ターンが動いている間は、続けて h.busyWait まで）待ち、CLIプロンプトに text を貼り付けて送る。
// 会話のクリアかコンパクトの頼みが残っている間は待つ（空にした新しい会話が、その頼みの文で始まるように。会話のコンパクトの要約に、文が割り込まないように）。
// 送ったあと h.startWait のうちに話しかけのフックが来なければ、Unstarted と答える（送った Enter が文でなく、フックの来ない画面の選択を押した見込み）
func (h *runner) typeText(session, text string) Result {
	turns := 0
	var busySince time.Time // ターンが動いていると続けて見ている初めの時点（動いていなければ 0）
	got := h.typeWhen(h.wait, func(now time.Time) Verdict {
		if h.settled != h.asked {
			busySince = time.Time{}
			return VerdictWait
		}
		v := h.gate.Check(session, now)
		if v != VerdictWait || (h.gate.Phase != PhaseBusy && h.gate.Phase != PhaseAsking) {
			busySince = time.Time{}
			return v
		}
		if busySince.IsZero() {
			busySince = now
		}
		if now.Sub(busySince) >= h.busyWait {
			return VerdictGiveUp
		}
		return v
	}, func() error {
		turns = h.gate.Turns
		return h.send(text)
	})
	if got != Delivered || h.started(turns) {
		return got
	}
	return Unstarted
}

// started は、話しかけのフックの数が turns より増えるのを、h.startWait まで待つ
func (h *runner) started(turns int) bool {
	end := time.Now().Add(h.startWait)
	for {
		h.mu.Lock()
		now := h.gate.Turns
		h.mu.Unlock()
		if now > turns {
			return true
		}
		if time.Now().After(end) {
			return false
		}
		time.Sleep(50 * time.Millisecond)
	}
}

// can は、Hello への答え
func (h *runner) can() []Can {
	can := []Can{CanClear, CanCompact}
	if h.opts.Watches {
		can = append(can, CanWatch)
	}
	return can
}

// typeAfterClear は、セッション session の会話に clear.Line を打って会話を空にし（typeRefusable）、新しい会話が打ってよくなるのを待って text を打つ。
// 下書きがある間は、送られるか消えるまで待ち続ける（上限は無い）。refusedTries 回断られたら text は打たない。
// その会話が無くなったら、または次の頼み（mine より後の番号）が来たら降りる（頼んだ側は、会話が替わって text で始まったかを常駐で確かめる）
func (h *runner) typeAfterClear(mine, after int, session string, clear Clear, text string) {
	defer h.settle(mine)
	if !h.typeRefusable(mine, after, session, clear.Command) {
		return
	}
	h.mu.Lock()
	// 会話を空にするコマンドではフックが来ないので、入力を待ったままと見る
	h.gate.Cleared()
	h.mu.Unlock()
	h.typeWhen(0, h.unlessReplaced(mine, func(now time.Time) Verdict { return h.gate.Check("", now) }), func() error { return h.send(text) })
}

// typeCompact は、セッション session の会話に compact.Line を打ち（typeRefusable。断られたときは typeAfterClear と同じ）、
// 会話のコンパクトが済んだ知らせ（EventCompacted）を compact.Most まで待つ。待つ間は、頼みを待っていると見て、ほかの文を打たない（typeText）。
// 利用者が打ってターンが始まった（EventTurn。要約が失敗して済んだ知らせが来ないときなど）か、次の頼みが来たら降りる（済んだかは、頼んだ側が常駐で確かめる）
func (h *runner) typeCompact(mine, after int, session string, compact Compact) {
	defer h.settle(mine)
	h.mu.Lock()
	before, turns := h.gate.Compactions, h.gate.Turns
	h.mu.Unlock()
	if !h.typeRefusable(mine, after, session, compact.Command) {
		return
	}
	end := time.Now().Add(compact.Most)
	for time.Now().Before(end) {
		h.mu.Lock()
		done := h.gate.Compactions > before || h.gate.Turns > turns || h.asked != mine
		h.mu.Unlock()
		if done {
			return
		}
		time.Sleep(50 * time.Millisecond)
	}
}

// settle は、頼み mine を済んだ（打ち終えたか降りた）と覚える
func (h *runner) settle(mine int) {
	h.mu.Lock()
	h.settled = max(h.settled, mine)
	h.mu.Unlock()
}

// unlessReplaced は、次の頼み（mine より後の番号）が来ていれば VerdictAbsent（降りる）、でなければ verdict の答え（h.mu を持って呼ぶ）
func (h *runner) unlessReplaced(mine int, verdict func(now time.Time) Verdict) func(now time.Time) Verdict {
	return func(now time.Time) Verdict {
		if h.asked != mine {
			return VerdictAbsent
		}
		return verdict(now)
	}
}

// typeRefusable は、セッション session の会話が入力を待ち、プロセス id after のプロセスが終わったら（0 なら待たない）、cmd.Line を打ち、間 cmd.Wait を置く。
// 間のうちに出力に cmd.Refused が出たら、まだターンの中だったと見て打ち直す。打てて断られなければ true。
// refusedTries 回断られた・その会話が無くなった・次の頼み（mine より後の番号）が来たなら false
func (h *runner) typeRefusable(mine, after int, session string, cmd Command) bool {
	for try := 1; ; try++ {
		typed := h.typeWhen(0, h.unlessReplaced(mine, func(now time.Time) Verdict {
			if after > 0 && running(after) {
				return VerdictWait
			}
			return h.gate.Check(session, now)
		}), func() error {
			if cmd.Refused != "" {
				h.refusal.Watch(cmd.Refused)
			}
			return h.paste(cmd.Line)
		})
		if typed != Delivered {
			h.refusal.Stop()
			return false
		}
		time.Sleep(cmd.Wait)
		if !h.refusal.Stop() {
			return true
		}
		if try == refusedTries {
			return false
		}
	}
}

// typeWhen は、verdict が打ってよいと答えるまで wait まで待ち（0 なら上限なし）、type_ で打つ（verdict と type_ は h.mu を持って呼ぶ）
func (h *runner) typeWhen(wait time.Duration, verdict func(now time.Time) Verdict, type_ func() error) Result {
	end := time.Now().Add(wait)
	for {
		h.mu.Lock()
		switch verdict(time.Now()) {
		case VerdictAbsent:
			h.mu.Unlock()
			return Absent
		case VerdictGiveUp:
			h.mu.Unlock()
			return Held
		case VerdictType:
			err := type_()
			h.mu.Unlock()
			if err != nil {
				return Held
			}
			return Delivered
		}
		h.mu.Unlock()
		if wait > 0 && time.Now().After(end) {
			return Held
		}
		time.Sleep(200 * time.Millisecond)
	}
}

// send は、text を貼り付けて送る（h.mu を持って呼ぶ）。送った文でターンが始まり、空にした会話なら新しい会話も始まる
// （話しかけのフックが知らせる前に、次の頼みが重ねて打たないように）
func (h *runner) send(text string) error {
	err := h.paste(text)
	if err == nil {
		h.gate.Phase, h.gate.Fresh = PhaseBusy, false
	}
	return err
}

// paste は、text を括弧付きの貼り付けで書き、少し置いて Enter を送る（h.mu を持って呼ぶ）
func (h *runner) paste(text string) error {
	if _, err := h.ptmx.Write([]byte(string(pasteStart) + pasteText(text) + string(pasteEnd))); err != nil {
		return err
	}
	time.Sleep(submitDelay)
	_, err := h.ptmx.Write([]byte("\r"))
	return err
}

// running は、プロセス id pid のプロセスが動いているか
func running(pid int) bool {
	err := syscall.Kill(pid, 0)
	return err == nil || errors.Is(err, syscall.EPERM)
}
