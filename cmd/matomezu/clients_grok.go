package main

// Grok Build のコマンド（matomezu grok ...）。AI を問わない部分は clients.go

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/clients/agentio"
	grokdesktop "github.com/umaxyon/matomezu/clients/grok/desktop"
	grokprogram "github.com/umaxyon/matomezu/clients/grok/program"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/mcp"
	"github.com/umaxyon/matomezu/internal/ptyrun"
)

// grokCmd は、Grok のプラグインが呼ぶコマンドの組
type grokCmd struct {
	MCP     grokMCPCmd     `cmd:"" name:"mcp" help:"Serve the MCP tools for Grok Build."`
	Hook    grokHookCmd    `cmd:"" hook:"" help:"Grok Build's hooks (the hook's JSON on stdin)."`
	Watch   grokWatchCmd   `cmd:"" hidden:"" help:"Hand the wake notices of the Grok Build process --host to its conversations (matomezu run starts it)."`
	Desktop grokDesktopCmd `cmd:"" app:"" hidden:"" help:"What matomezu for the Grok Build app calls."`
	Deliver grokDeliverCmd `cmd:"" help:"Hand a wake notice to a Grok Build conversation: typed into its input by matomezu run (the text on stdin, the conversation in MATOMEZU_SESSION)."`
}

// grokRun は、matomezu run grok の事情（1 つの Grok が、いくつもの会話を同時に動かす）
var grokRun = &ptyProgram{
	command:     grokprogram.RunCommand,
	watch:       grokprogram.WatchArgs,
	clears:      grokprogram.ClearCommands,
	promptShown: grokprogram.PromptShown,
	newline:     ptyrun.Newline(grokprogram.RunNewline),
	many:        true,
}

// grokDev は、Grok が開いているプロジェクトが matomezu のリポジトリなら、開発の常駐を使い（起動し直すことがある）、その根を返す
func grokDev() string {
	dir := os.Getenv(grokprogram.WorkspaceEnv)
	if dir == "" {
		dir, _ = os.Getwd()
	}
	root := devRoot(dir)
	if root != "" {
		useDev(root)
	}
	return root
}

type grokMCPCmd struct{}

// Run は、Grok の MCP を出す。会話は、ツールを使う前のフックが引数に書き足す（mcp.CallArg）。matomezu run の外と、頼まれたターンだけの起動では、join を断る
func (grokMCPCmd) Run() error {
	c := grokMCP()
	if root := grokDev(); root != "" {
		c.DevDir = root
		c.serverFlags = devServerFlags(root)
	}
	c.RefuseJoin = grokRefuseJoin(processArgs(hostProcess()), outsideRun())
	return c.Run()
}

// grokMCP は、Grok の MCP のコマンド。1 つの Grok がいくつもの会話を持つので、呼び出しごとに会話を運び（sessions）、セッションと同じだけ生きるプロセスは名乗らない
func grokMCP() mcpCmd {
	return mcpCmd{ai: grokprogram.Title, callArg: mcp.CallArg{Name: grokprogram.CallArg, Missing: grokprogram.CallArgMissing}, AdeWorkspace: adeWorkspaceName, sessions: true}
}

// grokRefuseJoin は、引数 args で起動した Grok の会話の join を断るかを見る関数（outside は、matomezu run の外だと言い切れるか）
func grokRefuseJoin(args []string, outside bool) func(session string) *mcp.JoinRefusal {
	return func(session string) *mcp.JoinRefusal {
		switch {
		case grokprogram.OneTurn(args):
			return mcp.OneShotRun(grokprogram.OneTurnCommand, grokprogram.ReopenInRun(session))
		case outside:
			return mcp.NotInRun(grokprogram.ReopenInRun(session))
		}
		return nil
	}
}

type grokWatchCmd struct {
	Host string `required:"" help:"Process id of the Grok Build whose conversations get the notices."`
}

// Run は、Grok のプロセス Host の起こす知らせを、その会話に渡す（どの会話が前に出ているかは、打つ matomezu run が見る）
func (c grokWatchCmd) Run() error {
	return (&watchCmd{Host: c.Host, MaxNotice: typedMost(), Deliver: append([]string{selfExecutable()}, grokprogram.DeliverArgs...)}).Run()
}

type grokDeliverCmd struct{}

// Run は、標準入力の本文を、MATOMEZU_SESSION の Grok の会話に、matomezu run に CLIプロンプトへ打たせて渡す
func (grokDeliverCmd) Run() error {
	return deliverWith("grok deliver", func(ctx context.Context, session, text string) (agentio.Result, error) {
		socket := runSocket()
		if socket == "" {
			return agentio.Failed, errors.New("Grok Build does not run in matomezu run")
		}
		got, err := ptyrun.Type(ctx, socket, session, text)
		return agentio.Result(got), err
	})
}

type grokHookCmd struct {
	Call       grokCallCmd       `cmd:"" help:"PreToolUse of matomezu's tools: write the conversation into the call, which Grok Build does not tell the MCP."`
	Edit       grokEditCmd       `cmd:"" help:"PreToolUse of the tools that edit files: tell the AI when another AI works in the same worktree."`
	Subagent   grokSubagentCmd   `cmd:"" help:"SubagentStart: remember which conversation started the subagent."`
	Prompt     grokPromptCmd     `cmd:"" help:"UserPromptSubmit: tell matomezu the user talked, and hold the notes that wait for AI until a tool is used or the turn ends."`
	Model      grokModelCmd      `cmd:"" help:"SessionStart: tell matomezu the conversation's model."`
	ContextUse grokContextUseCmd `cmd:"" name:"context-use" help:"PostToolUse, PostToolUseFailure, PostCompact and Notification: tell matomezu that a tool was used, that the conversation was compacted or that the user is asked for permission, and hand the AI the texts held for it."`
	Stop       grokStopCmd       `cmd:"" help:"Stop, StopFailure and StopCancelled: write the work title to the display name of the ADE workspace, if any, tell matomezu the turn ended, and keep the turn going when texts are held for the AI or matomezu has something left to do."`
}

// grokHooks は、Grok のフックが使う常駐と matomezu run への口（テストで差し替える）
type grokHooks struct {
	api     func(path string) hookAPI   // 常駐の POST path を呼ぶ口（立っていなければ nil を返す）
	notes   func(session string) string // 待つアノテーションの文
	ren     func(dir, name string)      // 作業名を ADE のワークスペースの表示名に書く（nil なら書かない）
	part    *aiwire.PartMismatch        // 部品が、それを動かすこの matomezu より新しい事（新しくない・分からないなら nil）
	host    string                      // Grok のプロセス id（分からなければ空）
	run     func(event, session string) // matomezu run にフックの出来事を知らせる（中でなければ何もしない）
	pending bool                        // matomezu run が会話のクリアかコンパクトの頼みを待っているか
	refresh []string                    // matomezu run ができるリフレッシュリクエストのやり方
	clear   func(session, text string)  // matomezu run に、会話のクリアをしてから text を打つよう頼む
	compact func(session string)        // matomezu run に、会話のコンパクトを頼む
	held    string                      // AI に渡せるフックが走るまで文を書き留めるフォルダ（空なら書き留めない）
}

// liveGrokHooks は、立っている常駐と、このフックが中で動いている matomezu run を使う口
func liveGrokHooks(part *aiwire.PartMismatch) grokHooks {
	run := findRun().asked()
	host := run.host
	if host == "" {
		host = hostProcess()
	}
	return grokHooks{
		api: runningAPI, ren: renameAdeWorkspace, part: part, host: host,
		notes: func(session string) string {
			var b bytes.Buffer
			writeAnnotations(&b, session)
			return b.String()
		},
		run: func(event, session string) { run.notify(event, session, "") }, pending: run.pending, refresh: run.refreshModes(),
		clear: func(session, text string) {
			run.typeAfterClear(session, ptyrun.Clear{Command: ptyrun.Command{Line: grokprogram.ClearCommand, Wait: grokprogram.ClearWait}}, text)
		},
		compact: func(session string) {
			run.typeCompact(session, ptyrun.Compact{Command: ptyrun.Command{Line: grokprogram.CompactCommand, Wait: grokprogram.ClearWait}, Most: grokprogram.CompactMost})
		},
		held: grokHeldFolder(),
	}
}

// grokHeldFolder は、文を書き留めるフォルダ（作れなければ空）
func grokHeldFolder() string {
	h, err := openHome()
	if err != nil {
		return ""
	}
	dir := h.HeldTextPath("grok")
	if os.MkdirAll(dir, 0o700) != nil {
		return ""
	}
	return dir
}

// stdinGrokInput は、標準入力に来た Grok のフックの入力（端末なら読まない）
func stdinGrokInput() grokprogram.Input { return grokprogram.ReadInput(stdinHookBytes()) }

// stdinHookBytes は、標準入力に来たフックの入力（端末なら読まない）
func stdinHookBytes() []byte {
	if st, err := os.Stdin.Stat(); err != nil || st.Mode()&os.ModeCharDevice != 0 {
		return nil
	}
	b, _ := io.ReadAll(io.LimitReader(os.Stdin, 16<<20))
	return b
}

// input は、フックの入力 in を、AI を問わないフックの入力に読み替える
func (h grokHooks) input(in grokprogram.Input) hookInput {
	hook := hookInput{
		SessionID: in.SessionID, HookEventName: in.HookEventName, Model: in.ModelID, Prompt: in.Prompt, ToolName: in.ToolName, ToolInput: in.ToolInput,
		Cwd: in.Cwd, StopHookActive: in.StopHookActive, Host: h.host, Rename: h.ren, RefreshModes: h.refresh, PartMismatch: h.part, JoinedMax: grokprogram.JoinedMax,
	}
	switch {
	case in.AsksPermission():
		// 何の許可かは来ないので、ツールを名指さない
		hook.HookEventName, hook.ToolName = "PermissionRequest", ""
	case in.TurnEnd():
		hook.HookEventName = "Stop"
	}
	return hook
}

// hold は、会話 session の AI に渡す文 text を、渡せるフックが走るまで書き留める
func (h grokHooks) hold(session, text string) {
	if name := grokprogram.HeldFile(session); name != "" {
		agentio.HoldText(h.held, name, text)
	}
}

// take は、会話 session の AI に渡す、書き留めた文（1 度に渡せる長さまで。残りは次のフックのために書き留め直す）
func (h grokHooks) take(session string) string {
	name := grokprogram.HeldFile(session)
	if name == "" {
		return ""
	}
	head, rest := agentio.CutText(agentio.TakeText(h.held, name), grokprogram.TextMost)
	h.hold(session, rest)
	return head
}

// heldFor は、書き留めた文を残しておく長さ（閉じたまま、これより長く開き直されない会話の物は捨てる）
const heldFor = 30 * 24 * time.Hour

// turnSuffix は、そのターンの間だけ要る文（ターンの始まり方。aiwire.WokenText）を書き留めるファイルの名前の終わり
const turnSuffix = ".turn"

// takeTurn は、会話 session の、そのターンの間だけ要る文を読んで消す。ターンの終わりには渡さない（これだけのために続けさせない）
func (h grokHooks) takeTurn(session string) string {
	name := grokprogram.HeldFile(session)
	if name == "" {
		return ""
	}
	return agentio.TakeText(h.held, name+turnSuffix)
}

// prompt は、話しかけのフック: ターンの始まりを常駐に知らせ、AI に渡す文を書き留める（Grok は、このフックの答えを AI に渡さない）
func (h grokHooks) prompt(in grokprogram.Input) {
	if in.Subagent() {
		return
	}
	h.run(grokprogram.RunEvent(in), in.SessionID)
	var out bytes.Buffer
	talked(&out, h.input(in), h.notes(in.SessionID), formatSplit, h.api("api/ai/talked"))
	var split talkedSplit
	_ = json.Unmarshal(out.Bytes(), &split)
	h.takeTurn(in.SessionID) // 前のターンの物
	text, woken := strings.CutPrefix(split.ForAI, aiwire.WokenText)
	h.hold(in.SessionID, text)
	if name := grokprogram.HeldFile(in.SessionID); woken && name != "" {
		agentio.HoldText(h.held, name+turnSuffix, aiwire.WokenText)
	}
}

// model は、会話の始まりのフック: 会話がこのプロセスで動いている事と、分かれば会話のモデルを知らせる（開き直した会話は、モデルが来なくても、話しかける前から起こす知らせが届くように）
func (h grokHooks) model(in grokprogram.Input) {
	if in.Subagent() {
		return
	}
	agentio.DropHeldTexts(h.held, heldFor)
	h.run(grokprogram.RunEvent(in), in.SessionID)
	sendSession(h.input(in), h.api("api/ai/model"))
}

// edit は、ファイルを編集するツールを使う前のフックの答え（ほかの AI が同じ worktree に居ることを伝える文。無ければ nil）
func (h grokHooks) edit(in grokprogram.Input) []byte {
	paths := in.EditPaths()
	if len(paths) == 0 {
		return nil
	}
	hook := h.input(in)
	if in.Subagent() {
		hook.SessionID, hook.AgentID = h.parentOf(in.SessionID), in.SessionID
	}
	return grokprogram.Inject(in.HookEventName, worktreeEditNotice(hook, paths, h.api("api/ai/worktree-edit")))
}

// parentSuffix は、サブエージェントの会話の、一番上の親の会話を覚えるファイルの名前の終わり
const parentSuffix = ".parent"

// subagent は、サブエージェントが始まるフック: 一番上の親の会話を覚える（サブエージェントのほかのフックには、親の会話の id が来ない）
func (h grokHooks) subagent(in grokprogram.Input) {
	name := grokprogram.HeldFile(in.SubagentID)
	if name == "" || h.held == "" {
		return
	}
	_ = os.WriteFile(filepath.Join(h.held, name+parentSuffix), []byte(cmp.Or(h.parentOf(in.SessionID), in.SessionID)), 0o600)
}

// parentOf は、サブエージェントの会話 session の、一番上の親の会話（分からなければ空）
func (h grokHooks) parentOf(session string) string {
	name := grokprogram.HeldFile(session)
	if name == "" || h.held == "" {
		return ""
	}
	b, _ := os.ReadFile(filepath.Join(h.held, name+parentSuffix))
	return string(b)
}

// contextUse は、ツールを使い終えた・会話のコンパクトをした・許可を求めたフックの答え（渡す文が無ければ nil）
func (h grokHooks) contextUse(in grokprogram.Input) []byte {
	if in.Subagent() || (in.HookEventName == "Notification" && !in.AsksPermission() && !in.Settled()) {
		return nil
	}
	h.run(grokprogram.RunEvent(in), in.SessionID)
	hook := h.input(in)
	if grokprogram.RunEvent(in) == grokprogram.RunEventCompacted {
		h.hold(in.SessionID, compacted(in.SessionID, grokprogram.JoinedMax, h.api("api/ai/compacted")))
		// コンパクトのあとの量は、次のモデルの応答まで記録に無い。前の量を残さないよう、読めないと送る
		sendContextUse(hook, noContextUse, h.api("api/ai/context-use"))
		return nil
	}
	sendContextUse(hook, grokContextUse, h.api("api/ai/context-use"))
	if !grokprogram.TakesText(in.HookEventName) {
		return nil
	}
	return grokprogram.Inject(in.HookEventName, strings.TrimSpace(h.takeTurn(in.SessionID)+"\n"+h.take(in.SessionID)))
}

// stop は、ターンの終わりのフックの答え。続けさせてよい終わりに、AI に渡していない文か、AI がする事が残っていれば、1 度だけターンを続けさせる。
// 続けさせないときは、matomezu run に入力待ちを知らせ、AI のリフレッシュリクエストを頼む
func (h grokHooks) stop(in grokprogram.Input) []byte {
	if in.Subagent() {
		return nil
	}
	hook := h.input(in)
	workTitle(hook, h.api("api/ai/work-title"))
	sendContextUse(hook, grokContextUse, h.api("api/ai/context-use"))
	keepable := in.KeepableTurnEnd() && !h.pending
	if keepable && !in.StopHookActive {
		blockForHandoff(io.Discard, hook, h.api("api/ai/handoff-due"), func(_ io.Writer, reason string) { h.hold(in.SessionID, reason) })
		if text := h.take(in.SessionID); text != "" {
			return grokprogram.KeepTurnGoing(text)
		}
	}
	h.run(grokprogram.RunEvent(in), in.SessionID)
	if !keepable || len(h.refresh) == 0 {
		return nil
	}
	switch due := refreshDue(in.SessionID, h.api("api/ai/refresh-due")); due.Mode {
	case aiwire.RefreshClear:
		h.clear(in.SessionID, due.Text)
	case aiwire.RefreshCompact:
		h.compact(in.SessionID)
	}
	return nil
}

// grokContextUse は、端末版の Grok の会話の記録から、今のコンテキストの量と上限を読む（grokprogram の context.go）
func grokContextUse(hook hookInput) (aiwire.ContextUse, bool) {
	u := grokprogram.ReadContextUse(grokprogram.Home(), hook.SessionID)
	return aiwire.ContextUse(u), u != agentio.NoContextUse
}

// noContextUse は、今のコンテキストの量が分からないと分かっているときの contextReader
func noContextUse(hookInput) (aiwire.ContextUse, bool) { return aiwire.ContextUse{}, false }

type grokEditCmd struct{}

// Run は、ファイルを編集するツールを使う前のフックの答えを出す
func (grokEditCmd) Run() error {
	grokDev()
	_, _ = os.Stdout.Write(liveGrokHooks(nil).edit(stdinGrokInput()))
	return nil
}

type grokSubagentCmd struct{}

// Run は、サブエージェントが始まるフックを受ける（答えは無い）
func (grokSubagentCmd) Run() error {
	grokDev()
	liveGrokHooks(nil).subagent(stdinGrokInput())
	return nil
}

type grokCallCmd struct{}

// Run は、matomezu のツールを使う前のフックの答え（会話を書き足した引数）を出す
func (grokCallCmd) Run() error {
	switch in := stdinGrokInput(); {
	case in.JoinsFromSubagent():
		_, _ = os.Stdout.Write(grokprogram.DenyCall(mcp.SubagentJoinText))
	case in.MatomezuCall():
		_, _ = os.Stdout.Write(grokprogram.AddCall(in))
	}
	return nil
}

type grokPromptCmd struct{}

// Run は、話しかけのフック（何も出さない）
func (grokPromptCmd) Run(call partCall) error {
	grokDev()
	liveGrokHooks(call.newerPart()).prompt(stdinGrokInput())
	return nil
}

type grokModelCmd struct{}

// Run は、会話の始まりのフック（何も出さない）
func (grokModelCmd) Run() error {
	grokDev()
	liveGrokHooks(nil).model(stdinGrokInput())
	return nil
}

type grokContextUseCmd struct{}

// Run は、ツールを使い終えた・会話のコンパクトをした・許可を求めたフックの答えを出す
func (grokContextUseCmd) Run() error {
	grokDev()
	_, _ = os.Stdout.Write(liveGrokHooks(nil).contextUse(stdinGrokInput()))
	return nil
}

type grokStopCmd struct{}

// Run は、ターンの終わりのフックの答えを出す
func (grokStopCmd) Run() error {
	grokDev()
	_, _ = os.Stdout.Write(liveGrokHooks(nil).stop(stdinGrokInput()))
	return nil
}

// grokPartFailed は、部品の行を読めなかったフックの答えを out に書く（文を渡せるフックでだけ、原因の部品と直し方 text を渡す）
func grokPartFailed(out io.Writer, text string) {
	answerGrokPartFailed(out, stdinHookBytes(), text)
}

// answerGrokPartFailed は、grokPartFailed の中身。フックの入力 data の形で、アプリのフックか端末の Grok のフックかを見分ける
func answerGrokPartFailed(out io.Writer, data []byte, text string) {
	if in := grokdesktop.ReadInput(data); in.ConversationID != "" {
		if in.Event == "beforeSubmitPrompt" {
			_, _ = out.Write(grokdesktop.Inject(text))
		}
		return
	}
	in := grokprogram.ReadInput(data)
	if in.KeepableTurnEnd() && !in.StopHookActive {
		_, _ = out.Write(grokprogram.KeepTurnGoing(text))
	}
}

// grokPluginStatus は、Grok のプラグインの一覧 data から、入っている matomezu のプラグインの版と、使うことになっているかを読む（入っていなければ空）
func grokPluginStatus(data []byte) (string, bool, error) {
	path, enabled, err := grokprogram.PluginPath(data)
	if err != nil || path == "" {
		return "", false, err
	}
	installed, err := pluginVersion(filepath.Join(path, "plugin.json"))
	return installed, enabled, err
}

// inGrok は、この matomezu を起動した AI のプログラムが Grok か（Grok は、Claude Code に入れたプラグインの MCP とフックも動かす）
func inGrok() bool {
	pid, name := hostProgram()
	return grokProcess(pid, name)
}

// grokProcess は、名前 name のプロセス pid が Grok か
func grokProcess(pid, name string) bool {
	return grokprogram.IsProgram(procName(strings.TrimSpace(name)), func() string { return processExecutable(pid) })
}
