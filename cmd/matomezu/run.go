package main

// matomezu run <AI の名前>: AI のプログラムを起動する（AI ごとの事情は clients/<AI の名前>）。
// プラグインが起こす知らせを会話に直に渡せる AI のプログラムは、そのまま起動する（startDirect）。ほかは matomezu の疑似端末の中で起動する（中身は internal/ptyrun）。
// 疑似端末の中のフックは、matomezu run にターンの様子を知らせ、渡すコマンドは、起こす知らせを matomezu run に頼んでCLIプロンプトに打たせる

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/ptyrun"
)

type runCmd struct {
	Program string   `arg:"" enum:"${runnableNames}" help:"The AI program to start: ${runnableAIs}."`
	Args    []string `arg:"" optional:"" passthrough:"" help:"The AI program's own options and arguments, passed to it as they are."`
}

// endRunFlags は、matomezu run の AI の名前のあとに、引数の区切り -- を足す。
// 足さないと、AI のプログラムに渡す --help と --version を、matomezu の物と読む。足した区切りは AfterApply が外す
func endRunFlags(args []string) []string {
	if len(args) < 3 || args[0] != "run" || strings.HasPrefix(args[1], "-") {
		return args
	}
	return slices.Insert(slices.Clone(args), 2, "--")
}

// AfterApply は、endRunFlags が足した区切りを外す（利用者が書いた -- は、そのあとに残る）
func (c *runCmd) AfterApply() error {
	if len(c.Args) > 0 && c.Args[0] == "--" {
		c.Args = c.Args[1:]
	}
	return nil
}

// Run は、AI のプログラムを起動し、終わったらその終わりの値で終える。疑似端末の中で起動する物は ptyProgram の start、そのまま起動する物は startDirect
func (c runCmd) Run() error {
	client, ok := aiClientNamed(c.Program)
	if !ok || client.run == nil {
		return fmt.Errorf("matomezu run does not know %q", c.Program)
	}
	run := client.run
	if run.check != nil {
		if err := run.check(); err != nil {
			return err
		}
	}
	command := run.command(c.Args)
	start := startDirect
	if run.pty != nil {
		start = run.pty.start
	}
	if err := start(command); !errors.Is(err, exec.ErrNotFound) {
		return err
	}
	return fmt.Errorf("the command %s was not found. Install %s for the terminal. If you use its desktop app, open a new conversation in the app", command[0], client.title)
}

// dropEntryEnv は、matomezu の npm の入口がこのプロセスに伝えた環境変数を外す。
// AI のプログラムに継がれると、その中で動く別の matomezu が、自分の入口の物と取り違える
func dropEntryEnv() {
	for _, name := range []string{entryPIDEnv, packageDirEnv} {
		_ = os.Unsetenv(name)
	}
}

// start は、コマンド command の AI のプログラムを疑似端末の中で起動し、終わったらその終わりの値で終える。
// 中のフックが AI のプログラムのプロセス id を知らせたら、その起こす知らせの watch（watch に --host を足したコマンド）を子として立てる。
// 利用者が許可の問いに答えるキーを押したら、常駐に知らせる（鳥の許可待ちの印を下ろす。AI のプログラムのフックには、許したときの物が無い）
func (run *ptyProgram) start(command []string) error {
	if _, err := lookOwnPath(command[0]); errors.Is(err, exec.ErrNotFound) {
		return err
	}
	dir, err := home.RunDir()
	if err != nil {
		return err
	}
	w := &runWatch{args: run.watch}
	var reopened func(host string) string
	if run.reopened != nil {
		reopened = func(host string) string {
			session := run.reopened(host)
			w.reopen(session)
			return session
		}
	}
	dropEntryEnv()
	code, err := ptyrun.Run(command, dir, ptyrun.Options{
		Clears:            run.clears,
		Keeps:             run.keeps,
		PromptShown:       run.promptShown,
		InterruptIdles:    run.interruptIdles,
		ManyConversations: run.many,
		Watches:           true,
		Noted:             func(_ ptyrun.Event, _, host string) { w.start(host) },
		Reopened:          reopened,
		Notice:            run.notice,
		Answered: func(session string) {
			serverPorts().SendContextUse(agenthook.Input{SessionID: session, Host: w.hostID(), HookEventName: agenthook.PermissionAnsweredName}, nil)
		},
		Newline:  run.newline,
		Replaced: exeReplaced(),
	})
	w.stop()
	if err != nil {
		return err
	}
	os.Exit(code)
	return nil
}

// aiRun は、matomezu run での AI のプログラムの起動の仕方: 起動する実行ファイルと引数（command。args は利用者が続けて書いた引数）
type aiRun struct {
	// onlyOn は、matomezu run で起動できる OS の名前（どの OS でも起動できるなら空。help に書く）
	onlyOn string
	// check は、起動する前に、この OS で使えるかと部品を確かめる（nil なら調べない）
	check   func() error
	command func(args []string) []string
	// pty は、疑似端末の中で起動するときの事情（nil なら、疑似端末で包まず、そのまま起動する）
	pty *ptyProgram
}

// asTyped は、利用者が続けて書いた引数のほかに何も足さない、コマンド name の起動（aiRun の command）
func asTyped(name string) func(args []string) []string {
	return func(args []string) []string { return append([]string{name}, args...) }
}

// ptyProgram は、matomezu run が疑似端末の中で起動する AI のプログラムの事情: 起こす知らせの watch の、matomezu の実行ファイルに続く引数（watch。--host を足す）、会話を空にするコマンド（clears）、会話を替えないコマンド（keeps）、画面から CLIプロンプトが空かの読み方（promptShown）、中のフックの知らせの読み方（notice）、割り込みにフックが来ないか（interruptIdles）
type ptyProgram struct {
	watch       []string
	clears      []string
	keeps       []string
	promptShown func(rows []string) bool
	// reopened は、AI のプログラムのプロセス id host が開き直した前の会話のセッション id を調べる（ptyrun.Options.Reopened。nil なら調べない）。watch には --opened で渡す
	reopened func(host string) string
	notice   func(body string) ptyrun.Event
	// newline は、文の改行を打つキー（ptyrun.Options.Newline）
	newline ptyrun.Newline
	// interruptIdles は、割り込まれたターンの終わりにフックが来ない（ptyrun.Options.InterruptIdles）
	interruptIdles bool
	// many は、いくつもの会話を同時に動かす（ptyrun.Options.ManyConversations）
	many bool
}

// runWatch は、matomezu run が立てる、中の AI のプログラムの起こす知らせの watch。
// matomezu の本体が入れ替わると watch は起動し直すので、matomezu run の中（同じプロセス）でなく子のプロセスで動かす
type runWatch struct {
	args []string
	once sync.Once
	cmd  *exec.Cmd
	host string // AI のプログラムのプロセス id（分かるまで空）
	// reopened は、AI のプログラムが開き直した前の会話のセッション id（無ければ空）
	reopened string
	mu       sync.Mutex
}

// hostID は、中のフックが知らせた AI のプログラムのプロセス id（まだ分からなければ空）
func (w *runWatch) hostID() string {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.host
}

// reopen は、AI のプログラムが前の会話 session を開き直したと覚える（start より先に呼ぶ）
func (w *runWatch) reopen(session string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.reopened = session
}

// arguments は、AI のプログラムのプロセス id host の watch の、matomezu の実行ファイルに続く引数
func (w *runWatch) arguments(host string) []string {
	args := append(slices.Clone(w.args), "--host", host)
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.reopened != "" {
		args = append(args, "--opened", w.reopened)
	}
	return args
}

// start は、AI のプログラムのプロセス id host が分かった最初の 1 度だけ、watch を立てる（出力は捨てる: 利用者の端末は AI のプログラムが使う）
func (w *runWatch) start(host string) {
	if host == "" {
		return
	}
	w.mu.Lock()
	w.host = host
	w.mu.Unlock()
	w.once.Do(func() {
		cmd := exec.Command(selfExecutable(), w.arguments(host)...)
		if cmd.Start() != nil {
			return
		}
		go func() { _ = cmd.Wait() }()
		w.mu.Lock()
		w.cmd = cmd
		w.mu.Unlock()
	})
}

// stop は、立てた watch を止める（watch は AI のプログラムが終われば自分でも終える）
func (w *runWatch) stop() {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.cmd != nil {
		_ = w.cmd.Process.Kill()
	}
}

// runSocket は、このプロセスが matomezu run の疑似端末の中で動いているなら、そのソケットのパス（でなければ空）。
// 親をたどって、matomezu run のソケットがあるプロセスを探す（環境変数は使わない。internal/ptyrun の wire.go）。置き場が無ければ、たどらずに空
func runSocket() string {
	dir, err := home.RunDir()
	if err != nil {
		return ""
	}
	return ptyrun.FindSocket(dir, func() []int { return ancestorPIDs(os.Getpid(), osProcTable) })
}

// typedMost は、このプロセスの渡す起こす知らせの字数の上限（matomezu run の疑似端末に打つときだけの物。0 は上限なし）
func typedMost() int {
	if runSocket() == "" {
		return 0
	}
	return ptyrun.MaxNotice
}

// ancestorPIDs は、プロセス self の親たち（近い順）。親がもう居ない（プロセス id が使い回されたときも）所で止める
func ancestorPIDs(self int, table procTable) []int {
	pids, _, _ := ancestry(self, table)
	return pids
}

// ancestry は、ancestorPIDs の列と、根まで全部たどれたか（topProcess に着いたら、根に着いたのと同じ）。親がもう居なくて止まったなら、その親の id が gone（でなければ 0）
func ancestry(self int, table procTable) (pids []int, whole bool, gone int) {
	end, gone := walkAncestors(self, table, func(pid int, p procInfo) bool {
		pids = append(pids, pid)
		return !topProcess(p.name)
	})
	return pids, end == walkRoot || end == walkStopped, gone
}

// outsideRun は、このプロセスが matomezu run の外で動いていると言い切れるか（確かめられなければ偽）
func outsideRun() bool {
	dir, err := home.RunDir()
	if err != nil {
		return false
	}
	pids, whole := rootLine(os.Getpid(), procTableNow(), goneParentIsRoot)
	return whole && ptyrun.Outside(dir, pids)
}

// rootLine は、プロセス self の親たちと、根までたどれたか。
// goneIsRoot なら、もう居ない親を根とみなし、その id も列に入れる（matomezu run が片付けずに終わっていれば、その id のソケットが残っている）。
// その id は、ほかのプロセスが使っていることがあるので、つなぐ相手を探す ancestorPIDs の列には入れない
func rootLine(self int, table procTable, goneIsRoot bool) ([]int, bool) {
	pids, whole, gone := ancestry(self, table)
	if goneIsRoot && gone != 0 {
		return append(pids, gone), true
	}
	return pids, whole
}

// runHost は、このプロセスが matomezu run の疑似端末の中なら、そのソケットのパスと、たどった AI のプログラムのプロセス id host（matomezu run より下に
// たどれたときだけ。Codex の共有の app-server の下のプロセスのように、matomezu run の外の AI のプログラムを名指さないように。でなければ空）
func runHost() (socket, host string) {
	dir, err := home.RunDir()
	if err != nil {
		return "", ""
	}
	ancestors := ancestorPIDs(os.Getpid(), osProcTable)
	socket = ptyrun.FindSocket(dir, func() []int { return ancestors })
	if socket == "" {
		return "", ""
	}
	return socket, hostBelow(hostProcess(), socket, ancestors)
}

// hostBelow は、プロセス id host が、親の列 ancestors（近い順）で、ソケット socket の matomezu run より手前にあれば host（でなければ空）
func hostBelow(host, socket string, ancestors []int) string {
	pid, err := strconv.Atoi(host)
	if err != nil {
		return ""
	}
	run := ptyrun.SocketPid(socket)
	if run == 0 {
		return ""
	}
	at, below := slices.Index(ancestors, pid), slices.Index(ancestors, run)
	if at < 0 || below < 0 || at >= below {
		return ""
	}
	return host
}

// runPlace は、フックが見た matomezu run（中でなければゼロ値）
type runPlace struct {
	socket string       // matomezu run のソケット
	host   string       // matomezu run より下にたどれた AI のプログラムのプロセス id（たどれなければ空）
	can    []ptyrun.Can // matomezu run ができる事
	// pending は、matomezu run が会話のクリアかコンパクトの頼みを待っているか（下書きが消えるのを待っている・会話のコンパクトが済むのを待っているなど）
	pending bool
}

// findRun は、このプロセスが matomezu run の中なら、その matomezu run（できる事は訊かない。訊くのは asked）
func findRun() runPlace {
	socket, host := runHost()
	return runPlace{socket: socket, host: host}
}

// asked は、matomezu run r に、できる事と会話を空にする頼みを待っているかを訊いた物（中でなければそのまま）
func (r runPlace) asked() runPlace {
	if r.socket != "" {
		got := runHello(r.socket)
		r.can, r.pending = got.Can, got.Pending
	}
	return r
}

// notify は、フックの出来事 event（セッション id session、ターンの id turn）を matomezu run に知らせる（中でない・届かなくても黙って続ける）
func (r runPlace) notify(event, session, turn string) {
	if r.socket == "" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = ptyrun.Notify(ctx, r.socket, ptyrun.Event(event), session, turn, r.host)
}

// missed は、matomezu run r が、ターン turn のフックを 1 つも聞いていないか（中でない・答えない・分からないなら偽）
func (r runPlace) missed(turn string) bool {
	if r.socket == "" {
		return false
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	return ptyrun.TurnMissed(ctx, r.socket, turn)
}

// away は、利用者が端末の前にいないと matomezu run が分かるか（中でない・答えない・分からないなら偽）
func (r runPlace) away() bool { return r.socket != "" && runHello(r.socket).Away }

// clears は、matomezu run が会話を空にしてから文を打てるか（AI のプログラムがたどれないときは、その会話の物と言えないので空にしない）
func (r runPlace) clears() bool {
	return r.host != "" && slices.Contains(r.can, ptyrun.CanClear)
}

// compacts は、matomezu run の中で、会話のコンパクトのコマンドを打ち、済むまで待てるか
func (r runPlace) compacts() bool {
	return r.host != "" && slices.Contains(r.can, ptyrun.CanCompact)
}

// refreshModes は、matomezu run の中で、リフレッシュリクエストのどのやり方を AI のプログラムにさせられるか（clears・compacts）
func (r runPlace) refreshModes() []string {
	var modes []string
	if r.clears() {
		modes = append(modes, aiwire.RefreshClear)
	}
	if r.compacts() {
		modes = append(modes, aiwire.RefreshCompact)
	}
	return modes
}

// typeCompact は、matomezu run に、セッション session の会話を compact のやり方でコンパクトするよう頼む（頼めなければ黙って続ける。打つのは、このフックのプロセスが終わってから）
func (r runPlace) typeCompact(session string, compact ptyrun.Compact) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = ptyrun.TypeCompact(ctx, r.socket, session, compact, os.Getpid())
}

// typeAfterClear は、matomezu run に、セッション session の会話を clear のやり方で空にしてから text を打つよう頼む（頼めなければ黙って続ける）。
// 空にするコマンドは、このフックのプロセスが終わってから打たれ、断られたら（AI のプログラムがまだターンを終えていなければ）打ち直される
func (r runPlace) typeAfterClear(session string, clear ptyrun.Clear, text string) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = ptyrun.TypeAfterClear(ctx, r.socket, session, clear, text, os.Getpid())
}

// runHello は、ソケット socket の matomezu run ができる事と、会話を空にする頼みを待っているか（答えなければ無し）
func runHello(socket string) ptyrun.HelloReply {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	hi, _ := ptyrun.Hello(ctx, socket)
	return hi
}
