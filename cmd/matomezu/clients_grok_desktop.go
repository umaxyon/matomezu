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
	"strings"
	"sync"
	"time"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/clients/agentio"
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

// desktopHooks は、アプリのフックが使う口（文の書き留めは、端末の Grok と同じ物を使う）
type desktopHooks struct {
	grokHooks
	renameSession func(session, title string)
}

// renameDesktopSession は会話に作業名を付ける。アプリが応じなくても参加や知らせを止めない。
func renameDesktopSession(session, title string) {
	home, err := os.UserHomeDir()
	if err != nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
	defer cancel()
	_ = grokdesktop.UserDaemon(home).SetSessionTitle(ctx, session, title)
}

func liveDesktopHooks() desktopHooks {
	// アプリの 1 つのプロセスがいくつもの会話を持つので、プロセス id は名乗らない
	live := liveGrokHooks()
	return desktopHooks{grokHooks: grokHooks{Ports: agenthook.Ports{API: live.API, Git: live.Git, Notes: live.Notes}, held: live.held}, renameSession: renameDesktopSession}
}

func stdinDesktopInput() grokdesktop.Input { return grokdesktop.ReadInput(stdinHookBytes()) }

// input は、フック event の入力 in を、AI を問わないフックの入力に読み替える
func (h desktopHooks) input(event string, in grokdesktop.Input) agenthook.Input {
	return agenthook.Input{
		SessionID: in.ConversationID, HookEventName: event, Model: in.ModelName(), Prompt: in.Prompt, ToolName: in.ToolName, ToolInput: in.ToolInput,
		Cwd: in.Folder(), RenameSession: h.renameSession, StopHookActive: in.Kept(), JoinedMax: grokprogram.JoinedMax,
	}
}

// talkSuffix は、利用者の会話（話しかけられたか、引き継ぎを見終えた会話）の印のファイルの名前の終わり（サブエージェントの親の会話を、ターンの id と見分ける）
const talkSuffix = ".talk"

func (h desktopHooks) remember(session string) {
	if name := grokprogram.HeldFile(session); name != "" && h.held != "" {
		_ = os.WriteFile(filepath.Join(h.held, name+talkSuffix), nil, 0o600)
	}
}

func (h desktopHooks) known(session string) bool {
	name := grokprogram.HeldFile(session)
	if name == "" || h.held == "" {
		return false
	}
	_, err := os.Stat(filepath.Join(h.held, name+talkSuffix))
	return err == nil
}

// movingSuffix は、作業フォルダを移そうとした会話の書き留め（grokdesktop.Moving）のファイルの名前の終わり
const movingSuffix = ".moving"

func (h desktopHooks) movingFile(session string) string {
	name := grokprogram.HeldFile(session)
	if name == "" || h.held == "" {
		return ""
	}
	return filepath.Join(h.held, name+movingSuffix)
}

// noteMoving は、会話が作業フォルダを移すツールを使う前なら、行き先を書き留める。移らずにほかのツールを使っていれば、書き留めを消す
func (h desktopHooks) noteMoving(in grokdesktop.Input) {
	file, to := h.movingFile(in.ConversationID), in.MovesTo()
	if file == "" || in.ParentOfTool(h.known) != "" {
		return
	}
	if to == "" {
		if m, ok := readMoving(file); ok && m.Stayed(time.Now()) {
			_ = os.Remove(file)
		}
		return
	}
	body, _ := json.Marshal(grokdesktop.Moving{From: in.ConversationID, To: to, At: time.Now()})
	_ = os.WriteFile(file, body, 0o600)
}

func readMoving(file string) (m grokdesktop.Moving, ok bool) {
	body, err := os.ReadFile(file)
	return m, err == nil && json.Unmarshal(body, &m) == nil
}

func (h desktopHooks) movings() (movings []grokdesktop.Moving) {
	if h.held == "" {
		return nil
	}
	files, _ := filepath.Glob(filepath.Join(h.held, "*"+movingSuffix))
	for _, file := range files {
		if m, ok := readMoving(file); ok {
			movings = append(movings, m)
		}
	}
	return movings
}

// carryNamed は、まだ知らない会話が、作業フォルダを移して作り直された物なら、前の会話を名指して参加者を移させ、閉じた watch を動かし直すよう書き留める。
// 利用者が同じフォルダで始めた会話と取り違えないよう、話しかけのフックからは呼ばない。常駐に届かなければ、次のフックで頼み直す
func (h desktopHooks) carryNamed(in grokdesktop.Input) {
	session := in.ConversationID
	if grokprogram.HeldFile(session) == "" || h.known(session) || in.ParentOfTool(h.known) != "" {
		return
	}
	from := grokdesktop.MovedFrom(in, h.movings(), time.Now())
	if from == "" {
		return
	}
	hook := h.input("UserPromptSubmit", in)
	hook.Prompt, hook.Woken, hook.Replaces, hook.JoinedApart = "", true, from, true
	var out strings.Builder
	agenthook.Talked(&out, hook, "", agenthook.FormatSplit, h.API(aiwire.TalkedPath))
	var split agenthook.TalkedSplit
	if json.Unmarshal([]byte(out.String()), &split) != nil || split.JoinedState == "" {
		return
	}
	h.remember(session)
	_ = os.Remove(h.movingFile(from))
	h.hold(session, split.Joined)
	h.hold(session, split.ForAI)
	// 前の会話の watch は、会話と一緒に必ず閉じる。常駐は切れて間もない間は伝えないので（watchDue）、短いターンでも伝わるよう、訊かずに伝える
	if split.JoinedState == aiwire.JoinedHeld && split.Joined != "" {
		h.hold(session, watchText())
	}
}

// linksSuffix は、前の会話から作り直されたかもしれない会話の、記録にあった join の link を書き留めるファイルの名前の終わり
const linksSuffix = ".links"

// carryByLinks は、carryNamed で移せなかった会話のための道: 利用者がまだ話しかけていない会話（作業フォルダを移すと、アプリは会話を新しい id で作り直して続ける）なら、
// 記録にある join の link を常駐に知らせて、前の会話の参加者を移させる。前の会話の watch はすぐには閉じないので、移るまでフックのたびに頼む（link は書き留めて、記録は読み直さない）。
// アプリは記録のファイルを、作り直した会話の最初のターンの終わりに初めて作るので、そのターンでは効かない
func (h desktopHooks) carryByLinks(in grokdesktop.Input) {
	session := in.ConversationID
	name := grokprogram.HeldFile(session)
	if name == "" || h.held == "" || in.ParentOfTool(h.known) != "" {
		return
	}
	file := filepath.Join(h.held, name+linksSuffix)
	kept, err := os.ReadFile(file)
	links := strings.Fields(string(kept))
	if err != nil {
		if h.known(session) {
			return
		}
		home, _ := os.UserHomeDir()
		read := false
		if links, read = grokdesktop.JoinLinks(grokdesktop.Transcript(home, name)); !read {
			return
		}
		if len(links) > 0 {
			_ = os.WriteFile(file, []byte(strings.Join(links, "\n")), 0o600)
		}
		h.remember(session)
	}
	if len(links) == 0 {
		return
	}
	api := h.API(aiwire.TalkedPath)
	if api == nil {
		return
	}
	body, _ := json.Marshal(aiwire.TalkedCandidates{
		SessionID: session, Candidates: links, Moved: true, Joined: aiwire.JoinedApart, JoinedMax: grokprogram.JoinedMax,
	})
	var talk aiwire.SessionTalk
	if got, err := api(body); err != nil || json.Unmarshal(got, &talk) != nil || talk.Joined != aiwire.JoinedHeld {
		return
	}
	_ = os.Remove(file)
	h.hold(session, talk.Carried)
	for _, w := range talk.Welcomes {
		h.hold(session, w.ForAI)
	}
}

// watchDue は、会話 session の AI に、起こす知らせの watch を動かすよう伝える文（要らなければ空）。talked は、利用者が話しかけたターンの始まりか
func (h desktopHooks) watchDue(session string, talked bool) string {
	if !askWatchDue(session, talked, h.API(aiwire.WatchDuePath)).Due {
		return ""
	}
	return watchText()
}

func watchText() string {
	home, _ := os.UserHomeDir()
	return startWatchText(grokdesktop.WatchCommand, grokdesktop.WatchHow(home))
}

func askWatchDue(session string, talked bool, api agenthook.API) (due aiwire.WatchDue) {
	if api == nil || session == "" {
		return due
	}
	body, _ := json.Marshal(aiwire.WatchDueRequest{SessionID: session, Talked: talked})
	if got, err := api(body); err != nil || json.Unmarshal(got, &due) != nil {
		return aiwire.WatchDue{}
	}
	return due
}

func (h desktopHooks) sessionStart(in grokdesktop.Input) []byte {
	agentio.DropHeldTexts(h.held, heldFor)
	agenthook.SendSession(h.input("SessionStart", in), h.API(aiwire.ModelPath))
	return nil
}

// prompt は、話しかけのフックの答え（ターンの始まりを常駐に知らせ、AI に渡す文を添える。part は grokHooks.prompt と同じ）
func (h desktopHooks) prompt(in grokdesktop.Input, part *aiwire.PartMismatch) []byte {
	session := in.ConversationID
	if file := h.movingFile(session); file != "" {
		_ = os.Remove(file) // 話しかけられた会話は、移っていない
	}
	h.carryByLinks(in)
	h.remember(session)
	var out strings.Builder
	hook := h.input("UserPromptSubmit", in)
	hook.PartMismatch = part
	agenthook.Talked(&out, hook, h.Notes(session), agenthook.FormatSplit, h.API(aiwire.TalkedPath))
	var split agenthook.TalkedSplit
	_ = json.Unmarshal([]byte(out.String()), &split)
	h.hold(session, split.Joined)
	h.hold(session, split.ForAI)
	h.hold(session, h.watchDue(session, true))
	return grokdesktop.Inject(h.take(session))
}

// preTool は、ツールを使う前のフックの答え。ほかの AI が同じ worktree に居ることを伝える文は、この答えでは渡せないので書き留める
func (h desktopHooks) preTool(in grokdesktop.Input) []byte {
	h.noteMoving(in)
	h.carryNamed(in)
	h.carryByLinks(in)
	parent := in.ParentOfTool(h.known)
	if in.MatomezuCall(mcp.ToolNames()) {
		if parent != "" && in.Joins() {
			return grokdesktop.DenyCall(mcp.SubagentJoinText)
		}
		return grokdesktop.AddCall(in, parent)
	}
	if paths := in.EditPaths(); len(paths) > 0 {
		hook := h.input("PreToolUse", in)
		if parent != "" {
			hook.SessionID, hook.AgentID = parent, in.ConversationID
		}
		h.hold(in.ConversationID, agenthook.WorktreeEditNotice(hook, paths, h.Git, h.API(aiwire.WorktreeEditPath)))
	}
	return nil
}

func (h desktopHooks) postTool(in grokdesktop.Input) []byte {
	session := in.ConversationID
	h.carryByLinks(in)
	if in.ParentOfTool(h.known) == "" {
		hook := h.input("PostToolUse", in)
		agenthook.SendContextUse(hook, desktopContextUse, h.Git, h.API(aiwire.ContextUsePath))
		if in.Joins() {
			agenthook.WorkTitle(hook, h.API(aiwire.WorkTitlePath))
		}
		h.hold(session, h.watchDue(session, false))
	}
	return grokdesktop.Inject(h.take(session))
}

// desktopContextUse は、デスクトップ版の会話の記録から、今のコンテキストの量と上限を読む（grokdesktop の context.go）
func desktopContextUse(hook agenthook.Input) (aiwire.ContextUse, bool) {
	home, _ := os.UserHomeDir()
	u := grokdesktop.ReadContextUse(home, hook.SessionID)
	return u, u != agenthook.NoContextUse
}

// preCompact は、会話のコンパクトの前のフックで常駐に知らせ、参加を伝える文を書き留める（アプリにコンパクトのあとのフックは無い。文は次のツールのあとかターンの終わりに渡る）
func (h desktopHooks) preCompact(in grokdesktop.Input) []byte {
	h.hold(in.ConversationID, agenthook.CompactStarting(in.ConversationID, grokprogram.JoinedMax, h.API(aiwire.CompactedPath)))
	return nil
}

// stop は、ターンの終わりのフックの答え。続けさせてよい終わりに、AI に渡していない文か、AI がする事が残っていれば、1 度だけターンを続けさせる。
// 続けさせずに終わるなら、watch がリフレッシュを始めてよいと常駐に伝える
func (h desktopHooks) stop(in grokdesktop.Input) []byte {
	hook := h.input("Stop", in)
	agenthook.SendContextUse(hook, desktopContextUse, h.Git, h.API(aiwire.ContextUsePath))
	if !in.Completed() {
		return nil
	}
	agenthook.WorkTitle(hook, h.API(aiwire.WorkTitlePath))
	if !in.Kept() {
		agenthook.BlockForHandoff(io.Discard, hook, h.API(aiwire.HandoffDuePath), func(_ io.Writer, reason string) { h.hold(in.ConversationID, reason) })
		if text := h.take(in.ConversationID); text != "" {
			return grokdesktop.KeepTurnGoing(text)
		}
	}
	agenthook.RefreshReady(in.ConversationID, h.API(aiwire.RefreshReadyPath))
	return nil
}

func answerDesktopHook(answer func(desktopHooks, grokdesktop.Input) []byte) error {
	in := stdinDesktopInput()
	if in.ConversationID == "" {
		return nil
	}
	_, _ = os.Stdout.Write(answer(liveDesktopHooks(), in))
	return nil
}

type grokDesktopSessionStartCmd struct{}

func (grokDesktopSessionStartCmd) Run() error {
	return answerDesktopHook(desktopHooks.sessionStart)
}

type grokDesktopPromptCmd struct{}

func (grokDesktopPromptCmd) Run(call partCall) error {
	return answerDesktopHook(func(h desktopHooks, in grokdesktop.Input) []byte { return h.prompt(in, call.newerPart()) })
}

type grokDesktopPreToolCmd struct{}

func (grokDesktopPreToolCmd) Run() error { return answerDesktopHook(desktopHooks.preTool) }

type grokDesktopPostToolCmd struct{}

func (grokDesktopPostToolCmd) Run() error { return answerDesktopHook(desktopHooks.postTool) }

type grokDesktopPreCompactCmd struct{}

func (grokDesktopPreCompactCmd) Run() error { return answerDesktopHook(desktopHooks.preCompact) }

type grokDesktopStopCmd struct{}

func (grokDesktopStopCmd) Run() error { return answerDesktopHook(desktopHooks.stop) }

type grokDesktopWatchCmd struct{}

// Run は、このコマンドを動かした会話に知らせがあるたびに、決まり文を 1 行書く（中身は、AI の次の呼び出しの結果で渡る）
func (grokDesktopWatchCmd) Run() error {
	grokDesktopDev(selfExecutable())
	session := os.Getenv(grokdesktop.ConversationEnv)
	if session == "" {
		return errors.New("only the AI in the Grok Build app can run this command: the conversation is not known here")
	}
	if askWatchDue(session, false, runningAPI(aiwire.WatchDuePath)).Reaches {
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
				return daemon.Clear(ctx, session, text, grokdesktop.DefaultRefreshWaits)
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
