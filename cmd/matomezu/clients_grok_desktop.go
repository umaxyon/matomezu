package main

// Grok Build のアプリ（デスクトップ版）のコマンド（matomezu grok desktop ...）。端末の Grok のコマンドは clients_grok.go

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"sync"
	"time"

	grokdesktop "github.com/umaxyon/matomezu/clients/grok/desktop"
	grokprogram "github.com/umaxyon/matomezu/clients/grok/program"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/mcp"
	"github.com/umaxyon/matomezu/internal/process"
)

type grokDesktopCmd struct {
	MCP   grokDesktopMCPCmd   `cmd:"" name:"mcp" help:"Serve the MCP tools for the Grok Build app."`
	Hook  grokDesktopHookCmd  `cmd:"" hook:"" help:"The Grok Build app's hooks (the hook's JSON on stdin)."`
	Watch grokDesktopWatchCmd `cmd:"" help:"Print a line when a notice waits for this conversation (the AI keeps it running)."`
}

// grokDesktopDev は、アプリから呼ばれた実行ファイル exe が開発の常駐の物なら、その開発の常駐を使い、リポジトリの根を返す（無ければ空）。
// アプリは MCP を、開いているプロジェクトと関わりの無いフォルダで立て、環境変数も渡さない。フックや watch だけがフォルダで選ぶと
// MCP と別の常駐になるので、どれも実行ファイルだけで選ぶ（exeDevRoot）
func grokDesktopDev(exe string) string {
	root := exeDevRoot(exe)
	if root != "" {
		useDev(root)
	}
	return root
}

type grokDesktopMCPCmd struct{}

// Run は、アプリの MCP を出す。会話は、ツールを使う前のフックが、入力の形に出した引数に書き足す。
// 起こす知らせは、子のプロセスの watch（WatchArgs）がアプリごとに受ける。AI が動かす watch は会話の id だけを名乗るので、参加の送り先にも会話の id を添える（CallSession）
func (grokDesktopMCPCmd) Run() error {
	c := grokDesktopMCP()
	if root := grokDesktopDev(selfExecutable()); root != "" {
		c.DevDir = root
		c.serverFlags = devServerFlags(root)
	}
	return c.Run()
}

func grokDesktopMCP() mcpCmd {
	c := mcpCmd{
		ai:       grokprogram.Title,
		callArg:  mcp.CallArg{Name: grokdesktop.CallArg, Missing: grokdesktop.CallArgMissing, Shown: true, Written: func(call json.RawMessage) json.RawMessage { return desktopCallMarks().Take(call) }},
		sessions: true, CallSession: true, AiUi: "desktop",
		WatchArgs: grokdesktop.WatchArgs,
	}
	c.metaOwn = grokdesktop.CallOwn
	return c
}

type grokDesktopHookCmd struct {
	SessionStart grokDesktopSessionStartCmd `cmd:"" name:"session-start" help:"sessionStart: tell matomezu the conversation's model."`
	Prompt       grokDesktopPromptCmd       `cmd:"" help:"beforeSubmitPrompt: tell matomezu the user talked."`
	PreTool      grokDesktopPreToolCmd      `cmd:"" name:"pre-tool" help:"preToolUse: write the conversation into matomezu's calls, and look at the worktree of an edit."`
	PostTool     grokDesktopPostToolCmd     `cmd:"" name:"post-tool" help:"postToolUse: hand the AI the texts that wait for it."`
	PreCompact   grokDesktopPreCompactCmd   `cmd:"" name:"pre-compact" help:"preCompact: tell matomezu the conversation is compacted."`
	Stop         grokDesktopStopCmd         `cmd:"" help:"stop: tell matomezu the turn ended, and keep it going when texts wait for the AI."`
}

// AfterApply は、端末の Grok が ~/.cursor/hooks.json の行を動かしたら、何も出さずに終える（端末の Grok には、自分のプラグインのフックがある）。
// アプリのフックなら、使う常駐をここで決める（grokDesktopDev）
func (grokDesktopHookCmd) AfterApply() error {
	if inGrok() {
		os.Exit(0)
	}
	grokDesktopDev(selfExecutable())
	return nil
}

// liveDesktopHooks は、立っている常駐を使う、アプリのフックの口
func liveDesktopHooks() grokdesktop.Hooks {
	// アプリの 1 つのプロセスがいくつもの会話を持つので、プロセス id は名乗らない
	ports := liveHookPorts(nil)
	ports.RenameWorkspace = nil
	ports.RenameSession = grokdesktop.RenameSession
	return grokdesktop.Hooks{
		Ports: ports, Held: grokprogram.Held{Dir: grokHeldFolder()},
		Calls: desktopCallMarks(), Tools: mcp.ToolNames(), WatchText: desktopWatchText, AppWakes: desktopAppWakes,
	}
}

// desktopAppWakes は、アプリの MCP の側に、アプリに頼んで会話を起こすプロセスが今いるかと、いればそれが待ち始めた時
func desktopAppWakes() (since time.Time, wakes bool) {
	note, err := desktopWakeNote()
	if err != nil {
		return since, false
	}
	return note.Waking(process.Alive)
}

// desktopCallMarks は、アプリのフックが付け、アプリの MCP が確かめる印の置き場（どちらも grokDesktopDev で同じ常駐を選んだあとに呼ぶ）
func desktopCallMarks() grokdesktop.CallMarks {
	return grokdesktop.CallMarks{Dir: heldFolder("grok-call")}
}

func stdinDesktopInput() grokdesktop.Input { return grokdesktop.ReadInput(stdinHookBytes()) }

// desktopWatchText は、アプリの会話の AI に、起こす知らせの watch を動かすよう伝える文
func desktopWatchText() string {
	home, _ := os.UserHomeDir()
	return startWatchText(grokdesktop.WatchCommand, grokdesktop.WatchHow(home))
}

func answerDesktopHook(answer func(grokdesktop.Hooks, grokdesktop.Input) []byte) error {
	in := stdinDesktopInput()
	if in.ConversationID == "" {
		return nil
	}
	_, _ = os.Stdout.Write(answer(liveDesktopHooks(), in))
	return nil
}

type grokDesktopSessionStartCmd struct{}

func (grokDesktopSessionStartCmd) Run() error {
	return answerDesktopHook(grokdesktop.Hooks.SessionStart)
}

type grokDesktopPromptCmd struct{}

func (grokDesktopPromptCmd) Run(call partCall) error {
	return answerDesktopHook(func(h grokdesktop.Hooks, in grokdesktop.Input) []byte { return h.Prompt(in, call.newerPart()) })
}

type grokDesktopPreToolCmd struct{}

func (grokDesktopPreToolCmd) Run() error { return answerDesktopHook(grokdesktop.Hooks.PreTool) }

type grokDesktopPostToolCmd struct{}

func (grokDesktopPostToolCmd) Run() error { return answerDesktopHook(grokdesktop.Hooks.PostTool) }

type grokDesktopPreCompactCmd struct{}

func (grokDesktopPreCompactCmd) Run() error { return answerDesktopHook(grokdesktop.Hooks.PreCompact) }

type grokDesktopStopCmd struct{}

func (grokDesktopStopCmd) Run() error { return answerDesktopHook(grokdesktop.Hooks.Stop) }

type grokDesktopWatchCmd struct {
	Host string `hidden:"" help:"Process id of the app. Its MCP runs the command with it, to wake all its conversations through the app instead of printing lines."`
}

// Run は、このコマンドを動かした会話に知らせがあるたびに、決まり文を 1 行書く（中身は、AI の次の呼び出しの結果で渡る）。
// Host があれば、アプリの MCP の子として、そのアプリの会話のどれも、アプリに頼んで起こす
func (c grokDesktopWatchCmd) Run() error {
	grokDesktopDev(selfExecutable())
	if c.Host != "" {
		return wakeFromDesktopMCP(c.Host)
	}
	session := os.Getenv(grokdesktop.ConversationEnv)
	if session == "" {
		return errors.New("only the AI in the Grok Build app can run this command: the conversation is not known here")
	}
	if grokdesktop.AskWatchDue(session, false, runningAPI(aiwire.WatchDuePath)).Reaches {
		fmt.Println(watchRunningText)
		return nil
	}
	d := newDesktopDeliverer(os.Stdout)
	d.WaitForConnection()
	home, _ := os.UserHomeDir()
	daemon := grokdesktop.UserDaemon(home)
	refresher := newDesktopRefresher(
		func(ctx context.Context) ([]grokdesktop.Refresh, error) { return daemon.CanRefresh(ctx, home, session) },
		askDesktop(daemon, home),
	)
	w := refresher.watch()
	w.Session, w.Hand, w.Enough, w.OnConnected = session, d, d.Enough, d.connected
	return w.Run()
}

// wakeFromDesktopMCP は、アプリ（プロセス id host）の会話を起こす知らせを待ち、アプリに頼んで起こす。会話のクリアとコンパクトの頼みも受ける。
// 確かめていない版の間は待つ（アプリを開いた直後は、前の版が書かれていることがある）。使えないと分かったら終え、フックが AI に watch を勧める
func wakeFromDesktopMCP(host string) error {
	note, err := desktopWakeNote()
	if err != nil || !grokdesktop.WakeProven() {
		return err
	}
	parents := ancestorsAlive()
	for !note.Ready() {
		time.Sleep(watchRetry)
		if !parents() {
			return nil
		}
	}
	pid := strconv.Itoa(os.Getpid())
	if err := note.Open(pid); err != nil {
		return err
	}
	defer func() { _ = note.Close(pid, false) }()
	daemon := grokdesktop.UserDaemon(note.Home)
	refresher := newDesktopRefresher(
		func(context.Context) ([]grokdesktop.Refresh, error) { return grokdesktop.KnownRefreshes(note.Home) },
		askDesktop(daemon, note.Home),
	)
	wakes := &grokdesktop.Wakes{
		Daemon: daemon,
		Decorate: func(folders []string) grokdesktop.TurnDecoration {
			return grokdesktop.WakeDecoration(note.Home, os.Getenv("APPDATA"), folders)
		},
		Again: func(w aiwire.WakeOut) error {
			return watchAck(w.Line, w.ID, aiwire.WakeFailed, runningAPI(aiwire.WatchAckPath))
		},
		Failing: func(why error) { logDesktop("wake: " + why.Error()) },
		Closed: func(unsupported bool, why error) {
			logDesktop("wake: stopped: " + why.Error())
			_ = note.Close(pid, unsupported)
			refresher.cut() // 常駐から切れて、watch が終わる
		},
	}
	w := refresher.watch()
	w.Host, w.Hand, w.Enough = host, desktopWakes{wakes}, wakes.Done
	w.Opened = &openedLook{sessions: wakes.LookOpened, waits: grokdesktop.WakeOpenedWaits, every: grokdesktop.WakeLookEvery}
	return w.Run()
}

// desktopWakeNote は、アプリに頼んで起こすプロセスの書き留め
func desktopWakeNote() (grokdesktop.WakeNote, error) {
	h, err := openHome()
	if err != nil {
		return grokdesktop.WakeNote{}, err
	}
	user, err := os.UserHomeDir()
	return grokdesktop.WakeNote{File: filepath.Join(h.Dir, "grok-desktop-wake.json"), Home: user}, err
}

// desktopWakes は、アプリに頼んで起こす渡し方（アプリの MCP の子が使う）
type desktopWakes struct{ *grokdesktop.Wakes }

func (d desktopWakes) deliver(w aiwire.WakeOut) string {
	result, held := d.Deliver(w)
	if held {
		return aiwire.WakeHeld
	}
	return string(result)
}

func (desktopWakes) close() {}

// desktopCanMost は、頼めるやり方を調べる上限
const desktopCanMost = 3 * time.Second

// desktopRefresh は、会話 session への 1 つのやり方を daemon に頼む（text は、会話のクリアのあとに送る文）
type desktopRefresh func(ctx context.Context, session, text string) error

// askDesktop は、アプリの daemon への、やり方ごとの頼み方
func askDesktop(daemon grokdesktop.Daemon, home string) map[grokdesktop.Refresh]desktopRefresh {
	return map[grokdesktop.Refresh]desktopRefresh{
		grokdesktop.RefreshClear: func(ctx context.Context, session, text string) error {
			return daemon.Clear(ctx, session, text, grokdesktop.AutoReviewDecoration(home, os.Getenv("APPDATA")), grokdesktop.DefaultRefreshWaits)
		},
		grokdesktop.RefreshCompact: func(ctx context.Context, session, _ string) error {
			return daemon.Compact(ctx, session, grokdesktop.DefaultRefreshWaits)
		},
	}
}

// desktopRefresher は、watch が受けた会話のクリアとコンパクトの頼みを、アプリの裏の daemon に頼む
type desktopRefresher struct {
	can     func(ctx context.Context) ([]grokdesktop.Refresh, error) // 頼めるやり方（無ければ、その理由）
	ask     map[grokdesktop.Refresh]desktopRefresh
	runner  *refreshRunner
	relink  chan struct{} // できないと分かったとき、名乗りを下ろすためにつなぎ直す合図
	refused sync.Map      // daemon が呼び出しを知らなかったか、頼んでも効かなかったやり方（grokdesktop.Refresh）
}

func newDesktopRefresher(can func(context.Context) ([]grokdesktop.Refresh, error), ask map[grokdesktop.Refresh]desktopRefresh) *desktopRefresher {
	r := &desktopRefresher{can: can, ask: ask, relink: make(chan struct{}, 1)}
	r.runner = newRefreshRunner(r.do, logDesktop)
	// 待つ間に常駐が入れ替わることがあるので、結果は、そのとき立っている常駐に知らせる
	r.runner.ack = func(_ *home.Server, session, mode, result string) {
		tellRunning(func() bool { return postRefreshAck(runningServer(), session, mode, result) }, watchRetry)
	}
	r.runner.compacted = func(_ *home.Server, session string) {
		tellRunning(func() bool { return postCompacted(runningServer(), session) }, watchRetry)
	}
	return r
}

// watch は、会話のクリアとコンパクトの頼みを受ける watch
func (r *desktopRefresher) watch() *watchCmd {
	return &watchCmd{RefreshModes: r.modes, ClearIn: aiwire.ClearInSame, OnRefresh: r.handle, Relink: r.relink, Busy: r.runner.busy}
}

// cut は、常駐とのつなぎを切ってつなぎ直させる
func (r *desktopRefresher) cut() {
	select {
	case r.relink <- struct{}{}:
	default:
	}
}

// modes は、今できるリフレッシュリクエストのやり方（アプリに頼めて、頼み方 ask もある物）
func (r *desktopRefresher) modes() []string {
	ctx, cancel := context.WithTimeout(context.Background(), desktopCanMost)
	defer cancel()
	can, err := r.can(ctx)
	if err != nil {
		if !errors.Is(err, grokdesktop.ErrNoRefresh) {
			logDesktop("cannot ask to refresh: " + err.Error())
		}
		return nil
	}
	var modes []string
	for _, how := range can {
		if _, refused := r.refused.Load(how); !refused && r.ask[how] != nil {
			modes = append(modes, string(how))
		}
	}
	return modes
}

// handle は、頼み req を裏で始める。常駐とのつなぎが切れても、daemon は頼みを続けるので、待つのをやめない
func (r *desktopRefresher) handle(ctx context.Context, s *home.Server, req aiwire.WatchRefresh) {
	r.runner.handle(context.WithoutCancel(ctx), s, req)
}

func (r *desktopRefresher) do(ctx context.Context, req aiwire.WatchRefresh) refreshResult {
	how := grokdesktop.Refresh(req.Mode)
	ask := r.ask[how]
	if ask == nil {
		return refreshFailed
	}
	err := ask(ctx, req.Session, req.Text)
	if err == nil {
		return refreshDone
	}
	logDesktop(req.Mode + ": " + err.Error())
	if errors.Is(err, grokdesktop.ErrShortened) {
		return refreshShortened
	}
	if errors.Is(err, grokdesktop.ErrOthersMessage) {
		return refreshOvertaken
	}
	if grokdesktop.Unsupported(err) || errors.Is(err, grokdesktop.ErrNotCleared) {
		r.refused.Store(how, true)
		r.cut()
	}
	return refreshFailed
}

// tellRunningTries は、結果を常駐に知らせ直す回数の上限
const tellRunningTries = 20

// tellRunning は、tell で常駐に知らせる（届かなければ、間 again をおいて知らせ直す）
func tellRunning(tell func() bool, again time.Duration) {
	for range tellRunningTries {
		if tell() {
			return
		}
		time.Sleep(again)
	}
}

const desktopLogFile = "grok-desktop.log"

// logDesktop は、アプリの会話のクリアとコンパクトの失敗と、アプリに頼んで起こせなかった訳を、保管庫フォルダのログに残す（標準出力と標準エラーは AI が読むので、書かない）
func logDesktop(line string) {
	h, err := openHome()
	if err != nil {
		return
	}
	appendLog(h.Dir, desktopLogFile, line)
}

// desktopDeliverer は、1 行書いて起こす渡し方（AI が動かす watch が使う）
type desktopDeliverer struct{ *grokdesktop.WakingDeliverer }

func newDesktopDeliverer(out io.Writer) desktopDeliverer {
	return desktopDeliverer{grokdesktop.NewWakingDeliverer(out, watchEndsText)}
}

func (d desktopDeliverer) deliver(aiwire.WakeOut) string { return string(d.Deliver()) }

func (d desktopDeliverer) connected(context.Context, *home.Server) { d.StopWaiting() }

func (d desktopDeliverer) close() { d.StopWaiting() }
