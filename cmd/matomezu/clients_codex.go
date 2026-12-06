package main

// Codex のコマンド（matomezu codex ...）。AI を問わない部分は clients.go

import (
	codexprogram "github.com/umaxyon/matomezu/clients/codex/program"
	codexsessionend "github.com/umaxyon/matomezu/clients/codex/sessionend"
)

// codexCmd は、Codex のプラグインが呼ぶコマンドの組
type codexCmd struct {
	MCP     codexMCPCmd     `cmd:"" name:"mcp" help:"Serve the MCP tools for Codex, and hand wake notices to its conversations (with the development server when the plugin was installed from the matomezu repository)."`
	Hook    codexHookCmd    `cmd:"" hook:"" help:"Codex's hooks."`
	Deliver deliverCodexCmd `cmd:"" help:"Hand a wake notice to a Codex conversation: typed into its input by matomezu run when Codex runs in it, otherwise through the app-server (daemon) of CODEX_HOME (~/.codex when unset): the text on stdin, the conversation in MATOMEZU_SESSION. Exits 0 when delivered, 3 when the app-server does not have that conversation, 1 when it failed."`
}

// codexDev は、Codex のプラグインを matomezu のリポジトリから入れたなら、開発の常駐を使い（起動し直すことがある）、その根を返す
func codexDev() string {
	root := devRoot(codexprogram.InstalledFrom(codexprogram.Home()))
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
	c := mcpCmd{SessionEndsWith: codexSessionEndsWith(codexsessionend.Watch()), MetaModel: codexprogram.MetaModel, DevDir: codexprogram.InstalledFrom(codexprogram.Home()), Deliver: append([]string{selfExecutable()}, codexprogram.DeliverArgs...), AdeWorkspace: adeWorkspaceName}
	if root := codexDev(); root != "" {
		c.serverFlags = devServerFlags(root)
	}
	return c.Run()
}

type codexHookCmd struct {
	Prompt     codexPromptCmd     `cmd:"" help:"UserPromptSubmit: tell matomezu the user talked, and add the notes that wait for AI."`
	Model      codexModelCmd      `cmd:"" help:"SessionStart: tell matomezu the session's model and how much context it uses."`
	Stop       codexStopCmd       `cmd:"" help:"Stop and Interrupt: write the work title to the display name of the ADE workspace this session runs in, if any, and tell matomezu how much context the session uses (prints nothing)."`
	ContextUse codexContextUseCmd `cmd:"" name:"context-use" help:"PostToolUse, PostCompact and PermissionRequest: tell matomezu how much context the session uses, read from its rollout, and that a tool was used or the user is asked for leave to use one (prints nothing: the user is asked as usual)."`
}

type codexStopCmd struct{}

// Run は、ターンの終わり（割り込まれたときも）に、作業名を ADE のワークスペースの表示名に書き、ターンの終わりとコンテキストの量を知らせる
func (codexStopCmd) Run() error {
	codexDev()
	hook := stdinHook()
	runNotify(codexprogram.RunEvent(hook.HookEventName), hook.SessionID)
	hook.HookEventName = codexprogram.TurnEndName(hook.HookEventName)
	hook.Host = hookHost(codexprogram.HooksSendHost)
	hookStop(hook)
	sendContextUse(hook, codexContextUse, runningAPI("api/ai/context-use"))
	return nil
}

type codexContextUseCmd struct{}

// Run は、ツールを使ったあと・圧縮のあと・許可を求めたときに、コンテキストの量を知らせる（matomezu run の中なら、それにもフックの出来事を知らせる）
func (codexContextUseCmd) Run() error {
	codexDev()
	hook := stdinHook()
	runNotify(codexprogram.RunEvent(hook.HookEventName), hook.SessionID)
	hook.Host = hookHost(codexprogram.HooksSendHost)
	sendContextUse(hook, codexContextUse, runningAPI("api/ai/context-use"))
	return nil
}

// codexContextUse は、Codex の会話の記録（rollout）から、今のコンテキストの量と物差しを読む（codexprogram の context.go）
func codexContextUse(hook hookInput) (contextUse, bool) {
	u := codexprogram.ReadContextUse(hook.TranscriptPath)
	if u == codexprogram.NoContextUse {
		return contextUse{}, false
	}
	return contextUse{Used: u.Used, AIScale: u.AIScale}, true
}

type codexPromptCmd struct{}

// Run は、ターンの始まりを知らせ、待つアノテーションを添える
func (codexPromptCmd) Run(call partCall) error {
	codexDev()
	hookPrompt(promptClient{host: hookHost(codexprogram.HooksSendHost), titled: codexprogram.HookSetsTitle, mismatch: call.newerPart(), seen: codexRunSeen})
	return nil
}

type codexModelCmd struct{}

// Run は、セッションのモデルとコンテキストの量を知らせる
func (codexModelCmd) Run() error {
	codexDev()
	hook := stdinHook()
	runNotify(codexprogram.RunEvent(hook.HookEventName), hook.SessionID)
	hook.Host = hookHost(codexprogram.HooksSendHost)
	hookModel(hook)
	sendContextUse(hook, codexContextUse, runningAPI("api/ai/context-use"))
	return nil
}

// codexRunSeen は、話しかけのフックの入力を、matomezu run に知らせる（ターンが始まった）
func codexRunSeen(hook hookInput) {
	runNotify(codexprogram.RunEvent(hook.HookEventName), hook.SessionID)
}
