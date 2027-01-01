package main

// Claude Code のコマンド（matomezu claude-code ...）。AI を問わない部分は clients.go

import (
	"errors"
	"os"
	"runtime"

	"github.com/umaxyon/matomezu/clients/agenthook"
	claudeprogram "github.com/umaxyon/matomezu/clients/claude-code/program"
	grokdesktop "github.com/umaxyon/matomezu/clients/grok/desktop"
	grokprogram "github.com/umaxyon/matomezu/clients/grok/program"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/mcp"
)

// claudeCodeCmd は、Claude Code のプラグインが呼ぶコマンドの組
type claudeCodeCmd struct {
	MCP           claudeMCPCmd           `cmd:"" name:"mcp" help:"Serve the MCP tools for Claude Code (with the development server when the project is the matomezu repository)."`
	Hook          claudeHookCmd          `cmd:"" hook:"" help:"Claude Code's hooks."`
	Watch         claudeWatchCmd         `cmd:"" help:"Claude Code's monitor: print one line for each thing that should wake this session (with --via mod, for the plugin's mod in Claude Desktop, which submits each line as a prompt)."`
	WatchAck      claudeWatchAckCmd      `cmd:"" name:"watch-ack" help:"For the plugin's mod that reads watch --via mod --ack=mod: tell matomezu whether a notice entered the conversation (exits with an error when matomezu could not be told)."`
	RefreshDue    claudeRefreshDueCmd    `cmd:"" name:"refresh-due" help:"For the plugin's mod at the end of a turn: when the session's AI asked to have its conversation refreshed (refresh-request), print the text to submit after clearing the conversation (with --json, one JSON line {mode, text}: mode clear or compact, text only for clear), or nothing."`
	RefreshFailed claudeRefreshFailedCmd `cmd:"" name:"refresh-failed" help:"For the plugin mod: report a failed conversation clear or prompt submission."`
	ReloadDue     claudeReloadDueCmd     `cmd:"" name:"reload-due" help:"For the plugin's mod at the end of a turn: print reload when the session's plugin is older than the installed one and /reload-plugins brings the update, or nothing."`
	OpenChoice    claudeOpenChoiceCmd    `cmd:"" name:"open-choice" help:"For the plugin's mod that draws the button that opens matomezu: print one JSON line telling whether matomezu runs, whether to show the button, its texts, and the address to open."`
}

type claudeReloadDueCmd struct {
	Session string `required:"" help:"The session id."`
}

// Run は、ターンの終わりに、セッションの会話が読み込んだプラグインを今読み直すかを常駐に訊き、読み直すなら reload を 1 行出す（ほか・常駐が立っていなければ何も出さない）
func (c claudeReloadDueCmd) Run() error {
	claudeDev()
	serverPorts().ReloadDue(os.Stdout, c.Session)
	return nil
}

type claudeRefreshFailedCmd struct {
	Session string `required:"" help:"The session id before clearing."`
}

// Run は、会話のクリアか、そのあとの文の打ち込みに失敗したことを常駐に返す
func (c claudeRefreshFailedCmd) Run() error {
	claudeDev()
	if !postRefreshAck(runningServer(), c.Session, aiwire.RefreshClear, aiwire.WakeFailed) {
		return errors.New("could not report the failed conversation clear")
	}
	return nil
}

type claudeRefreshDueCmd struct {
	Session string `required:"" help:"The session id."`
	// JSON は、やり方を読む部品（mod）が、やり方と文を JSON の 1 行で受ける（無ければ、会話のクリアの文だけを出す。古い mod のため）
	JSON bool `name:"json" help:"Print one JSON line {mode, text} (mode clear or compact) instead of the text only for clear."`
}

// Run は、ターンの終わりに、セッションの AI が受けたリフレッシュリクエストを常駐に訊き、あれば 1 行出す（agenthook.WriteRefreshDue。無い・常駐が立っていなければ何も出さない）
func (c claudeRefreshDueCmd) Run() error {
	claudeDev()
	agenthook.WriteRefreshDue(os.Stdout, serverPorts().RefreshDue(c.Session), c.JSON)
	return nil
}

// claudeDev は、Claude Code が開いているプロジェクトが matomezu のリポジトリなら、開発の常駐を使い（起動し直すことがある）、その根を返す。
// monitor には ProjectDirEnv が渡らないので、無ければ今いるフォルダ（Claude Code はプロジェクトのフォルダで立てる）で見る
func claudeDev() string {
	root := devRoot(claudeProjectDir())
	if root != "" {
		useDev(root)
	}
	return root
}

// claudeProjectDir は、Claude Code が開いているプロジェクトのフォルダ（ProjectDirEnv、無ければ今いるフォルダ）
func claudeProjectDir() string {
	if d := os.Getenv(claudeprogram.ProjectDirEnv); d != "" {
		return d
	}
	d, _ := os.Getwd()
	return d
}

type claudeMCPCmd struct {
	// ReloadStamp は、プラグインを入れる側が mcp-claude-code.json の引数に書いた印（読まない。印が変わると、/reload-plugins が MCP のプロセスを新しい本体で立て直す）
	ReloadStamp string `name:"reload-stamp" help:"The stamp the plugin's installer writes, so that /reload-plugins starts this MCP again when the plugin or matomezu changed (not read)."`
}

// Run は、Claude Code の MCP を出す
func (claudeMCPCmd) Run() error {
	entrypoint := os.Getenv(claudeprogram.EntrypointEnv)
	c := claudeMCP(sessionEndsWith(func(name string) string { return claudeprogram.SessionEndsWith(name, entrypoint) }))
	if root := claudeDev(); root != "" {
		c.serverFlags = devServerFlags(root)
	}
	c.readOnlyFor = grokdesktop.ClaudePart
	if inGrok() {
		c.readOnly = grokprogram.ClaudePartText
		c.Session = "" // Claude Code の端末から開いた Grok が、環境変数で受け継いだ外側の会話
	}
	return c.Run()
}

// AfterApply は、Claude Code に入れたプラグインのフックを Grok が動かしたら、何も出さずに終える（Grok の会話を、Claude Code の会話として知らせない）
func (claudeHookCmd) AfterApply() error {
	if inGrok() {
		os.Exit(0)
	}
	return nil
}

// claudeMCP は、Claude Code の MCP の mcp コマンド（endsWith は --session-ends-with の値）。Claude Code が渡すセッション id と、起動のされ方から決めた AI の UI を添える
func claudeMCP(endsWith string) mcpCmd {
	return mcpCmd{SessionEndsWith: endsWith, metaToolUse: claudeprogram.MetaToolUse, Session: os.Getenv(claudeprogram.SessionEnv), DevDir: claudeProjectDir(), WorkDir: func(string) string { return os.Getenv(claudeprogram.ProjectDirEnv) }, AdeWorkspace: adeWorkspaceName, AiUi: claudeprogram.AiUi(os.Getenv(claudeprogram.EntrypointEnv)), JoinedMax: claudeprogram.JoinedMax, PartWatchesExe: claudeprogram.PartWatchesExe}
}

type claudeHookCmd struct {
	Prompt     claudePromptCmd     `cmd:"" help:"UserPromptSubmit: tell matomezu the user talked, and add the notes that wait for AI."`
	Model      claudeModelCmd      `cmd:"" help:"SessionStart and PostModelSwitch: tell matomezu the session's model."`
	Permission claudePermissionCmd `cmd:"" help:"PreToolUse: let the matomezu tools that only read be used without asking, and tell matomezu when a subagent is the one calling."`
	Edit       claudeEditCmd       `cmd:"" help:"PreToolUse of the tools that edit files: tell matomezu the Git worktree of the file, and, when another AI is in that worktree, tell this AI to check with it (the edit is not stopped)."`
	Stop       claudeStopCmd       `cmd:"" help:"Stop: write the work title to the display name of the ADE workspace this session runs in, if any, tell matomezu the session's model, how much context the session uses and how many commits only its git branch has, and keep the turn going once when the session's AI must write what belongs to the work it left and have its conversation cleared first (refresh-request) or be told its conversation could not be cleared, or, once for each work, be told to go on with the work it holds while not waiting for the user."`
	Denied     claudeDeniedCmd     `cmd:"" help:"PermissionDenied: tell matomezu that auto mode refused a tool, so that the screen can show it when this AI stops there."`
	Pane       claudePaneCmd       `cmd:"" help:"PreToolUse, PostToolUse and PostToolUseFailure of the tools of the browser in the conversation: tell matomezu when the AI starts and ends one, so that its screen there takes only what the user presses, and mark the addresses of matomezu it opens."`
	ContextUse claudeContextUseCmd `cmd:"" name:"context-use" help:"PostToolUse, PermissionRequest and Interrupt, and the matomezu mod when the user lets a tool run: tell matomezu how much context the session uses, read from its transcript, the session's model (PostToolUse), and that a tool was used, the user is asked for leave to use one, or the user answered that (prints nothing: the user is asked as usual)."`
}

// liveClaudeHooks は、立っている常駐を使う口
func liveClaudeHooks() claudeprogram.Hooks {
	return claudeprogram.Hooks{
		Ports: liveHookPorts(func() string { return hookHost(claudeprogram.HooksSendHost) }),
		SessionEndsWithProgram: func() bool {
			return sessionEndsWith(func(name string) string {
				return claudeprogram.SessionEndsWith(name, os.Getenv(claudeprogram.EntrypointEnv))
			}) == "program"
		},
		ReadsOnly:  mcp.ReadOnly,
		PaneServer: livePaneServer,
	}
}

type claudeDeniedCmd struct{}

// Run は、自動モードがツールの使用を断ったフックの仕事をする（何も書き出さない）
func (claudeDeniedCmd) Run() error {
	claudeDev()
	liveClaudeHooks().Denied(stdinHook())
	return nil
}

type claudeStopCmd struct{}

// Run は、ターンの終わりのフックの答えを出す
func (claudeStopCmd) Run() error {
	claudeDev()
	liveClaudeHooks().Stop(os.Stdout, stdinHook())
	return nil
}

type claudeContextUseCmd struct{}

// Run は、ツールを使ったあと・許可を求めたとき・割り込まれたときのフックの答えを出す
func (claudeContextUseCmd) Run() error {
	claudeDev()
	liveClaudeHooks().ContextUse(os.Stdout, stdinHook())
	return nil
}

type claudePromptCmd struct {
	// Refreshable は、フックを呼ぶプラグインが、リフレッシュリクエストを受けて会話のクリアをする部品（mod）を持つ（プラグインの hooks.json が渡す。同じ版のプラグインが名乗りとする事を揃えて持つ）。
	// Refresh は、その部品ができるリフレッシュリクエストのやり方（clear・compact）。Refresh を知らない古い matomezu のため、新しいプラグインも Refreshable を書き続ける
	Refreshable bool     `help:"The plugin calling this hook clears the conversation on a refresh request (its mod), so tell matomezu the session can be refreshed."`
	Refresh     []string `help:"The ways of a refresh request the plugin calling this hook can take (clear, compact), written as --refresh=clear,compact." sep:","`
	// Reloadable は、フックを呼ぶプラグインの mod が、ターンの終わりに matomezu claude-code reload-due を訊いて、自分で /reload-plugins を打つ（名乗りと読み直す事を同じ版のプラグインが揃えて持つ）
	Reloadable bool `help:"The plugin calling this hook reloads itself (its mod runs /reload-plugins when matomezu claude-code reload-due says so)."`
	// ReloadStamp・RestartStamp は、プラグインを入れる側が、入れた写しの hooks.json に書いた印（会話が読み込んだ物。claudeprogram.CompareStamps）
	ReloadStamp  string `name:"reload-stamp" help:"The stamp of what /reload-plugins loads, written by the plugin's installer (compared with the installed plugin's)."`
	RestartStamp string `name:"restart-stamp" help:"The stamp of what only a restart loads (the monitor), written by the plugin's installer."`
}

// Run は、ターンの始まりのフックの答えを出す
func (c claudePromptCmd) Run(call partCall) error {
	claudeDev()
	refresh := claudeprogram.RefreshModes(c.Refresh, c.Refreshable, claudeProjectDir())
	update := claudeprogram.ReportUpdate(claudeprogram.Stamps{Reload: c.ReloadStamp, Restart: c.RestartStamp}, c.Reloadable)
	hook := stdinHook()
	liveClaudeHooks().Prompt(os.Stdout, hook, refresh, update, call.newerPart(), claudeWakesStopped(hook))
	return nil
}

// claudeWakesStopped は、mod がフックの入力 hook に足した、mod の watch が続かない訳を、AI に伝える文にする（無ければ空）
func claudeWakesStopped(hook agenthook.Input) string {
	if hook.WatchFailed == "" {
		return ""
	}
	return wakesStoppedText(hook.WatchFailed, claudeprogram.WatchFailedFix)
}

type claudeModelCmd struct{}

// Run は、会話の始まりのフックの答えを出す
func (claudeModelCmd) Run() error {
	claudeDev()
	liveClaudeHooks().Model(os.Stdout, stdinHook())
	return nil
}

type claudeEditCmd struct{}

// Run は、ファイルを編集するツールを使う前のフックの答えを出す
func (claudeEditCmd) Run() error {
	claudeDev()
	liveClaudeHooks().Edit(os.Stdout, stdinHook())
	return nil
}

type claudePermissionCmd struct{}

// Run は、matomezu の MCP 公開ツールを使う前のフックの答えを出す
func (claudePermissionCmd) Run() error {
	claudeDev()
	liveClaudeHooks().Allow(os.Stdout, stdinHook())
	return nil
}

type claudeWatchCmd struct {
	Via string `enum:"monitor,mod" default:"monitor" help:"Who reads the lines: monitor (the plugin's monitor) or mod (the plugin's mod, which runs this only where the monitor is not started; it prints nothing outside Claude Desktop)."`
	// Ack は、知らせが会話に入ったかを常駐に返す側。mod の $.prompt.submit は、利用者が会話を中断したあとは知らせを捨てるので、行を書けたかでは渡せたか分からない
	Ack string `enum:"watch,mod" default:"watch" help:"Who tells matomezu that a notice was delivered: watch (once the line is printed) or mod (with --via mod: each line is a JSON object {line, id, text, with}, and the mod answers with watch-ack)."`
}

// Run は、このセッションへの起こす知らせを 1 行ずつ出す。送り先エッジは、たどった AI のプログラムと、Claude Code が立てたときのセッション id
// （Windows では、monitor から AI のプログラムまでたどれないことがある。そのときはセッション id だけで合わせる）
func (c claudeWatchCmd) Run() error {
	claudeDev()
	w := watchCmd{Host: hostProcess(), Session: os.Getenv(claudeprogram.SessionEnv), MaxLine: claudeprogram.MaxLine, MaxNotice: claudeprogram.MaxNotice, Gap: claudeprogram.Gap}
	if c.Via == "mod" {
		if !claudeprogram.ModWakes(os.Getenv(claudeprogram.EntrypointEnv)) {
			os.Exit(claudeprogram.ModUnneededExit)
		}
		w.MaxLine, w.MaxNotice, w.Gap, w.Escaped = claudeprogram.ModMaxLine, claudeprogram.ModMaxNotice, claudeprogram.ModGap, claudeprogram.ModEscaped
		w.ReaderAcks = c.Ack == "mod"
		// どの会話か分からなければ、訳を出して終わる（mod が立て直し、続かなければ AI に伝える）
		return w.Run()
	}
	if w.Host == "" && w.Session == "" {
		return nil
	}
	return w.Run()
}

type claudeWatchAckCmd struct {
	Line   int64  `required:"" help:"The line of the notice, as watch printed it."`
	ID     string `required:"" name:"id" help:"The id of the notice, as watch printed it."`
	Result string `required:"" enum:"delivered,failed,held" help:"delivered when the notice entered the conversation, failed when it did not (matomezu sends it again), held when it cannot enter until the conversation moves (the mod answers failed then)."`
}

// Run は、mod が受けた知らせが会話に入ったかを常駐に返す
func (c claudeWatchAckCmd) Run() error {
	claudeDev()
	return watchAck(c.Line, c.ID, c.Result, runningAPI(aiwire.WatchAckPath))
}

// errNoClaude は、PATH にも Desktop の置き場にも claude が無いときの断り
var errNoClaude = errors.New(claudeprogram.NotFoundMessage)

// claudeDesktop は、Claude Desktop が Code タブのために置いた CLI（claude が PATH に無いときに使う）
var claudeDesktop = &desktopCLI{
	roots: func() []string {
		home, _ := os.UserHomeDir()
		return claudeprogram.DesktopRoots(runtime.GOOS, home, os.Getenv("APPDATA"), os.Getenv("LOCALAPPDATA"))
	},
	find: func(roots []string) (string, error) {
		return newestClaudeDesktopCLI(roots, claudeprogram.Exe(runtime.GOOS))
	},
	appTitle: "Claude Desktop",
	restart:  claudeprogram.RestartDesktopMessage,
}

// newestClaudeDesktopCLI は、置き場 roots の Claude Desktop の CLI（実行ファイルの名前 exe）のうち一番新しい版の物（無ければ errNoClaude）
func newestClaudeDesktopCLI(roots []string, exe string) (string, error) {
	var newest claudeprogram.DesktopCLI
	for _, c := range claudeprogram.DesktopCLIs(roots, exe) {
		if newest.Path == "" || versionLess(newest.Version, c.Version) {
			newest = c
		}
	}
	if newest.Path == "" {
		return "", errNoClaude
	}
	return newest.Path, nil
}
