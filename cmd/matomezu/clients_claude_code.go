package main

// Claude Code のコマンド（matomezu claude-code ...）。AI を問わない部分は clients.go

import (
	"encoding/json"
	"io"
	"os"

	claudeprogram "github.com/umaxyon/matomezu/clients/claude-code/program"
)

// claudeCodeCmd は、Claude Code のプラグインが呼ぶコマンドの組
type claudeCodeCmd struct {
	MCP        claudeMCPCmd        `cmd:"" name:"mcp" help:"Serve the MCP tools for Claude Code (with the development server when the project is the matomezu repository)."`
	Hook       claudeHookCmd       `cmd:"" hook:"" help:"Claude Code's hooks."`
	Watch      claudeWatchCmd      `cmd:"" help:"Claude Code's monitor: print one line for each thing that should wake this session (with --via mod, for the plugin's mod in Claude Desktop, which submits each line as a prompt)."`
	RefreshDue claudeRefreshDueCmd `cmd:"" name:"refresh-due" help:"For the plugin's mod at the end of a turn: print the text to submit after clearing the conversation when the session's AI asked to have its conversation refreshed (refresh-request), or nothing."`
	ReloadDue  claudeReloadDueCmd  `cmd:"" name:"reload-due" help:"For the plugin's mod at the end of a turn: print reload when the session's plugin is older than the installed one and /reload-plugins brings the update, or nothing."`
}

type claudeReloadDueCmd struct {
	Session string `required:"" help:"The session id."`
}

// Run は、ターンの終わりに、セッションの会話が読み込んだプラグインを今読み直すかを常駐に訊き、読み直すなら reload を 1 行出す（ほか・常駐が立っていなければ何も出さない）
func (c claudeReloadDueCmd) Run() error {
	claudeDev()
	reloadDue(os.Stdout, c.Session, runningAPI("api/ai/reload-due"))
	return nil
}

type claudeRefreshDueCmd struct {
	Session string `required:"" help:"The session id."`
}

// Run は、ターンの終わりに、セッションの AI が受けたリフレッシュリクエストを常駐に訊き、あれば空にしたあとに打つ文を 1 行出す（無い・常駐が立っていなければ何も出さない）
func (c claudeRefreshDueCmd) Run() error {
	claudeDev()
	refreshDue(os.Stdout, c.Session, runningAPI("api/ai/refresh-due"))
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
	// ReloadStamp は、プラグインを入れる側が .mcp.json の引数に書いた印（読まない。印が変わると、/reload-plugins が MCP のプロセスを新しい本体で立て直す）
	ReloadStamp string `name:"reload-stamp" help:"The stamp the plugin's installer writes, so that /reload-plugins starts this MCP again when the plugin or matomezu changed (not read)."`
}

// Run は、Claude Code の MCP を出す
func (claudeMCPCmd) Run() error {
	entrypoint := os.Getenv(claudeprogram.EntrypointEnv)
	c := claudeMCP(sessionEndsWith(func(name string) string { return claudeprogram.SessionEndsWith(name, entrypoint) }))
	if root := claudeDev(); root != "" {
		c.serverFlags = devServerFlags(root)
	}
	return c.Run()
}

// claudeMCP は、Claude Code の MCP の mcp コマンド（endsWith は --session-ends-with の値）。Claude Code が渡すセッション id と、起動のされ方から決めた AI の UI を添える
func claudeMCP(endsWith string) mcpCmd {
	return mcpCmd{SessionEndsWith: endsWith, Session: os.Getenv(claudeprogram.SessionEnv), DevDir: claudeProjectDir(), AdeWorkspace: adeWorkspaceName, AiUi: claudeprogram.AiUi(os.Getenv(claudeprogram.EntrypointEnv)), JoinedMax: claudeprogram.JoinedMax}
}

type claudeHookCmd struct {
	Prompt          claudePromptCmd          `cmd:"" help:"UserPromptSubmit: tell matomezu the user talked, and add the notes that wait for AI."`
	Model           claudeModelCmd           `cmd:"" help:"SessionStart and PostModelSwitch: tell matomezu the session's model."`
	Permission      claudePermissionCmd      `cmd:"" help:"PreToolUse: let the matomezu tools that only read be used without asking."`
	Stop            claudeStopCmd            `cmd:"" help:"Stop: write the work title to the display name of the ADE workspace this session runs in, if any, tell matomezu how much context the session uses, and keep the turn going once when the session's AI must write what belongs to the work it left and have its conversation cleared first (refresh-request) or be told its conversation could not be cleared."`
	ContextUse      claudeContextUseCmd      `cmd:"" name:"context-use" help:"PostToolUse: tell matomezu how much context the session uses, read from its transcript (prints nothing)."`
	PermissionAsked claudePermissionAskedCmd `cmd:"" name:"permission-asked" help:"PermissionRequest: tell matomezu the session asks the user for leave to use a tool, so that it is not taken as stalled while it waits (prints nothing: the user is asked as usual)."`
}

type claudeStopCmd struct{}

// Run は、ターンの終わりに、作業名を ADE のワークスペースの表示名に書き、コンテキストの量を知らせ、AI がする事が残っていればターンを止めずに続けさせる
func (claudeStopCmd) Run() error {
	claudeDev()
	hook := stdinHook()
	hook.Host = hookHost(claudeprogram.HooksSendHost)
	hookStop(hook)
	sendContextUse(hook, claudeContextUse, runningAPI("api/ai/context-use"))
	blockForHandoff(os.Stdout, hook, runningAPI("api/ai/handoff-due"))
	return nil
}

type claudeContextUseCmd struct{}

// Run は、ツールを使ったあとに、コンテキストの量を知らせる
func (claudeContextUseCmd) Run() error {
	claudeDev()
	hook := stdinHook()
	hook.Host = hookHost(claudeprogram.HooksSendHost)
	sendContextUse(hook, claudeContextUse, runningAPI("api/ai/context-use"))
	return nil
}

type claudePermissionAskedCmd struct{}

// Run は、道具の使用の許可を利用者に求めたことを知らせる（何も書かない。利用者にはいつもどおり聞く）
func (claudePermissionAskedCmd) Run() error {
	claudeDev()
	hook := stdinHook()
	hook.Host = hookHost(claudeprogram.HooksSendHost)
	sendContextUse(hook, claudeContextUse, runningAPI("api/ai/context-use"))
	return nil
}

// claudeContextUse は、Claude Code の会話の記録と設定から、今のコンテキストの量と物差しを読む（設定を重ねるプロジェクトは ProjectDirEnv、無ければフックの cwd）
func claudeContextUse(hook hookInput) (contextUse, bool) {
	project := os.Getenv(claudeprogram.ProjectDirEnv)
	if project == "" {
		project = hook.Cwd
	}
	u := claudeprogram.ReadContextUse(hook.TranscriptPath, project, claudeprogram.ConfigDir(), os.Getenv)
	if u == claudeprogram.NoContextUse {
		return contextUse{}, false
	}
	return contextUse{Used: u.Used, AIScale: u.AIScale}, true
}

type claudePromptCmd struct {
	// Refreshable は、フックを呼ぶプラグインが、リフレッシュリクエストを受けて会話を空にする部品（mod）を持つ（プラグインの hooks.json が渡す。同じ版のプラグインが名乗りと空にする事を揃えて持つ）
	Refreshable bool `help:"The plugin calling this hook clears the conversation on a refresh request (its mod), so tell matomezu the session can be refreshed."`
	// Reloadable は、フックを呼ぶプラグインの mod が、ターンの終わりに matomezu claude-code reload-due を訊いて、自分で /reload-plugins を打つ（名乗りと読み直す事を同じ版のプラグインが揃えて持つ）
	Reloadable bool `help:"The plugin calling this hook reloads itself (its mod runs /reload-plugins when matomezu claude-code reload-due says so)."`
	// ReloadStamp・RestartStamp は、プラグインを入れる側が、入れた写しの hooks.json に書いた印（会話が読み込んだ物。claudeprogram.CompareStamps）
	ReloadStamp  string `name:"reload-stamp" help:"The stamp of what /reload-plugins loads, written by the plugin's installer (compared with the installed plugin's)."`
	RestartStamp string `name:"restart-stamp" help:"The stamp of what only a restart loads (the monitor), written by the plugin's installer."`
}

// Run は、ターンの始まりを知らせ、待つアノテーションを添える
func (c claudePromptCmd) Run(call partCall) error {
	claudeDev()
	hookPrompt(promptClient{
		mismatch:    call.newerPart(),
		host:        hookHost(claudeprogram.HooksSendHost),
		titled:      claudeprogram.HookSetsTitle,
		woken:       claudeprogram.Woken,
		thread:      claudeprogram.ChatThread,
		refreshable: c.Refreshable,
		update:      c.update(),
		joinedMax:   claudeprogram.JoinedMax,
	})
	return nil
}

// update は、会話が読み込んだプラグイン（この行の印）を、今入っているプラグインと比べた知らせ（分からない・古くないなら Fix が空）
func (c claudePromptCmd) update() updateReport {
	installed, ok := claudeprogram.InstalledStamps(claudeprogram.ConfigDir(), os.Getenv(claudeprogram.PluginRootEnv))
	if !ok {
		return updateReport{}
	}
	switch u := claudeprogram.CompareStamps(claudeprogram.Stamps{Reload: c.ReloadStamp, Restart: c.RestartStamp}, installed, c.Reloadable); u {
	case claudeprogram.UpdateReload, claudeprogram.UpdateRestart:
		return updateReport{Fix: string(u), Installed: installed.Key()}
	default:
		return updateReport{}
	}
}

type claudeModelCmd struct{}

// Run は、セッションのモデルとコンテキストの量を知らせる
func (claudeModelCmd) Run() error {
	claudeDev()
	hook := stdinHook()
	hook.Host = hookHost(claudeprogram.HooksSendHost)
	hookModel(hook)
	sendContextUse(hook, claudeContextUse, runningAPI("api/ai/context-use"))
	return nil
}

type claudePermissionCmd struct{}

// Run は、読むだけの matomezu の MCP 公開ツールを、聞かずに使ってよいと答える（常駐を使わない）
func (claudePermissionCmd) Run() error {
	permission(os.Stdout, stdinHook())
	return nil
}

type claudeWatchCmd struct {
	Via string `enum:"monitor,mod" default:"monitor" help:"Who reads the lines: monitor (the plugin's monitor) or mod (the plugin's mod, which runs this only where the monitor is not started; it prints nothing outside Claude Desktop)."`
}

// Run は、このセッションへの起こす知らせを 1 行ずつ出す。送り先エッジは、たどった AI のプログラムと、Claude Code が立てたときのセッション id
// （Windows では、monitor から AI のプログラムまでたどれないことがある。そのときはセッション id だけで合わせる）
func (c claudeWatchCmd) Run() error {
	claudeDev()
	w := watchCmd{Host: hostProcess(), Session: os.Getenv(claudeprogram.SessionEnv), MaxLine: claudeprogram.MaxLine, MaxNotice: claudeprogram.MaxNotice, Gap: claudeprogram.Gap}
	if c.Via == "mod" {
		if !claudeprogram.ModWakes(os.Getenv(claudeprogram.EntrypointEnv)) {
			return nil
		}
		w.MaxLine, w.MaxNotice, w.Gap, w.Escaped = claudeprogram.ModMaxLine, claudeprogram.ModMaxNotice, claudeprogram.ModGap, claudeprogram.ModEscaped
	}
	if w.Host == "" && w.Session == "" {
		return nil
	}
	return w.Run()
}

// blockForHandoff は、セッションの AI がターンを終える前にする事（前の作業の事とノートを書いて会話を空にする頼みか、会話を空にできなかった知らせ）を常駐に訊き、
// あれば止めて続けさせる答えを出す（claudeprogram.KeepTurnGoing）。
// 止めて続けさせたターンの終わり（stop_hook_active）は止めない（1 ターンに 1 度。利用者がそのワーカーブックを直している間は書けず、止め続けると抜けられない）。
// サブエージェント・常駐に届かない・する事が無いなら何も出さない
func blockForHandoff(out io.Writer, hook hookInput, api hookAPI) {
	if api == nil || hook.SessionID == "" || hook.AgentID != "" || hook.StopHookActive {
		return
	}
	body, _ := json.Marshal(map[string]any{"sessionId": hook.SessionID})
	got, err := api(body)
	var reply struct {
		Text string `json:"text"`
	}
	if err != nil || json.Unmarshal(got, &reply) != nil || reply.Text == "" {
		return
	}
	claudeprogram.KeepTurnGoing(out, reply.Text)
}
