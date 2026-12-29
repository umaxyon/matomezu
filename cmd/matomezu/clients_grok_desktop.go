package main

// Grok Build のアプリ（デスクトップ版）のコマンド（matomezu grok desktop ...）。端末の Grok のコマンドは clients_grok.go

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"sync"
	"time"

	grokdesktop "github.com/umaxyon/matomezu/clients/grok/desktop"
	grokprogram "github.com/umaxyon/matomezu/clients/grok/program"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/mcp"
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
// 起こす知らせの watch は会話の id だけを名乗るので、参加の送り先にも会話の id を添える（CallSession）
func (grokDesktopMCPCmd) Run() error {
	c := mcpCmd{
		ai:       grokprogram.Title,
		callArg:  mcp.CallArg{Name: grokdesktop.CallArg, Missing: grokdesktop.CallArgMissing, Shown: true},
		sessions: true, CallSession: true, AiUi: "desktop",
	}
	c.metaOwn = grokdesktop.CallOwn
	if root := grokDesktopDev(selfExecutable()); root != "" {
		c.DevDir = root
		c.serverFlags = devServerFlags(root)
	}
	return c.Run()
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
		Tools: mcp.ToolNames(), WatchText: desktopWatchText,
	}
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

type grokDesktopWatchCmd struct{}

// Run は、このコマンドを動かした会話に知らせがあるたびに、決まり文を 1 行書く（中身は、AI の次の呼び出しの結果で渡る）
func (grokDesktopWatchCmd) Run() error {
	grokDesktopDev(selfExecutable())
	session := os.Getenv(grokdesktop.ConversationEnv)
	if session == "" {
		return errors.New("only the AI in the Grok Build app can run this command: the conversation is not known here")
	}
	if grokdesktop.AskWatchDue(session, false, runningAPI(aiwire.WatchDuePath)).Reaches {
		fmt.Println(watchRunningText)
		return nil
	}
	d := &wakingDeliverer{out: os.Stdout, most: grokdesktop.WatchMost}
	d.waitForConnection()
	home, _ := os.UserHomeDir()
	daemon := grokdesktop.UserDaemon(home)
	refresher := newDesktopRefresher(
		func(ctx context.Context) ([]grokdesktop.Refresh, error) { return daemon.CanRefresh(ctx, home, session) },
		map[grokdesktop.Refresh]desktopRefresh{
			grokdesktop.RefreshClear: func(ctx context.Context, text string) error {
				return daemon.Clear(ctx, session, text, grokdesktop.AutoReviewDecoration(home, os.Getenv("APPDATA")), grokdesktop.DefaultRefreshWaits)
			},
			grokdesktop.RefreshCompact: func(ctx context.Context, _ string) error {
				return daemon.Compact(ctx, session, grokdesktop.DefaultRefreshWaits)
			},
		},
	)
	return (&watchCmd{
		OnConnected: d.connected,
		Session:     session, Hand: d, Enough: d.enough,
		RefreshModes: refresher.modes, ClearIn: aiwire.ClearInSame, OnRefresh: refresher.handle, Relink: refresher.relink, Busy: refresher.runner.busy,
	}).Run()
}

// desktopCanMost は、頼めるやり方を調べる上限
const desktopCanMost = 3 * time.Second

// desktopRefresh は、1 つのやり方を daemon に頼む（text は、会話のクリアのあとに送る文）
type desktopRefresh func(ctx context.Context, text string) error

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
	r.runner = newRefreshRunner(r.do, logDesktopRefresh)
	// 待つ間に常駐が入れ替わることがあるので、結果は、そのとき立っている常駐に知らせる
	r.runner.ack = func(_ *home.Server, session, mode, result string) {
		tellRunning(func() bool { return postRefreshAck(runningServer(), session, mode, result) }, watchRetry)
	}
	r.runner.compacted = func(_ *home.Server, session string) {
		tellRunning(func() bool { return postCompacted(runningServer(), session) }, watchRetry)
	}
	return r
}

// modes は、今できるリフレッシュリクエストのやり方（アプリに頼めて、頼み方 ask もある物）
func (r *desktopRefresher) modes() []string {
	ctx, cancel := context.WithTimeout(context.Background(), desktopCanMost)
	defer cancel()
	can, err := r.can(ctx)
	if err != nil {
		if !errors.Is(err, grokdesktop.ErrNoRefresh) {
			logDesktopRefresh("cannot ask to refresh: " + err.Error())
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
	err := ask(ctx, req.Text)
	if err == nil {
		return refreshDone
	}
	logDesktopRefresh(req.Mode + ": " + err.Error())
	if errors.Is(err, grokdesktop.ErrShortened) {
		return refreshShortened
	}
	if errors.Is(err, grokdesktop.ErrOthersMessage) {
		return refreshOvertaken
	}
	if grokdesktop.Unsupported(err) || errors.Is(err, grokdesktop.ErrNotCleared) {
		r.refused.Store(how, true)
		select {
		case r.relink <- struct{}{}:
		default:
		}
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

const desktopRefreshLogFile = "grok-desktop-refresh.log"

// logDesktopRefresh は、アプリの会話のクリアとコンパクトの失敗を、保管庫フォルダのログに残す（標準出力と標準エラーは AI が読むので、書かない）
func logDesktopRefresh(line string) {
	h, err := openHome()
	if err != nil {
		return
	}
	appendLog(h.Dir, desktopRefreshLogFile, line)
}

// 見張りの出力を読むのは Grok。通常の知らせとは違い、利用者に対処を伝えてもらう。
const desktopWatchWaiting = "matomezu: Tell the user in their language that the matomezu watch cannot connect to the daemon, so notices cannot arrive. " +
	"Ask them to check that the daemon is running. If they use Auto-Review in WSL, ask them to add `" + grokdesktop.WatchCommand +
	"` to Settings > Agents > Command Allowlist, stop this watch and join again in a new conversation. " +
	"This watch is still retrying. Do not change settings or start another watch."

// wakingDeliverer は、決まり文を 1 行書いて会話を起こす。most 回目には、動かし直すよう書き添える（そのあと watch を終える）
type wakingDeliverer struct {
	mu      sync.Mutex
	waiting *time.Timer
	out     io.Writer
	most    int
	woken   int
}

// 初回の接続だけを待つ。案内も Grok が出力で起きる回数に含める。
func (d *wakingDeliverer) waitForConnection() {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.waiting = time.AfterFunc(30*time.Second, func() {
		d.mu.Lock()
		defer d.mu.Unlock()
		if d.waiting != nil {
			d.waiting = nil
			d.wake(desktopWatchWaiting)
		}
	})
}

func (d *wakingDeliverer) connected(context.Context, *home.Server) { d.stopWaiting() }

func (d *wakingDeliverer) stopWaiting() {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.waiting != nil {
		d.waiting.Stop()
		d.waiting = nil
	}
}

func (d *wakingDeliverer) deliver(aiwire.WakeOut) string {
	// 接続時の処理は別の goroutine で、最初の知らせが先に来ることもある。
	d.stopWaiting()
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.wake(aiwire.WakeCallText)
}

// wake は mu を持って呼ぶ。
func (d *wakingDeliverer) wake(line string) string {
	if d.woken+1 >= d.most {
		line += " " + watchEndsText
	}
	if _, err := fmt.Fprintln(d.out, line); err != nil {
		return aiwire.WakeFailed
	}
	d.woken++
	return aiwire.WakeWoken
}

func (d *wakingDeliverer) enough() bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.woken >= d.most
}

func (d *wakingDeliverer) close() { d.stopWaiting() }
