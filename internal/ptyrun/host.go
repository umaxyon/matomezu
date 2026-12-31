package ptyrun

import (
	"bufio"
	"encoding/json"
	"errors"
	"io"
	"net"
	"os"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/umaxyon/matomezu/internal/privatefile"
)

// submitDelay は、貼り付けてから Enter を送るまでの間（AI のプログラムが貼り付けを読み終えるのを待つ）
const submitDelay = 100 * time.Millisecond

// refusedTries は、会話のクリアかコンパクトのコマンドが断られたとき（まだターンの中だったとき）、打ち直す回数の上限（間は頼みの Wait）
const refusedTries = 10

// errNoTerminal は、標準の入出力が端末でない
var errNoTerminal = errors.New("matomezu run needs a terminal")

// outputDrain は、AI のプログラムが終わってから、画面に残りの出力を書き終えるのを待つ上限
const outputDrain = 2 * time.Second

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
	// screen は、opts.PromptShown があるときと slow のときの、利用者の端末に出ている画面の写し（無ければ nil）
	screen *screen
	// slow は、文が 1 字ずつのキーとして届き、読み終えるまで Enter が改行になりうる疑似端末か（Windows）
	slow bool
	// below は、slow のとき、最後に打った文の Enter を送る前の、文の下の画面の文字（belowText）。belowSeen は、文が見えていたか
	below     string
	belowSeen bool
	// typing は、文を打ち始めて、まだ Enter を送っていないか。その間の利用者のキーは held に溜め、送ったあとに渡す（mu を持って読み書きする）
	typing bool
	held   []byte
	// plain は、利用者のキーの列を、下書きの覚えが読む形に直す（mu を持って使う）
	plain winKeys
	// wrote は、AI のプログラムが最後に出力した時（mu を持って読み書きする）
	wrote time.Time
}

// child は、疑似端末の中で起動した AI のプログラム（OS ごとの startChild が作る）
type child interface {
	io.ReadWriter
	resize(cols, rows int)
	// wait は、終わるのを待って、終わりの値を返す
	wait() (int, error)
	// stop は、端末を閉じた・止めるよう頼まれたとき、AI のプログラムに終わるよう頼む
	stop(s os.Signal)
	// ended は、終わったあとに、残りの出力を出し切らせる
	ended()
	close()
}

// console は、利用者の端末（OS ごとの openConsole が作る）
type console interface {
	io.ReadWriter
	// raw は、キーをそのまま読める形にする。戻す関数を返す
	raw() (restore func(), err error)
	// size は、端末の大きさ（分からなければ 0）
	size() (cols, rows int)
	// resized は、大きさが変わったかもしれないたびに f を呼ぶ。止める関数を返す
	resized(f func()) (stop func())
}

// Run は、args（実行ファイルと引数）を疑似端末の中で起動し、終わるまで利用者の端末と素通しする。
// ソケットは置き場 dir に置く。返すのは AI のプログラムの終わりの値
func Run(args []string, dir string, opts Options) (int, error) {
	con, err := openConsole()
	if err != nil {
		return 1, err
	}
	if err := privatefile.MakeDir(dir); err != nil {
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

	cols, rows := con.size()
	c, err := startChild(args, cols, rows)
	if err != nil {
		return 1, err
	}
	defer c.close()
	h := &runner{ptmx: c, wait: TypeWait, startWait: StartWait, busyWait: BusyWait, opts: opts, slow: keyByKey}
	h.gate.Clears = opts.Clears
	h.gate.ManyConversations = opts.ManyConversations
	if opts.PromptShown != nil {
		h.gate.Keeps = opts.Keeps
		h.gate.InterruptIdles = opts.InterruptIdles
		h.gate.Screen = ScreenOther // 初めの画面が書かれるまで
	}
	if opts.PromptShown != nil || h.slow {
		h.screen = newScreen(cols, rows)
		defer h.screen.close()
	}

	restore, err := con.raw()
	if err != nil {
		c.stop(os.Kill)
		return 1, err
	}
	defer restore()

	defer con.resized(func() {
		cols, rows := con.size()
		c.resize(cols, rows)
		if h.screen != nil {
			h.screen.resize(cols, rows)
		}
	})()
	// 端末を閉じた・止めるよう頼まれたときは、AI のプログラムに回し、その終わりを待って片付ける
	defer onStop(c.stop)()
	go h.serve(ln)
	drained := make(chan struct{})
	go func() {
		h.output(c, con)
		close(drained)
	}()
	go h.keys(con)

	code, err := c.wait()
	c.ended()
	select {
	case <-drained:
	case <-time.After(outputDrain):
	}
	return code, err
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
	if h.screen.write(b) && h.opts.PromptShown != nil {
		if rows, ok := h.screen.rows(); ok {
			shown = ScreenOther
			if h.opts.PromptShown(rows) {
				shown = ScreenPrompt
			}
		}
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	h.wrote = time.Now()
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
func (h *runner) keys(in io.Reader) {
	buf := make([]byte, 4096)
	for {
		n, err := in.Read(buf)
		if n > 0 {
			var werr error
			h.mu.Lock()
			if h.typing {
				h.held = append(h.held, buf[:n]...)
			} else {
				werr = h.pass(buf[:n])
			}
			h.mu.Unlock()
			if werr != nil {
				return
			}
		}
		if err != nil {
			return
		}
	}
}

// pass は、利用者のキー b を下書きの覚えに通して、疑似端末に書く（h.mu を持って呼ぶ）
func (h *runner) pass(b []byte) error {
	session := h.gate.Session // 問いに答えたキーが会話を分からなくする（Session を空にする）前の物
	seen := b
	if h.slow {
		seen = h.plain.plain(b)
	}
	if h.gate.Keys(seen, time.Now()) && h.opts.Answered != nil {
		// 知らせるのを待たずに、次のキーを読む
		go h.opts.Answered(session)
	}
	_, err := h.ptmx.Write(b)
	return err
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
		got.Session = h.gate.Session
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
	turns, works := 0, 0
	var busySince time.Time // ターンが動いていると続けて見ている初めの時点（動いていなければ 0）
	sent := time.Time{}
	got := h.typeWhen(h.waitFor(text), func(now time.Time) Verdict {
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
	}, func() { turns, works, sent = h.gate.Turns, h.gate.Works, time.Now() }, text, true)
	if got != Delivered || h.started(text, turns, works, sent) {
		return got
	}
	return Unstarted
}

// started は、話しかけのフックの数が turns より増えるのを、h.startWait まで待つ。
// slow なら、半分待っても増えなければ Enter を 1 度だけ送り直す（初めの Enter が改行になった見込み）。
// 文を打ち始めた時 since のあとに利用者がキーを押していれば、書きかけを送らないよう送り直さない。
// ターンが動いていると分かるフックの数が works より増えていれば、文は届いていて、許可の問いの選択を決めてしまうので送り直さない
// 文を送る前に見えていた、文の下の画面が変わっていれば（フックの知らせが遅れている間に、許可の問いが出たときなど。文が見えないのも）、送り直さない
func (h *runner) started(text string, turns, works int, since time.Time) bool {
	end := time.Now().Add(h.startWait)
	again := time.Now().Add(h.startWait / 2)
	for {
		h.mu.Lock()
		now := h.gate.Turns
		if h.slow && now == turns && time.Now().After(again) {
			again = end.Add(time.Hour)
			if !h.typing && h.gate.Works == works && h.gate.LastKey.Before(since) && h.sameBelow(text) {
				_, _ = h.ptmx.Write([]byte("\r"))
			}
		}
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
	if !h.typeRefusable(mine, after, session, clear.Command, func() {}) {
		return
	}
	h.mu.Lock()
	// 会話を空にするコマンドではフックが来ないので、入力を待ったままと見る
	h.gate.Cleared()
	h.mu.Unlock()
	turns, works, sent := 0, 0, time.Time{}
	got := h.typeWhen(0, h.unlessReplaced(mine, func(now time.Time) Verdict { return h.gate.Check("", now) }),
		func() { turns, works, sent = h.gate.Turns, h.gate.Works, time.Now() }, text, true)
	if got == Delivered && h.slow {
		h.started(text, turns, works, sent)
	}
}

// typeCompact は、セッション session の会話に compact.Line を打ち（typeRefusable。断られたときは typeAfterClear と同じ）、
// 会話のコンパクトが済んだ知らせ（EventCompacted）を compact.Most まで待つ。待つ間は、頼みを待っていると見て、ほかの文を打たない（typeText）。
// 利用者が打ってターンが始まった（EventTurn。要約が失敗して済んだ知らせが来ないときなど）か、次の頼みが来たら降りる（済んだかは、頼んだ側が常駐で確かめる）
func (h *runner) typeCompact(mine, after int, session string, compact Compact) {
	defer h.settle(mine)
	h.mu.Lock()
	before, turns := h.gate.Compactions, h.gate.Turns
	h.mu.Unlock()
	defer func() {
		h.mu.Lock()
		h.gate.Compacting = false
		h.mu.Unlock()
	}()
	if !h.typeRefusable(mine, after, session, compact.Command, func() { h.gate.Compacting = true }) {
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
// begin は、打つ直前に呼ぶ（h.mu を持って）。間のうちに出力に cmd.Refused が出たら、まだターンの中だったと見て打ち直す。打てて断られなければ true。
// refusedTries 回断られた・その会話が無くなった・次の頼み（mine より後の番号）が来たなら false
func (h *runner) typeRefusable(mine, after int, session string, cmd Command, begin func()) bool {
	for try := 1; ; try++ {
		typed := h.typeWhen(0, h.unlessReplaced(mine, func(now time.Time) Verdict {
			if after > 0 && running(after) {
				return VerdictWait
			}
			return h.gate.Check(session, now)
		}), func() {
			begin()
			if cmd.Refused != "" {
				h.refusal.Watch(cmd.Refused)
			}
		}, cmd.Line, false)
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

// typeWhen は、verdict が打ってよいと答えるまで wait まで待ち（0 なら上限なし）、begin を呼んでから text を打って Enter を送る（verdict と begin は h.mu を持って呼ぶ）。
// 文が届くのを待つ間は h.mu を離す（出力・フックの知らせ・ソケットの頼みを止めない）。その間は、ほかの文を打たず、利用者のキーを溜める。
// turn なら、送った文でターンが始まり、空にした会話なら新しい会話も始まる（話しかけのフックが知らせる前に、次の頼みが重ねて打たないように）
func (h *runner) typeWhen(wait time.Duration, verdict func(now time.Time) Verdict, begin func(), text string, turn bool) Result {
	end := time.Now().Add(wait)
	for {
		h.mu.Lock()
		v := VerdictWait
		if !h.typing {
			v = verdict(time.Now())
		}
		switch v {
		case VerdictAbsent:
			h.mu.Unlock()
			return Absent
		case VerdictGiveUp:
			h.mu.Unlock()
			return Held
		case VerdictType:
			begin()
			err := h.paste(text, turn)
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

// paste は、text を括弧付きの貼り付けで書き、届くのを待って Enter を送る（h.mu を持って呼ぶ。待つ間だけ離す）
func (h *runner) paste(text string, turn bool) error {
	text = pasteText(text)
	arrived := h.arrival(text)
	h.typing = true
	_, err := h.ptmx.Write([]byte(string(pasteStart) + h.newlines(text) + string(pasteEnd)))
	if err == nil {
		h.mu.Unlock()
		arrived()
		h.mu.Lock()
		if h.slow {
			h.below, h.belowSeen = h.belowText(text)
		}
		_, err = h.ptmx.Write([]byte("\r"))
	}
	if err == nil && turn {
		h.gate.Phase, h.gate.Fresh = PhaseBusy, false
	}
	h.typing = false
	held := h.held
	h.held = nil
	if len(held) > 0 {
		_ = h.pass(held)
	}
	return err
}

// newlines は、slow のとき、文の改行を、中の AI のプログラムが改行と読むキーに直す（opts.Newline。キーを 1 つずつ読むプログラムには貼り付けの括弧が届かず、改行のままだと消えるか、送られる。空なら、改行のままで読める）
func (h *runner) newlines(text string) string {
	if !h.slow || h.opts.Newline != NewlineShiftEnter {
		return text
	}
	return strings.ReplaceAll(text, "\n", shiftEnter)
}

// arriveTail は、文が届いたかを画面で見るのに使う、文の終わりの字の数
const arriveTail = 8

// textTail は、文 text が画面に出ているかを見るのに使う、文の終わりの字（空白は除く）
func textTail(text string) string {
	tail := []rune(strings.Join(strings.Fields(text), ""))
	return string(tail[max(0, len(tail)-arriveTail):])
}

// arriveQuiet は、文の終わりが画面に出てから、出力が止んだと見るまでの間
const arriveQuiet = 300 * time.Millisecond

// arriveMost は、文 text が届くのを待つ上限の目安（slow のとき。1 字ごとに読むので字数で伸びる）
func arriveMost(text string) time.Duration {
	return 600*time.Millisecond + time.Duration(len([]rune(text)))*4*time.Millisecond
}

// waitFor は、text を打てるようになるのを待つ上限（slow のとき、打つ時間も h.wait に収める）
func (h *runner) waitFor(text string) time.Duration {
	if !h.slow {
		return h.wait
	}
	return max(h.wait-arriveMost(text), time.Millisecond)
}

// arrival は、これから打つ文 text が届くのを待つ関数を返す（打つ前に h.mu を持って呼ぶ。返した関数は h.mu を持たずに呼ぶ）。
// slow なら、文の終わりが画面に新しく出て出力が止むまで待つ。画面で見えなければ（長い文が畳まれたときなど）、字数で決めた上限まで待つ
func (h *runner) arrival(text string) func() {
	if !h.slow {
		return func() { time.Sleep(submitDelay) }
	}
	tail := textTail(text)
	before := h.shownCount(tail)
	from := time.Now()
	return func() {
		for {
			time.Sleep(30 * time.Millisecond)
			seen := h.shownCount(tail) > before
			h.mu.Lock()
			last := h.wrote
			h.mu.Unlock()
			waited := time.Since(from)
			if waited >= 2*arriveMost(text) {
				return
			}
			if (seen || waited >= arriveMost(text)) && time.Since(last) >= arriveQuiet {
				return
			}
		}
	}
}

// shownCount は、利用者の端末に出ている画面に、字の並び tail が出ている数（空白と折り返しは除いて比べる）
func (h *runner) shownCount(tail string) int {
	if h.screen == nil || tail == "" {
		return 0
	}
	rows, _ := h.screen.rows()
	return strings.Count(strings.Join(strings.Fields(strings.Join(rows, "")), ""), tail)
}

// belowText は、利用者の端末に出ている画面で、文 text の終わりが最後に出ている行より下の文字。文が見えなければ ok は false。
// 枠・空の行・数字（使った量や時刻）は、文が改行で伸びたときや待つ間にも変わるので除く
func (h *runner) belowText(text string) (below string, ok bool) {
	tail := textTail(pasteText(text))
	if h.screen == nil || tail == "" {
		return "", false
	}
	rows, _ := h.screen.rows()
	all, ends := "", make([]int, len(rows)) // ends は、各行の終わりの、all の中の位置
	for i, row := range rows {
		all += strings.Join(strings.Fields(row), "")
		ends[i] = len(all)
	}
	at := strings.LastIndex(all, tail)
	if at < 0 {
		return "", false
	}
	for _, end := range ends {
		if end >= at+len(tail) {
			return strings.Map(func(r rune) rune {
				if unicode.IsLetter(r) {
					return r
				}
				return -1
			}, all[end:]), true
		}
	}
	return "", false
}

// sameBelow は、文 text の下の画面が、Enter を送る前と変わっていないか（h.mu を持って呼ぶ）
func (h *runner) sameBelow(text string) bool {
	below, ok := h.belowText(text)
	return ok && h.belowSeen && below == h.below
}
