package main

// matomezu run <AI の名前>: AI のプログラムを matomezu の疑似端末の中で起動する（中身は internal/ptyrun、AI ごとの事情は clients/<AI の名前>）。
// 中のフックは、matomezu run にターンの様子を知らせ、渡すコマンドは、起こす知らせを matomezu run に頼んでCLIプロンプトに打たせる

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"slices"
	"strconv"
	"sync"
	"time"

	codexprogram "github.com/umaxyon/matomezu/clients/codex/program"
	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/ptyrun"
)

type runCmd struct {
	Program string   `arg:"" enum:"codex" help:"The AI program to start: codex."`
	Args    []string `arg:"" optional:"" passthrough:"" help:"The AI program's own options and arguments, passed to it as they are."`
}

// Run は、AI のプログラムを疑似端末の中で起動し、終わったらその終わりの値で終える。
// 中のフックが AI のプログラムのプロセス id を知らせたら、その起こす知らせの watch（watch に --host を足したコマンド）を子として立てる
func (c runCmd) Run() error {
	var args, watch, clears []string
	var notice func(body string) ptyrun.Event
	switch c.Program {
	case "codex":
		args, watch, clears = codexprogram.RunCommand(c.Args), codexprogram.WatchArgs, codexprogram.ClearCommands
		notice = func(body string) ptyrun.Event { return ptyrun.Event(codexprogram.NoticeEvent(body)) }
	default:
		return fmt.Errorf("matomezu run does not know %q", c.Program)
	}
	dir, err := home.RunDir()
	if err != nil {
		return err
	}
	w := &runWatch{args: watch}
	code, err := ptyrun.Run(args, dir, ptyrun.Options{
		Clears:  clears,
		Watches: true,
		Noted:   func(_ ptyrun.Event, _, host string) { w.start(host) },
		Notice:  notice,
	})
	w.stop()
	if err != nil {
		return err
	}
	os.Exit(code)
	return nil
}

// runWatch は、matomezu run が立てる、中の AI のプログラムの起こす知らせの watch。
// matomezu の本体が入れ替わると watch は起動し直すので、matomezu run の中（同じプロセス）でなく子のプロセスで動かす
type runWatch struct {
	args []string
	once sync.Once
	cmd  *exec.Cmd
	mu   sync.Mutex
}

// start は、AI のプログラムのプロセス id host が分かった最初の 1 度だけ、watch を立てる（出力は捨てる: 利用者の端末は AI のプログラムが使う）
func (w *runWatch) start(host string) {
	if host == "" {
		return
	}
	w.once.Do(func() {
		cmd := exec.Command(selfExecutable(), append(slices.Clone(w.args), "--host", host)...)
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

// ancestorPIDs は、プロセス self の親たち（近い順）。親が子より後に起動した（プロセス id が使い回された）所で止める
func ancestorPIDs(self int, table procTable) []int {
	child, ok := table(self)
	if !ok {
		return nil
	}
	var pids []int
	for range maxAncestry {
		parent := child.parent
		if parent <= 1 {
			break
		}
		p, ok := table(parent)
		if !ok || p.started > child.started {
			break
		}
		pids = append(pids, parent)
		child = p
	}
	return pids
}

// runHost は、このプロセスが matomezu run の疑似端末の中なら、そのソケットのパスと、たどった AI のプログラムのプロセス id host（matomezu run より下に
// たどれたときだけ。共有の常駐の下のプロセスのように、matomezu run の外の AI のプログラムを名指さないように。でなければ空）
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
	// clearing は、matomezu run が会話を空にしてから打つ頼みを待っているか（下書きが消えるのを待っているなど）
	clearing bool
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
		r.can, r.clearing = got.Can, got.Clearing
	}
	return r
}

// notify は、フックの出来事 event（セッション id session）を matomezu run に知らせる（中でない・届かなくても黙って続ける）
func (r runPlace) notify(event, session string) {
	if r.socket == "" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = ptyrun.Notify(ctx, r.socket, ptyrun.Event(event), session, r.host)
}

// clears は、matomezu run が会話を空にしてから文を打てるか（AI のプログラムがたどれないときは、その会話の物と言えないので空にしない）
func (r runPlace) clears() bool {
	return r.host != "" && slices.Contains(r.can, ptyrun.CanClear)
}

// typeAfterClear は、matomezu run に、セッション session の会話を空にするコマンド clear を打ち、間 wait を置いてから text を打つよう頼む（頼めなければ黙って続ける）。
// clear は、このフックのプロセスが終わってから打たれる（AI のプログラムがターンを終えてから）
func (r runPlace) typeAfterClear(session, clear string, wait time.Duration, text string) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = ptyrun.TypeAfterClear(ctx, r.socket, session, clear, wait, text, os.Getpid())
}

// runHello は、ソケット socket の matomezu run ができる事と、会話を空にする頼みを待っているか（答えなければ無し）
func runHello(socket string) ptyrun.HelloReply {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	hi, _ := ptyrun.Hello(ctx, socket)
	return hi
}
