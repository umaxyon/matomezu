package main

// AI ごとのコマンド（matomezu <AI の名前> ...）: matomezu が配る AI のプラグインが呼ぶ入口。プラグインのコマンドを、シェル（sh・cmd・PowerShell）に依らない
// 1 つの行（matomezu codex hook prompt など）にするために、その AI の事情（clients/<AI の名前>）で、AI の種類を問わないコマンド（mcp・watch・talked など）を組み立てる。
// フックは、何があっても 0 で終える（AI の入力を止めない）

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"

	claudelaunch "github.com/umaxyon/matomezu/clients/claude-code/launch"
	codexlaunch "github.com/umaxyon/matomezu/clients/codex/launch"
	codexsessionend "github.com/umaxyon/matomezu/clients/codex/sessionend"
	opencodelaunch "github.com/umaxyon/matomezu/clients/opencode/launch"
	"github.com/umaxyon/matomezu/internal/server"
)

// devPort は、利用者がポートを選んでいない開発の保管庫（.dev-home）の常駐が待つポート
const devPort = 5300

// devServerFlags は、開発の常駐を使うとき（リポジトリの根 root）の常駐の立て方: 開発の画面を配る web/dist（あれば）
func devServerFlags(root string) serverFlags {
	var f serverFlags
	if info, err := os.Stat(filepath.Join(root, "web", "dist")); err == nil && info.IsDir() {
		f.Web = filepath.Join(root, "web", "dist")
	}
	return f
}

// selfExecutable は、この matomezu の実行ファイル（渡すコマンドに書く）
func selfExecutable() string {
	if self, err := os.Executable(); err == nil {
		return self
	}
	return "matomezu"
}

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
	if d := os.Getenv(claudelaunch.ProjectDirEnv); d != "" {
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
	c := claudeMCP(sessionEndsWith(claudelaunch.SessionEndsWith))
	if root := claudeDev(); root != "" {
		c.serverFlags = devServerFlags(root)
	}
	return c.Run()
}

// claudeMCP は、Claude Code の MCP の mcp コマンド（endsWith は --session-ends-with の値）。Claude Code が渡すセッション id と、起動のされ方から決めた AI の UI を添える
func claudeMCP(endsWith string) mcpCmd {
	return mcpCmd{SessionEndsWith: endsWith, Session: os.Getenv(claudelaunch.SessionEnv), DevDir: claudeProjectDir(), AdeWorkspace: adeWorkspaceName, AiUi: claudelaunch.AiUi(os.Getenv(claudelaunch.EntrypointEnv))}
}

// sessionEndsWith は、mcp --session-ends-with の値: たどった AI のプログラムの名前から、その AI の事情（choose）で決める（たどれなければ、空の名前で聞く）
func sessionEndsWith(choose func(name string) string) string {
	_, name := hostProgram()
	return choose(procName(name))
}

// hookHost は、フックが添える AI のプログラムのプロセス id（その AI の事情 send で添えないなら空）
func hookHost(send bool) string {
	if !send {
		return ""
	}
	return hostProcess()
}

type claudeHookCmd struct {
	Prompt     claudePromptCmd     `cmd:"" help:"UserPromptSubmit: tell matomezu the user talked, and add the notes that wait for AI."`
	Model      claudeModelCmd      `cmd:"" help:"SessionStart and PostModelSwitch: tell matomezu the session's model."`
	Permission claudePermissionCmd `cmd:"" help:"PreToolUse: let the matomezu tools that only read be used without asking."`
	Stop       claudeStopCmd       `cmd:"" help:"Stop: write the work title to the display name of the ADE workspace this session runs in, if any, tell matomezu how much context the session uses, and keep the turn going once when the session's AI must write a handoff page first (refresh-request) or be told its conversation could not be cleared."`
	ContextUse claudeContextUseCmd `cmd:"" name:"context-use" help:"PostToolUse: tell matomezu how much context the session uses, read from its transcript (prints nothing)."`
}

type claudeStopCmd struct{}

// Run は、ターンの終わりに、作業名を ADE のワークスペースの表示名に書き、コンテキストの量を知らせ、AI がする事が残っていればターンを止めずに続けさせる
func (claudeStopCmd) Run() error {
	claudeDev()
	hook := stdinHook()
	hook.Host = hookHost(claudelaunch.HooksSendHost)
	hookStop(hook)
	sendContextUse(hook, claudeContextUse, runningAPI("api/ai/context-use"))
	blockForHandoff(os.Stdout, hook, runningAPI("api/ai/handoff-due"))
	return nil
}

// blockForHandoff は、セッションの AI がターンを終える前にする事（引継ぎページの頼みか、会話を空にできなかった知らせ）を常駐に訊き、
// あれば Claude Code の Stop フックの答え {"decision":"block","reason"} を出して続けさせる。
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
	b, _ := json.Marshal(map[string]string{"decision": "block", "reason": reply.Text})
	fmt.Fprintln(out, string(b))
}

type claudeContextUseCmd struct{}

// Run は、ツールを使ったあとに、コンテキストの量を知らせる
func (claudeContextUseCmd) Run() error {
	claudeDev()
	hook := stdinHook()
	hook.Host = hookHost(claudelaunch.HooksSendHost)
	sendContextUse(hook, claudeContextUse, runningAPI("api/ai/context-use"))
	return nil
}

// claudeContextUse は、Claude Code の会話の記録と設定から、今のコンテキストの量と物差しを読む（設定を重ねるプロジェクトは ProjectDirEnv、無ければフックの cwd）
func claudeContextUse(hook hookInput) (contextUse, bool) {
	project := os.Getenv(claudelaunch.ProjectDirEnv)
	if project == "" {
		project = hook.Cwd
	}
	u := claudelaunch.ReadContextUse(hook.TranscriptPath, project, claudelaunch.ConfigDir(), os.Getenv)
	if u == claudelaunch.NoContextUse {
		return contextUse{}, false
	}
	return contextUse{Used: u.Used, AIScale: u.AIScale}, true
}

type claudePromptCmd struct {
	// Refreshable は、フックを呼ぶプラグインが、リフレッシュリクエストを受けて会話を空にする部品（mod）を持つ（プラグインの hooks.json が渡す。同じ版のプラグインが名乗りと空にする事を揃えて持つ）
	Refreshable bool `help:"The plugin calling this hook clears the conversation on a refresh request (its mod), so tell matomezu the session can be refreshed."`
	// Reloadable は、フックを呼ぶプラグインの mod が、ターンの終わりに matomezu claude-code reload-due を訊いて、自分で /reload-plugins を打つ（名乗りと読み直す事を同じ版のプラグインが揃えて持つ）
	Reloadable bool `help:"The plugin calling this hook reloads itself (its mod runs /reload-plugins when matomezu claude-code reload-due says so)."`
	// ReloadStamp・RestartStamp は、プラグインを入れる側が、入れた写しの hooks.json に書いた印（会話が読み込んだ物。claudelaunch.CompareStamps）
	ReloadStamp  string `name:"reload-stamp" help:"The stamp of what /reload-plugins loads, written by the plugin's installer (compared with the installed plugin's)."`
	RestartStamp string `name:"restart-stamp" help:"The stamp of what only a restart loads (the monitor), written by the plugin's installer."`
}

// Run は、ターンの始まりを知らせ、待つアノテーションを添える
func (c claudePromptCmd) Run(call partCall) error {
	claudeDev()
	hookPrompt(promptClient{
		mismatch:    call.newerPart(),
		host:        hookHost(claudelaunch.HooksSendHost),
		titled:      claudelaunch.HookSetsTitle,
		woken:       claudelaunch.Woken,
		thread:      claudelaunch.ChatThread,
		refreshable: c.Refreshable,
		update:      c.update(),
	})
	return nil
}

// update は、会話が読み込んだプラグイン（この行の印）を、今入っているプラグインと比べた知らせ（分からない・古くないなら Fix が空）
func (c claudePromptCmd) update() updateReport {
	installed, ok := claudelaunch.InstalledStamps(claudelaunch.ConfigDir(), os.Getenv(claudelaunch.PluginRootEnv))
	if !ok {
		return updateReport{}
	}
	switch u := claudelaunch.CompareStamps(claudelaunch.Stamps{Reload: c.ReloadStamp, Restart: c.RestartStamp}, installed, c.Reloadable); u {
	case claudelaunch.UpdateReload, claudelaunch.UpdateRestart:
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
	hook.Host = hookHost(claudelaunch.HooksSendHost)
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
	w := watchCmd{Host: hostProcess(), Session: os.Getenv(claudelaunch.SessionEnv), MaxLine: claudelaunch.MaxLine, MaxNotice: claudelaunch.MaxNotice, Gap: claudelaunch.Gap}
	if c.Via == "mod" {
		if !claudelaunch.ModWakes(os.Getenv(claudelaunch.EntrypointEnv)) {
			return nil
		}
		w.MaxLine, w.MaxNotice, w.Gap, w.Escaped = claudelaunch.ModMaxLine, claudelaunch.ModMaxNotice, claudelaunch.ModGap, claudelaunch.ModEscaped
	}
	if w.Host == "" && w.Session == "" {
		return nil
	}
	return w.Run()
}

// codexCmd は、Codex のプラグインが呼ぶコマンドの組
type codexCmd struct {
	MCP     codexMCPCmd     `cmd:"" name:"mcp" help:"Serve the MCP tools for Codex, and hand wake notices to its conversations (with the development server when the plugin was installed from the matomezu repository)."`
	Hook    codexHookCmd    `cmd:"" hook:"" help:"Codex's hooks."`
	Deliver deliverCodexCmd `cmd:"" help:"Hand a wake notice to a Codex conversation through the app-server (daemon) of CODEX_HOME (~/.codex when unset): the text on stdin, the conversation in MATOMEZU_SESSION. Exits 0 when delivered, 3 when the app-server does not have that conversation, 1 when it failed."`
}

// codexDev は、Codex のプラグインを matomezu のリポジトリから入れたなら、開発の常駐を使い（起動し直すことがある）、その根を返す
func codexDev() string {
	root := devRoot(codexlaunch.InstalledFrom(codexlaunch.Home()))
	if root != "" {
		useDev(root)
	}
	return root
}

type codexMCPCmd struct{}

// codexSessionEndsWith は、codex-session-end の見立て watch を、mcp --session-ends-with の値に読み替える（分からなければ名乗らない）
func codexSessionEndsWith(watch codexsessionend.Process) string {
	if watch == codexsessionend.MCPProcess {
		return "mcp"
	}
	return ""
}

// Run は、Codex の MCP を出し、起こす知らせを Codex の会話に渡す watch も中で動かす
func (codexMCPCmd) Run() error {
	c := mcpCmd{SessionEndsWith: codexSessionEndsWith(codexsessionend.Watch()), MetaModel: codexlaunch.MetaModel, DevDir: codexlaunch.InstalledFrom(codexlaunch.Home()), Deliver: append([]string{selfExecutable()}, codexlaunch.DeliverArgs...), AdeWorkspace: adeWorkspaceName}
	if root := codexDev(); root != "" {
		c.serverFlags = devServerFlags(root)
	}
	return c.Run()
}

type codexHookCmd struct {
	Prompt     codexPromptCmd     `cmd:"" help:"UserPromptSubmit: tell matomezu the user talked, and add the notes that wait for AI."`
	Model      codexModelCmd      `cmd:"" help:"SessionStart: tell matomezu the session's model and how much context it uses."`
	Stop       codexStopCmd       `cmd:"" help:"Stop: write the work title to the display name of the ADE workspace this session runs in, if any, and tell matomezu how much context the session uses (prints nothing)."`
	ContextUse codexContextUseCmd `cmd:"" name:"context-use" help:"PostToolUse and PostCompact: tell matomezu how much context the session uses, read from its rollout (prints nothing)."`
}

type codexStopCmd struct{}

// Run は、ターンの終わりに、作業名を ADE のワークスペースの表示名に書き、コンテキストの量を知らせる
func (codexStopCmd) Run() error {
	codexDev()
	hook := stdinHook()
	hook.Host = hookHost(codexlaunch.HooksSendHost)
	hookStop(hook)
	sendContextUse(hook, codexContextUse, runningAPI("api/ai/context-use"))
	return nil
}

type codexContextUseCmd struct{}

// Run は、ツールを使ったあとと圧縮のあとに、コンテキストの量を知らせる
func (codexContextUseCmd) Run() error {
	codexDev()
	hook := stdinHook()
	hook.Host = hookHost(codexlaunch.HooksSendHost)
	sendContextUse(hook, codexContextUse, runningAPI("api/ai/context-use"))
	return nil
}

// codexContextUse は、Codex の会話の記録（rollout）から、今のコンテキストの量と物差しを読む（codexlaunch の context.go）
func codexContextUse(hook hookInput) (contextUse, bool) {
	u := codexlaunch.ReadContextUse(hook.TranscriptPath)
	if u == codexlaunch.NoContextUse {
		return contextUse{}, false
	}
	return contextUse{Used: u.Used, AIScale: u.AIScale}, true
}

type codexPromptCmd struct{}

// Run は、ターンの始まりを知らせ、待つアノテーションを添える
func (codexPromptCmd) Run(call partCall) error {
	codexDev()
	hookPrompt(promptClient{host: hookHost(codexlaunch.HooksSendHost), titled: codexlaunch.HookSetsTitle, mismatch: call.newerPart()})
	return nil
}

type codexModelCmd struct{}

// Run は、セッションのモデルとコンテキストの量を知らせる
func (codexModelCmd) Run() error {
	codexDev()
	hook := stdinHook()
	hook.Host = hookHost(codexlaunch.HooksSendHost)
	hookModel(hook)
	sendContextUse(hook, codexContextUse, runningAPI("api/ai/context-use"))
	return nil
}

// opencodeCmd は、opencode のプラグインが呼ぶコマンドの組
type opencodeCmd struct {
	MCP     opencodeMCPCmd     `cmd:"" name:"mcp" help:"Serve the MCP tools for opencode."`
	Deliver deliverOpencodeCmd `cmd:"" help:"Hand a wake notice to an opencode conversation through the opencode background server (opencode/service.json under XDG_STATE_HOME, ~/.local/state when unset), as an input that is not the user's (synthetic) marked as a wake notice: the text on stdin, the conversation in MATOMEZU_SESSION. Exits 0 when delivered, 3 when the server does not have that conversation, 1 when it failed."`
}

// opencodeMCPCmd は、opencode の MCP。常駐の立て方は opencode のプラグインが渡す（開発の常駐かを、プラグインが見分ける）
type opencodeMCPCmd struct {
	serverFlags
}

// Run は、opencode の MCP を出す
func (c opencodeMCPCmd) Run() error {
	m := mcpCmd{serverFlags: c.serverFlags, MetaSession: opencodelaunch.MetaSession, AdeWorkspace: adeWorkspaceName}
	return m.Run()
}

// promptClient は、話しかけのフックの、AI のプログラムごとの事情（無い物はゼロ値）
type promptClient struct {
	host   string // AI のプログラムのプロセス id（分からなければ空）
	titled bool   // 答えに会話の題名 sessionTitle を書くか
	// woken は、フックが --woken を渡せない AI のプログラムが、裏の知らせで始まったターンを入力から見分ける物（渡せるなら nil）
	woken func(prompt string) bool
	// thread は、AI のプログラムのプロセス id とセッション id からチャットスレッドの id を読む物（読めない AI のプログラムは nil）
	thread func(host, session string) string
	// refreshable は、フックを呼んだプラグインが、リフレッシュリクエストを受けて会話を空にすると名乗ったか（プラグインがフックの引数で渡す）
	refreshable bool
	// update は、会話が読み込んだプラグインが今入っている物より古いかの知らせ（その AI の事情で比べる。比べない AI は空）
	update updateReport
	// mismatch は、部品が、それを動かすこの matomezu より新しい事（partCall.newerPart。新しくない・分からないなら nil）
	mismatch *server.PartMismatch
}

// hookPrompt は、話しかけのフック: 待つアノテーションの文を添えて、ターンの始まりを常駐に知らせ、フックの答えを出す（c は AI のプログラムごとの事情）
func hookPrompt(c promptClient) {
	hook := stdinHook()
	var notes bytes.Buffer
	writeAnnotations(&notes, hook.SessionID)
	hook.Host = c.host
	hook.Titled = c.titled
	hook.Woken = hook.Woken || (c.woken != nil && c.woken(hook.Prompt))
	hook.Rename = renameAdeWorkspace
	hook.Thread = c.thread
	hook.Refreshable = c.refreshable
	hook.Update = c.update
	hook.PartMismatch = c.mismatch
	talked(os.Stdout, hook, notes.String(), formatHook, runningAPI("api/ai/talked"))
}

// hookStop は、ターンの終わりのフック: 作業名を ADE のワークスペースの表示名に書く（何も出さない。hook はフックの入力）
func hookStop(hook hookInput) {
	hook.Rename = renameAdeWorkspace
	workTitle(hook, runningAPI("api/ai/work-title"))
}

// hookModel は、モデルのフック: セッションのモデルを常駐に知らせる（hook はフックの入力。Host は AI のプログラムのプロセス id、分からなければ空）
func hookModel(hook hookInput) {
	sendModel(hook, runningAPI("api/ai/model"))
}
