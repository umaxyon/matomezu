package main

// AI を起こす知らせ（watch）: 常駐の GET /api/ai/watch につなぎ、利用者が画面で行った事のうち AI を起こす物（参加の要求が受け入れられた・断られたなど）と、
// ほかの AI からの AI 間メッセージを AI に渡し、渡せたかを常駐に返す（POST /api/ai/watch/ack）。
// 渡し方は 3 つ（AI の種類は見ない。どれを使うかは clients/<AI の名前> が引数で決める）:
//   - 何も付けなければ、標準出力に書く。書けたら渡せた（Claude Code のプラグインの monitor。書いた行で AI のターンが始まる）。
//     --escaped を付けると、知らせ 1 つを JSON の文字列の 1 行で書く（改行を含む知らせも 1 行で渡り、常駐は改行を受ける形で流す。Claude Desktop のプラグインの mod）。
//     行を読む側が、渡せたかをあとで自分で常駐に返すなら（ReaderAcks）、知らせ 1 つを {"line", "id", "text", "with"}（with は一緒に渡す知らせの id。無ければ省く）の 1 行で書き、結果は返さない（watchAck）
//   - -- のあとに渡すコマンドを付けると、知らせごとにそのコマンドを起動する。本文は標準入力、送り先エッジのセッション id は環境変数 MATOMEZU_SESSION、
//     知らせの id は MATOMEZU_WAKE_ID で渡す。終わりの値が 0 なら渡せた、3 なら送り先エッジのセッションがその AI のプログラムに無い、ほかは失敗
//   - --resident を付けると、渡すコマンドを 1 度だけ起動して立てたままにし、知らせごとに標準入力に 1 行の JSON {"id", "session", "text"} を書き、
//     標準出力の 1 行の JSON {"id", "result"}（result は delivered・woken・absent・failed）で答えを受ける
// 渡すコマンドが deliverTimeout までに答えなければ、止めて失敗とする。
// 受け取る AI のプログラムの上限（1 行・1 回の知らせ）と知らせの間は、--max-line・--max-notice・--gap で名乗る（常駐が合わせて流す）。
// --host の AI のプログラムのプロセス id から join した参加者への知らせだけが届く

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/process"
)

type watchCmd struct {
	Host      string        `help:"Process id of AI's host program (such as Claude Code). Only the lines for the participant who joined from that process are printed. Leave it out when the program is not known: then --session alone says whose lines are printed (one of the two is needed)."`
	Session   string        `help:"Session id the host program started with (Claude Code: CLAUDE_CODE_SESSION_ID). When both this and the one MCP sent on join are known, they must match too, or the one MCP sent must be a later conversation of the same program that matomezu's hooks told (Claude Code's /clear)."`
	MaxLine   int           `help:"The longest line the host program takes (characters). Longer lines are split. 0 for no limit."`
	MaxNotice int           `help:"The longest notice the host program takes at once (characters, counting the line breaks). A message too long for it comes as a short notice, and its text with the next matomezu call. 0 for no limit."`
	Gap       time.Duration `help:"How long to wait after each notice before the next (so the host program does not join them into one notice)."`
	Escaped   bool          `help:"Print each notice as one line, a JSON string (its line breaks escaped), so a reader that takes one line per notice gets notices with line breaks whole; then a message from another AI comes with its sender and its text on separate lines."`
	// ReaderAcks は、行を読む側が、渡せたかを自分で常駐に返す（AI ごとのコマンドが立てる。常駐は結果を待たずに次の知らせを流す）
	ReaderAcks bool `kong:"-"`
	// Opened は、AI のプログラムが今開いている会話の調べ方（AI ごとのコマンドが入れる。無ければ伝えない。tellOpened）
	Opened *openedLook `kong:"-"`
	// OnSessions は、この通り道に届く参加中の会話のセッション id 一覧を受け取る（非 nil なら sessions=1 を添えて event: sessions を受ける）
	OnSessions func([]string) `kong:"-"`
	// Refresh は、この通り道が受けられるリフレッシュリクエストのやり方（aiwire.RefreshClear 等。空でなければ refresh=... を添える）
	Refresh []string `kong:"-"`
	// ClearIn は、会話のクリアのあとの会話（aiwire.ClearInSame なら同じ会話のまま空になる。空なら添えず、別の会話になる）
	ClearIn string `kong:"-"`
	// ClearListed は、会話のクリアを、クリアできると伝えた会話（aiwire.ClearablePath）だけですると名乗るか
	ClearListed bool `kong:"-"`
	// OnRefresh は、event: refresh で届いたリフレッシュリクエストを受け取る（非 nil なら呼ぶ）
	OnRefresh func(ctx context.Context, s *home.Server, r aiwire.WatchRefresh) `kong:"-"`
	// RefreshModes は、つなぐたびに Refresh を決め直す（nil なら Refresh のまま）
	RefreshModes func() []string `kong:"-"`
	// Relink は、受け取るたびに、今のつなぎを切ってつなぎ直す合図（nil なら無い）
	Relink <-chan struct{} `kong:"-"`
	// Busy は、受けたリフレッシュリクエストをまだしているか。その間は、Enough でも終えず、新しい本体にも入れ替わらない（nil なら見ない）
	Busy func() bool `kong:"-"`
	// Hand は、知らせの渡し方（AI ごとのコマンドが入れる。nil なら Deliver と、標準出力の書き方の旗で決める）
	Hand deliverer `kong:"-"`
	// Enough は、もう渡し終えたので終えるか（nil なら、見ずに続ける）
	Enough func() bool `kong:"-"`
	// OnConnected は、常駐につなぎ直したたびに接続中だけの ctx と常駐のつなぎ方を受けて動く（別の goroutine。nil なら何もしない）
	OnConnected func(ctx context.Context, s *home.Server) `kong:"-"`
	Resident    bool                                      `help:"Start the command after -- once and keep it running: write one JSON line {id, session, text} to its stdin for each notice, and read one JSON line {id, result} (delivered, absent, woken or failed) from its stdout."`
	Deliver     []string                                  `arg:"" optional:"" passthrough:"" help:"A command (after --) that hands each notice to the AI, instead of printing it: started for each notice with the text on stdin, the session id of the conversation in MATOMEZU_SESSION and the notice id in MATOMEZU_WAKE_ID; exit 0 when delivered, 3 when the AI's program does not have that conversation, 4 when it woke the conversation without handing the text (matomezu then hands it with the AI's next call), anything else when it failed."`
}

// deliverLater は、結果をまだ返さない（行を読んだ側が、渡せたかが分かったときに返す。常駐には送らない）
const deliverLater = ""

// deliverAbsentExit は、知らせごとに起動する渡すコマンドが「送り先エッジのセッションがその AI のプログラムに無い」と答える終わりの値
const deliverAbsentExit = 3

// deliverWokenExit は、渡すコマンドが「会話を起こせたが、本文は渡していない（AI の次の呼び出しの結果で渡る）」と答える終わりの値
const deliverWokenExit = 4

// deliverTimeout は、渡すコマンドの答えを待つ上限
const deliverTimeout = time.Minute

// deliverer は、知らせ 1 つを AI に渡し、結果の名前を返す物
type deliverer interface {
	deliver(w aiwire.WakeOut) string
	close()
}

// watchRetry は、常駐が立っていない・切れたときに、つなぎ直すまで待つ間
const watchRetry = 3 * time.Second

// Run は、常駐の AI を起こす知らせ（GET /api/ai/watch）につなぎ、届いた 1 行ずつを標準出力に書く。常駐が立っていなければ待ち、切れたらつなぎ直す（常駐は立てない）。
// --host のプロセスか、起動したときの親の列のどれかか、行を読む AI のプログラムが居なくなったら終える（AI のプログラムが閉じたのに残らないように）
func (c *watchCmd) Run() error {
	if c.Host == "" && c.Session == "" {
		return errors.New("--host or --session is needed (whose notices to print)")
	}
	alive := c.alive()
	d := c.deliverer(os.Stdout)
	defer d.close()
	exe := startedExecutable()
	for alive() {
		if s := runningServer(); s != nil {
			if c.RefreshModes != nil {
				c.Refresh = c.RefreshModes()
			}
			_ = watchOnce(s, c.query(), alive, d, c.Relink, c.onConnected, c.OnSessions, c.OnRefresh)
		}
		time.Sleep(watchRetry)
		if c.busy() {
			continue
		}
		if target, ok := exe.replacedBy(installedExecutable(exe.path)); ok {
			d.close()
			restartWatch(target)
			// 起動し直せなかった: 今の本体のまま続け、同じファイルでは試し直さない
			exe = executableAt(target)
		}
	}
	return nil
}

// executable は、実行ファイルの場所と、見たときのファイル（読めなければ info が nil）
type executable struct {
	path string
	info os.FileInfo
}

// executableAt は、場所 path の今の実行ファイル
func executableAt(path string) executable {
	info, err := os.Stat(path)
	if err != nil {
		return executable{path: path}
	}
	// Windows の os.Stat は、ファイルの id を os.SameFile で初めて読む。あとで読むと、同じ場所に置き直された新しいファイルの id になるので、今読ませる
	os.SameFile(info, info)
	return executable{path: path, info: info}
}

// startedExecutable は、このプロセスの実行ファイル（場所が分からなければ空）
func startedExecutable() executable {
	path, err := os.Executable()
	if err != nil {
		return executable{}
	}
	return executableAt(path)
}

// installedExecutable は、今入っている本体の場所（リリースは、今入っている版の印の物。開発は、起動した場所 started。
// npm で入れた物の更新は別の版のフォルダに、install.ps1 で入れた物の更新と開発の取り込みは同じ場所に、新しい本体を置く）
func installedExecutable(started string) string {
	if exe, _, ok := installed(); ok {
		return exe
	}
	return started
}

// replacedBy は、今入っている本体 target が、このプロセスの実行ファイル e と別のファイルなら、target と真（AI のプログラムは monitor を起動し直さないので、
// watch はつなぎ直す前にこれを見て、自分で新しい本体に入れ替わる）
func (e executable) replacedBy(target string) (string, bool) {
	if e.info == nil || target == "" {
		return "", false
	}
	now, err := os.Stat(target)
	if err != nil || os.SameFile(e.info, now) {
		return "", false
	}
	return target, true
}

// deliverer は、引数で決めた渡し方
func (c *watchCmd) deliverer(out io.Writer) deliverer {
	if c.Hand != nil {
		return c.Hand
	}
	args := deliverCommand(c.Deliver)
	switch {
	case len(args) == 0:
		return printDeliverer{out: out, escaped: c.Escaped, readerAcks: c.ReaderAcks}
	case c.Resident:
		return &residentDeliverer{args: args}
	default:
		return commandDeliverer{args: args}
	}
}

// deliverCommand は、-- のあとに受けた渡すコマンド（kong の passthrough は、区切りの -- も頭に残す）
func deliverCommand(args []string) []string {
	if len(args) > 0 && args[0] == "--" {
		return args[1:]
	}
	return args
}

// runningServer は、立っていて答える常駐のつなぎ方（無ければ nil）
func runningServer() *home.Server {
	h, err := openHome()
	if err != nil {
		return nil
	}
	s, err := running(h)
	if err != nil {
		return nil
	}
	return s
}

// query は、常駐の起こす知らせの口に渡す問い合わせ（送り先エッジと、受け取る側の流し方）
func (c *watchCmd) query() string {
	q := url.Values{"host": {c.Host}, "session": {c.Session}}
	if c.Host != "" {
		q.Set("hostSpace", process.Space())
	}
	if c.MaxLine > 0 {
		q.Set("maxLine", strconv.Itoa(c.MaxLine))
	}
	if c.MaxNotice > 0 {
		q.Set("maxNotice", strconv.Itoa(c.MaxNotice))
	}
	if c.Gap > 0 {
		q.Set("gap", strconv.FormatInt(c.Gap.Milliseconds(), 10))
	}
	if c.Escaped {
		q.Set("breaks", "1")
	}
	if c.ReaderAcks {
		q.Set("ahead", "1")
	}
	if c.OnSessions != nil {
		q.Set("sessions", "1")
	}
	if len(c.Refresh) > 0 {
		q.Set("refresh", strings.Join(c.Refresh, ","))
		if c.ClearIn != "" {
			q.Set("clearIn", c.ClearIn)
		}
		if c.ClearListed {
			q.Set("clearListed", "1")
		}
	}
	return q.Encode()
}

// alive は、watch を続けるか（--host のプロセスと、起動したときの親の列が居て、行を標準出力に書くなら、その読み手が居る間）
func (c *watchCmd) alive() func() bool {
	ancestors := ancestorsAlive()
	printing := len(deliverCommand(c.Deliver)) == 0
	return func() bool {
		if c.Enough != nil && c.Enough() && !c.busy() {
			return false
		}
		return ancestors() && (c.Host == "" || process.Alive(c.Host)) && (!printing || stdoutRead())
	}
}

func (c *watchCmd) busy() bool { return c.Busy != nil && c.Busy() }

// watchOnce は、常駐 s の起こす知らせ（問い合わせ query）につなぎ、切れるまで、届いた知らせを d で渡して、結果を常駐に返す。alive が false になったか、relink に合図が来たら終える。
// つながったら、切れるまでの ctx で connected を呼ぶ（別の goroutine）。onSessions・onRefresh が非 nil なら event: sessions・event: refresh も渡す
func watchOnce(s *home.Server, query string, alive func() bool, d deliverer, relink <-chan struct{}, connected func(ctx context.Context, s *home.Server), onSessions func([]string), onRefresh func(ctx context.Context, s *home.Server, r aiwire.WatchRefresh)) error {
	res, err := request(s, http.MethodGet, aiwire.WatchPath+"?"+query, nil, 0, nil)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("watch: %s", res.Status)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go connected(ctx, s)
	go func() {
		select {
		case <-ctx.Done():
		case <-relink:
			res.Body.Close()
		}
	}()
	var handleRefresh func(aiwire.WatchRefresh)
	if onRefresh != nil {
		handleRefresh = func(r aiwire.WatchRefresh) {
			onRefresh(ctx, s, r)
		}
	}
	return readWatch(res.Body, alive, func(w aiwire.WakeOut) {
		result := d.deliver(w)
		if result == deliverLater {
			return
		}
		if status := sendAck(s, w, result); status == http.StatusBadRequest && result == aiwire.WakeWoken {
			sendAck(s, w, aiwire.WakeAbsent) // woken を知らない古い常駐。absent でも、中身は次の呼び出しの結果で渡る
		}
	}, onSessions, handleRefresh)
}

// sendAck は、知らせ w の結果 result を常駐 s に返し、答えの HTTP の状態を返す（届かなければ 0）
func sendAck(s *home.Server, w aiwire.WakeOut, result string) int {
	r, err := request(s, http.MethodPost, aiwire.WatchAckPath, ackBody(w.Line, w.ID, result), 10*time.Second, nil)
	if err != nil {
		return 0
	}
	r.Body.Close()
	return r.StatusCode
}

func (c *watchCmd) onConnected(ctx context.Context, s *home.Server) {
	if c.OnConnected != nil {
		go c.OnConnected(ctx, s)
	}
	c.tellOpened(ctx, s)
}

// openedLook は、AI のプログラムが今開いている会話の調べ方
type openedLook struct {
	// sessions は、今開いている会話のセッション id（伝えるたびに調べる。確かめられなければ空）
	sessions func() []string
	// waits は、通り道がつながってから調べるまでの間（続けて待つ）
	waits []time.Duration
	// endWithHost は、会話が AI のプログラムのプロセスと一緒に終わるか
	endWithHost bool
}

// tellOpened は、通り道がつながった常駐 s に、AI のプログラムが今開いている会話を Opened の waits の間をおいて伝える（aiwire.OpenedPath）。ctx が終わったら終える。
// 同じ会話も伝え直す: 閉じたばかりの前のプロセスの通り道がまだつながっている間は、常駐は参加者を移さない
func (c *watchCmd) tellOpened(ctx context.Context, s *home.Server) {
	look := c.Opened
	if look == nil || c.Host == "" {
		return
	}
	for _, wait := range look.waits {
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		sessions := look.sessions()
		if len(sessions) == 0 {
			continue
		}
		body, _ := json.Marshal(aiwire.Opened{Host: c.Host, HostSpace: process.Space(), Sessions: sessions, EndWithHost: look.endWithHost})
		if r, err := request(s, http.MethodPost, aiwire.OpenedPath, body, 10*time.Second, nil); err == nil {
			r.Body.Close()
		}
	}
}

// ackBody は、通り道 line の知らせ id の結果 result を常駐に返す本文
func ackBody(line int64, id, result string) []byte {
	body, _ := json.Marshal(aiwire.WakeAck{Line: line, ID: id, Result: result})
	return body
}

// watchAck は、通り道 line の知らせ id の結果 result を、行を読んだ側（ReaderAcks）に代わって常駐に返す。届かなければ誤りを返す（読んだ側が返し直す）
func watchAck(line int64, id, result string, api hookAPI) error {
	if api == nil {
		return errors.New("matomezu is not running")
	}
	_, err := api(ackBody(line, id, result))
	return err
}

// readWakes は、SSE の流れ r の wake の知らせを 1 つずつ on に渡す（ほかの知らせは読み捨てる）。行を読むたびに still を聞き、偽なら終える（keep が間を置いて届く）
func readWakes(r io.Reader, still func() bool, on func(aiwire.WakeOut)) error {
	return readWatch(r, still, on, nil, nil)
}

// readWatch は、SSE の流れ r の wake を on に、sessions を onSessions に、refresh を onRefresh に渡す（ほかの知らせは読み捨てる）
func readWatch(r io.Reader, still func() bool, on func(aiwire.WakeOut), onSessions func([]string), onRefresh func(aiwire.WatchRefresh)) error {
	scan := bufio.NewScanner(r)
	scan.Buffer(make([]byte, 64*1024), 1<<20)
	name := ""
	for scan.Scan() && still() {
		line := scan.Text()
		switch {
		case strings.HasPrefix(line, "event: "):
			name = strings.TrimPrefix(line, "event: ")
		case strings.HasPrefix(line, "data: ") && name == "wake":
			var w aiwire.WakeOut
			if json.Unmarshal([]byte(strings.TrimPrefix(line, "data: ")), &w) == nil && w.Text != "" {
				on(w)
				if !still() {
					return nil // 次の行を待たずに終える（終わる watch に流れた物は捨てられる）
				}
			}
		case strings.HasPrefix(line, "data: ") && name == "sessions" && onSessions != nil:
			var ws aiwire.WatchSessions
			if json.Unmarshal([]byte(strings.TrimPrefix(line, "data: ")), &ws) == nil {
				onSessions(ws.Sessions)
			}
		case strings.HasPrefix(line, "data: ") && name == "refresh" && onRefresh != nil:
			var wr aiwire.WatchRefresh
			if json.Unmarshal([]byte(strings.TrimPrefix(line, "data: ")), &wr) == nil && wr.Mode != "" {
				onRefresh(wr)
			}
		case line == "":
			name = ""
		}
	}
	return scan.Err()
}

// printDeliverer は、標準出力に書いて渡す（書けたら渡せた）。escaped なら知らせ 1 つを JSON の文字列の 1 行で書く。
// readerAcks なら、読む側が結果を返すのに要る値を添えた 1 行で書き、結果は返さない
type printDeliverer struct {
	out        io.Writer
	escaped    bool
	readerAcks bool
}

// readerWake は、readerAcks で書く 1 行
type readerWake struct {
	Line int64    `json:"line"`
	ID   string   `json:"id"`
	Text string   `json:"text"`
	With []string `json:"with,omitempty"`
}

func (p printDeliverer) deliver(w aiwire.WakeOut) string {
	text := w.Text
	switch {
	case p.readerAcks:
		b, _ := json.Marshal(readerWake{Line: w.Line, ID: w.ID, Text: w.Text, With: w.With})
		text = string(b)
	case p.escaped:
		b, _ := json.Marshal(text)
		text = string(b)
	}
	if _, err := fmt.Fprintln(p.out, text); err != nil {
		return aiwire.WakeFailed
	}
	if p.readerAcks {
		return deliverLater
	}
	return aiwire.WakeDelivered
}

func (printDeliverer) close() {}

// commandDeliverer は、知らせごとに渡すコマンドを起動して渡す
type commandDeliverer struct{ args []string }

func (c commandDeliverer) deliver(w aiwire.WakeOut) string {
	ctx, cancel := context.WithTimeout(context.Background(), deliverTimeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, c.args[0], c.args[1:]...)
	cmd.Env = append(os.Environ(), "MATOMEZU_SESSION="+w.Session, "MATOMEZU_WAKE_ID="+w.ID)
	cmd.Stdin = strings.NewReader(w.Text)
	cmd.Stdout = os.Stderr
	cmd.Stderr = os.Stderr
	err := cmd.Run()
	var exit *exec.ExitError
	switch {
	case err == nil:
		return aiwire.WakeDelivered
	case errors.As(err, &exit) && exit.ExitCode() == deliverAbsentExit:
		return aiwire.WakeAbsent
	case errors.As(err, &exit) && exit.ExitCode() == deliverWokenExit:
		return aiwire.WakeWoken
	default:
		return aiwire.WakeFailed
	}
}

func (commandDeliverer) close() {}

// residentDeliverer は、渡すコマンドを立てたままにして、1 行の JSON でやり取りする。止まっていれば次の知らせのときに起動し直す
type residentDeliverer struct {
	args    []string
	cmd     *exec.Cmd
	in      io.WriteCloser
	answers chan string
}

func (r *residentDeliverer) start() error {
	cmd := exec.Command(r.args[0], r.args[1:]...)
	in, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	cmd.Stderr = os.Stderr
	if err := cmd.Start(); err != nil {
		return err
	}
	answers := make(chan string)
	go func() {
		scan := bufio.NewScanner(out)
		for scan.Scan() {
			answers <- scan.Text()
		}
		close(answers)
	}()
	r.cmd, r.in, r.answers = cmd, in, answers
	return nil
}

func (r *residentDeliverer) deliver(w aiwire.WakeOut) string {
	if r.cmd == nil {
		if err := r.start(); err != nil {
			return aiwire.WakeFailed
		}
	}
	line, _ := json.Marshal(map[string]string{"id": w.ID, "session": w.Session, "text": w.Text})
	if _, err := r.in.Write(append(line, '\n')); err != nil {
		r.close()
		return aiwire.WakeFailed
	}
	deadline := time.After(deliverTimeout)
	for {
		select {
		case answer, ok := <-r.answers:
			if !ok {
				r.close()
				return aiwire.WakeFailed
			}
			var got struct{ ID, Result string }
			if json.Unmarshal([]byte(answer), &got) != nil || got.ID != w.ID {
				continue
			}
			switch got.Result {
			case aiwire.WakeDelivered, aiwire.WakeAbsent, aiwire.WakeWoken:
				return got.Result
			default:
				return aiwire.WakeFailed
			}
		case <-deadline:
			r.close()
			return aiwire.WakeFailed
		}
	}
}

func (r *residentDeliverer) close() {
	if r.cmd == nil {
		return
	}
	_ = r.in.Close()
	_ = r.cmd.Process.Kill()
	_ = r.cmd.Wait()
	r.cmd = nil
}

// postRefreshAck は、watch で受けたリフレッシュがうまくいかなかった事を常駐 s へ返し、届いたかを返す
func postRefreshAck(s *home.Server, session, mode, result string) bool {
	return session != "" && postTold(s, aiwire.RefreshAckPath, aiwire.RefreshAck{Session: session, Mode: mode, Result: result})
}

// 知らせの watch のコマンドが、動かした AI に向けて書く文
const (
	watchRunningText = "The watch command of this conversation is already running."
	watchEndsText    = "The watch command ends now: start it again the same way."
)

// startWatchText は、起こす知らせの watch のコマンド command を、how のとおりに動かすよう AI に伝える文
func startWatchText(command, how string) string {
	return fmt.Sprintf("matomezu cannot wake this conversation now: its notices wait until your next matomezu call. "+
		"Before you end this turn, start `%s` %s, and leave it running (do not wait for it to end). "+
		"A line it prints means that a notice waits for you.", command, how)
}

// wakesStoppedText は、起こす知らせを会話に渡す watch が、立て直しても why で終わり続けるときに、AI に伝える文（部品は自分で立て直し続ける）。
// why は終わった訳（プロセスの出した文のことがあるので、1 行にする）、fix は、それでも続かないときに利用者がする操作（AI のプログラムごとに、その側が渡す）
func wakesStoppedText(why, fix string) string {
	return aiwire.NoticeHead + "matomezu's notices (such as what the user does on the matomezu screen for you, and messages from other AIs) do not reach this conversation by themselves now: the program that brings them keeps stopping (" + strings.Join(strings.Fields(why), " ") + "). matomezu keeps trying to start it again. Tell the user, in the user's language, what happened, and what to do if this goes on: " + fix
}

// appendLog は、保管庫フォルダ dir のログ file に、時刻を付けた 1 行 line を足す（書けなければ捨てる）
func appendLog(dir, file, line string) {
	f, err := os.OpenFile(filepath.Join(dir, file), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	defer f.Close()
	fmt.Fprintf(f, "%s %s\n", time.Now().UTC().Format(time.RFC3339), line)
}
