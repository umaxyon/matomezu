package main

// Codex のコマンド（matomezu codex ...）。AI を問わない部分は clients.go

import (
	"bytes"
	"context"
	"fmt"
	"github.com/umaxyon/matomezu/clients/agentio"
	codexdeliver "github.com/umaxyon/matomezu/clients/codex/deliver"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"os"
	"slices"
	"time"

	codexprogram "github.com/umaxyon/matomezu/clients/codex/program"
	codexsessionend "github.com/umaxyon/matomezu/clients/codex/sessionend"
	"github.com/umaxyon/matomezu/internal/ptyrun"
)

// codexCmd は、Codex のプラグインが呼ぶコマンドの組
type codexCmd struct {
	MCP     codexMCPCmd     `cmd:"" name:"mcp" help:"Serve the MCP tools for Codex, and hand wake notices to its conversations (with the development server when the plugin was installed from the matomezu repository)."`
	Hook    codexHookCmd    `cmd:"" hook:"" help:"Codex's hooks."`
	Watch   codexWatchCmd   `cmd:"" hidden:"" help:"Hand the wake notices of the Codex process --host to its conversations (matomezu run starts it)."`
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
	switch watch {
	case codexsessionend.MCPProcess:
		return "mcp"
	case codexsessionend.Program:
		return "program"
	}
	return ""
}

// codexTrustUpdatedHooks は、matomezu のプラグインを入れ直して変わったフックを承認し、開いている会話の直し方を返す（承認を書けなかったときも返す。変わった物が無ければ空）
func codexTrustUpdatedHooks(executable string) string {
	changed, err := codexprogram.TrustChangedHooks(executable, os.Stderr)
	if err != nil {
		fmt.Fprintln(os.Stderr, "matomezu could not trust its hooks in Codex:", err)
		return codexprogram.ReapproveText
	}
	if changed {
		return codexprogram.ReapproveText
	}
	return ""
}

// codexHooksStoppedNotice は、Codex の会話 thread（会話を持つ app-server の制御ソケットで読む）が matomezu のフックを承認待ちで止めているときの、AI に伝える文（止めていないか、読めなければ空）。
// Codex は MCP に CODEX_HOME を渡さないので、起こす知らせを渡すのと同じく、家は ~/.codex か matomezu の環境の CODEX_HOME
func codexHooksStoppedNotice(thread string) string {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	list, err := codexdeliver.ThreadHooks(ctx, codexdeliver.SocketPath(codexprogram.Home()), thread, version)
	if err != nil || !codexprogram.HooksStopped(list) {
		return ""
	}
	return codexprogram.StoppedNotice
}

// Run は、Codex の MCP を出し、起こす知らせを Codex の会話に渡す watch も中で動かす。
// matomezu run の中で、matomezu run が watch を持つなら、watch は動かさず、Codex のプロセスがこの会話の続きを持つ（/clear のあとも同じプロセス）と名乗る
func (codexMCPCmd) Run() error {
	c := mcpCmd{SessionEndsWith: codexSessionEndsWith(codexsessionend.Watch()), MetaModel: codexprogram.MetaModel, DevDir: codexprogram.InstalledFrom(codexprogram.Home()), Deliver: codexDeliver(), AdeWorkspace: adeWorkspaceName, StoppedNotice: codexHooksStoppedNotice}
	if run := findRun().asked(); run.host != "" && slices.Contains(run.can, ptyrun.CanWatch) {
		c.SessionEndsWith, c.Deliver, c.CallSession = codexSessionEndsWith(codexsessionend.WatchInRun()), nil, true
	}
	if root := codexDev(); root != "" {
		c.serverFlags = devServerFlags(root)
	}
	return c.Run()
}

// codexDeliver は、起こす知らせを Codex の会話に渡すコマンド
func codexDeliver() []string {
	return append([]string{selfExecutable()}, codexprogram.DeliverArgs...)
}

type codexWatchCmd struct {
	Host string `required:"" help:"Process id of the Codex whose conversations get the notices."`
}

// Run は、Codex のプロセス Host の起こす知らせを、その会話に渡す
func (c codexWatchCmd) Run() error {
	codexDev()
	return (&watchCmd{Host: c.Host, Deliver: codexDeliver()}).Run()
}

type codexHookCmd struct {
	Prompt     codexPromptCmd     `cmd:"" help:"UserPromptSubmit: tell matomezu the user talked, and add the notes that wait for AI."`
	Model      codexModelCmd      `cmd:"" help:"SessionStart: tell matomezu the session's model and how much context it uses."`
	Stop       codexStopCmd       `cmd:"" help:"Stop and Interrupt: write the work title to the display name of the ADE workspace this session runs in, if any, and tell matomezu how much context the session uses and how many commits only its git branch has; at a Stop, keep the turn going once when the session's AI must have its conversation cleared first, must be told it could not be cleared, or, once for each work, must be told to go on with the work it holds while not waiting for the user."`
	ContextUse codexContextUseCmd `cmd:"" name:"context-use" help:"PostToolUse, PostCompact and PermissionRequest: tell matomezu how much context the session uses, read from its rollout, and that a tool was used or the user is asked for leave to use one (prints nothing: the user is asked as usual)."`
}

type codexStopCmd struct{}

// Run は、ターンの終わり（割り込まれたときも）に、作業名を ADE のワークスペースの表示名に書き、ターンの終わりとコンテキストの量を知らせる。
// matomezu run の中でリフレッシュリクエストのやり方があるなら、割り込まれたのでないターンの終わりに、AI がする事が残っていればターンを止めずに続けさせ、
// 無ければ、AI のリフレッシュリクエスト（会話のクリアをして文を打つ、または会話のコンパクト）を matomezu run に頼む
func (codexStopCmd) Run() error {
	codexDev()
	hook := stdinHook()
	run := findRun().asked()
	event := hook.HookEventName
	// matomezu run が会話のクリアかコンパクトの頼みをまだ待っているなら（下書きが消えるのを待つ間に、利用者が話しかけた）、そのまま任せる（続けさせもしない）
	keepable := !run.pending && codexprogram.ClearableTurnEnd(event)
	refreshable := len(run.refreshModes()) > 0 && keepable
	hook.HookEventName = codexprogram.TurnEndName(event)
	hook.Host = codexHookHost(run)
	hookStop(hook)
	sendContextUse(hook, codexContextUse, runningAPI("api/ai/context-use"))
	_, _ = os.Stdout.Write(endCodexTurn(event, keepable, refreshable, codexTurnEnd{
		notify: func(event string) { run.notify(event, hook.SessionID) },
		keep: func() []byte {
			var keep bytes.Buffer
			blockForHandoff(&keep, hook, runningAPI("api/ai/handoff-due"), agentio.KeepTurnGoing)
			return keep.Bytes()
		},
		refresh: func() refreshAsked { return refreshDue(hook.SessionID, runningAPI("api/ai/refresh-due")) },
		clearThen: func(text string) {
			run.typeAfterClear(hook.SessionID, ptyrun.Clear{Command: ptyrun.Command{Line: codexprogram.ClearCommand, Refused: codexprogram.ClearRefused, Wait: codexprogram.ClearWait}}, text)
		},
		compact: func() {
			run.typeCompact(hook.SessionID, ptyrun.Compact{Command: ptyrun.Command{Line: codexprogram.CompactCommand, Refused: codexprogram.CompactRefused, Wait: codexprogram.ClearWait}, Most: codexprogram.CompactMost})
		},
	}))
	return nil
}

// codexTurnEnd は、endCodexTurn が使う、常駐と matomezu run への問い合わせ
type codexTurnEnd struct {
	notify    func(event string)  // matomezu run にフックの出来事を知らせる
	keep      func() []byte       // AI がする事が残っていれば、ターンを続けさせる答え（無ければ空）
	refresh   func() refreshAsked // AI のリフレッシュリクエスト（無ければ Mode が空）
	clearThen func(text string)   // matomezu run に、会話のクリアをしてから text を打つよう頼む
	compact   func()              // matomezu run に、会話のコンパクトを頼む
}

// endCodexTurn は、Codex のターンの終わりのフックの出来事 event で、フックの答え（ターンを続けさせるなら、その答え）を返す。
// 続けさせてよい（keepable: 割り込まれたのでなく、matomezu run が会話のクリアかコンパクトの頼みを待っていない）ターンの終わりなら、AI がする事が残っていれば続けさせる。
// 続けさせるときは入力待ちを知らせない（matomezu run が、続くターンに文を打たないように）。
// リフレッシュリクエストのやり方がある（refreshable）なら、続けさせないときに、AI のリフレッシュリクエストをそのやり方で頼む
func endCodexTurn(event string, keepable, refreshable bool, t codexTurnEnd) []byte {
	if keepable {
		if keep := t.keep(); len(keep) > 0 {
			return keep
		}
	}
	t.notify(codexprogram.RunEvent(event))
	if !refreshable {
		return nil
	}
	switch due := t.refresh(); due.Mode {
	case aiwire.RefreshClear:
		t.clearThen(due.Text)
	case aiwire.RefreshCompact:
		t.compact()
	}
	return nil
}

// codexHookHost は、フックが常駐に添える Codex のプロセス id。matomezu run の中なら、会話を 1 つずつしか持たない Codex のプロセス（たどれたとき）。
// 外なら添えない（共有の常駐は、全部の会話のプロセス id が同じ。codexprogram.HooksSendHost）
func codexHookHost(run runPlace) string {
	if run.host != "" {
		return run.host
	}
	return hookHost(codexprogram.HooksSendHost)
}

type codexContextUseCmd struct{}

// Run は、ツールを使ったあと・会話のコンパクトのあと・許可を求めたときに、コンテキストの量を知らせる（matomezu run の中なら、それにもフックの出来事を知らせる）。
// 会話のコンパクトのあと（PostCompact）なら、会話のコンパクトが済んだと常駐に知らせる（渡し直す文は、次の SessionStart で渡す。PostCompact の答えは AI に届かない）
func (codexContextUseCmd) Run() error {
	codexDev()
	hook := stdinHook()
	run := findRun()
	run.notify(codexprogram.RunEvent(hook.HookEventName), hook.SessionID)
	hook.Host = codexHookHost(run)
	sendContextUse(hook, codexContextUse, runningAPI("api/ai/context-use"))
	if hook.HookEventName == codexprogram.PostCompactName {
		compacted(hook.SessionID, 0, runningAPI("api/ai/compacted"))
	}
	return nil
}

// codexContextUse は、Codex の会話の記録（rollout）から、今のコンテキストの量と上限を読む（codexprogram の context.go）
func codexContextUse(hook hookInput) (aiwire.ContextUse, bool) {
	u := codexprogram.ReadContextUse(hook.TranscriptPath)
	if u == agentio.NoContextUse {
		return aiwire.ContextUse{}, false
	}
	return aiwire.ContextUse(u), true
}

type codexPromptCmd struct{}

// Run は、ターンの始まりを知らせ、待つアノテーションを添える（matomezu run の中なら、それがさせられるリフレッシュリクエストのやり方を名乗る）
func (codexPromptCmd) Run(call partCall) error {
	codexDev()
	run := findRun().asked()
	hookPrompt(promptClient{host: codexHookHost(run), titled: codexprogram.HookSetsTitle, mismatch: call.newerPart(), refresh: run.refreshModes(), seen: func(hook hookInput) {
		run.notify(codexprogram.RunEvent(hook.HookEventName), hook.SessionID)
	}})
	return nil
}

type codexModelCmd struct{}

// Run は、セッションのモデルとコンテキストの量を知らせる。会話のコンパクトのあとの始まり（Codex では、そのあと最初に打った文で来る）なら、
// 参加を伝える文を会話に渡し直す（hookCompacted）
func (codexModelCmd) Run() error {
	codexDev()
	hook := stdinHook()
	run := findRun()
	run.notify(codexprogram.RunEvent(hook.HookEventName), hook.SessionID)
	hook.Host = codexHookHost(run)
	hookModel(hook)
	sendContextUse(hook, codexContextUse, runningAPI("api/ai/context-use"))
	hookCompacted(os.Stdout, hook, 0, runningAPI("api/ai/compacted"))
	return nil
}

// codexRun は、matomezu run codex の事情
var codexRun = &ptyProgram{
	command:     codexprogram.RunCommand,
	watch:       codexprogram.WatchArgs,
	clears:      codexprogram.ClearCommands,
	keeps:       codexprogram.KeepCommands,
	promptShown: codexprogram.PromptShown,
	notice:      func(body string) ptyrun.Event { return ptyrun.Event(codexprogram.NoticeEvent(body)) },
}

type deliverCodexCmd struct{}

// Run は、標準入力の本文を、MATOMEZU_SESSION の Codex の会話に渡す。matomezu run の疑似端末の中なら、matomezu run にCLIプロンプトへ打たせる
// （打てないあいだと、打ってもターンが始まらなかったときは失敗と答え、常駐が間を置いて渡し直す。始まらなかったときは、matomezu run が次のターンの終わりまで打たない）。
// でなければ共有の常駐（app-server）に渡す
func (deliverCodexCmd) Run() error {
	return deliverWith("codex deliver", func(ctx context.Context, session, text string) (delivered, absent bool, err error) {
		if socket := runSocket(); socket != "" {
			got, err := ptyrun.Type(ctx, socket, session, text)
			return got == ptyrun.Delivered, got == ptyrun.Absent, err
		}
		got, err := codexdeliver.Deliver(ctx, codexdeliver.SocketPath(os.Getenv("CODEX_HOME")), session, text, version)
		return got == agentio.Delivered, got == agentio.Absent, err
	})
}
