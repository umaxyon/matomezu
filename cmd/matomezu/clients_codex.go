package main

// Codex のコマンド（matomezu codex ...）。AI を問わない部分は clients.go

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"github.com/umaxyon/matomezu/clients/agentio"
	codexdeliver "github.com/umaxyon/matomezu/clients/codex/deliver"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	codexprogram "github.com/umaxyon/matomezu/clients/codex/program"
	codexsessionend "github.com/umaxyon/matomezu/clients/codex/sessionend"
	"github.com/umaxyon/matomezu/internal/mcp"
	"github.com/umaxyon/matomezu/internal/ptyrun"
)

// codexCmd は、Codex のプラグインが呼ぶコマンドの組
type codexCmd struct {
	MCP        codexMCPCmd        `cmd:"" name:"mcp" help:"Serve the MCP tools for Codex, and hand wake notices to its conversations (with the development server when the plugin was installed from the matomezu repository)."`
	Hook       codexHookCmd       `cmd:"" hook:"" help:"Codex's hooks."`
	Watch      codexWatchCmd      `cmd:"" hidden:"" help:"Hand the wake notices of the Codex process --host to its conversations (matomezu run starts it)."`
	TrustHooks codexTrustHooksCmd `cmd:"" name:"trust-hooks" hidden:"" help:"Trust matomezu's hooks again for Codex after its plugin was copied from a folder, when Codex reads the same contents (the development tester runs it)."`
	Deliver    deliverCodexCmd    `cmd:"" help:"Hand a wake notice to a Codex conversation: typed into its input by matomezu run when Codex runs in it, otherwise through the app-server (daemon) of CODEX_HOME (~/.codex when unset): the text on stdin, the conversation in MATOMEZU_SESSION. With --host, a conversation that another app-server holds (such as the desktop app's) is woken through Codex's queue instead, with a fixed short text. Exits 0 when delivered, 3 when the conversation is not there, 4 when it was woken but the text was not handed (it comes with the AI's next matomezu call), 1 when it failed."`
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

// codexMCP は、Codex の MCP のコマンド: matomezu run の中で、matomezu run が watch を持つか（inRun）、プラグインを入れた元のフォルダ devDir。
// どちらでも呼び出しの会話の id を添える（CallSession）: 会話を resume で開き直すと MCP が立て直され、join で受けた参加の id を失うため
func codexMCP(inRun bool, devDir string) mcpCmd {
	c := mcpCmd{SessionEndsWith: codexSessionEndsWith(codexsessionend.Watch()), CallSession: true, Experimental: codexprogram.Experimental, MetaModel: codexprogram.MetaModel, metaOwn: codexprogram.MetaOwnSession, DevDir: devDir, WatchArgs: codexprogram.WatchArgs, AdeWorkspace: adeWorkspaceName, JoinedMax: codexprogram.JoinedMax, StoppedFix: codexHooksStoppedFix}
	if inRun {
		c.SessionEndsWith, c.WatchArgs = codexSessionEndsWith(codexsessionend.WatchInRun()), nil
	}
	return c
}

// codexRefuseJoin は、Codex の会話の join を断るかを見る関数。codex exec で動いていれば、matomezu run の中でも断る。
// 端末の Codex は、matomezu run の外だと言い切れるとき（outside）だけ断る。どちらも確かめられなければ断らない。
// 端末で作った会話でも、今も端末の Codex が持っていると確かめられたとき（atTerminal）だけ断る（デスクトップ版などで開き直した物は断らない）
// 会話の id が無いだけなら、あとでフックが会話を結べる。MCP の親が別のプログラムと分かったときだけ断る。
func codexRefuseJoin(home, launcher string, outside bool, atTerminal func() bool) func(session string) *mcp.JoinRefusal {
	return func(session string) *mcp.JoinRefusal {
		switch {
		case strings.TrimSpace(session) == "" && codexprogram.OtherLauncher(launcher):
			return mcp.OutsideConversation(codexprogram.ReopenWithPlugin)
		case codexprogram.InExec(home, session):
			return mcp.OneShotRun(codexprogram.ExecCommand, codexprogram.ReopenAfterExec(session))
		case outside && codexprogram.InTerminal(home, session) && atTerminal():
			return mcp.NotInRun(codexprogram.ReopenInRun(session))
		}
		return nil
	}
}

// codexAtTerminal は、会話を持つ Codex（MCP の親）が、端末の Codex の物（共有の app-server か、端末の Codex のプロセス）か。
// デスクトップ版・VS Code の拡張などの app-server と、確かめられないときは偽
func codexAtTerminal() bool {
	host := hostProcess()
	if host == "" {
		return false
	}
	if !codexprogram.OwnServer(codexprogram.Home(), host) {
		return true
	}
	args := processArgs(host)
	return len(args) > 0 && !codexprogram.ServesApp(args)
}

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

// codexTrustUpdatedHooks は、matomezu のプラグインを包みのフォルダ bundle から入れ直して変わったフックを、利用者に訊いてから（yes なら訊かずに）承認し、利用者に伝える文を返す（変わった物が無ければ空）。
// 承認するのは、Codex が読む中身が包みと同じときだけ。会話を持つ app-server（制御ソケット）があればそこに書き、開いている会話にも読み直させる
func codexTrustUpdatedHooks(executable, bundle string, yes bool) string {
	content, err := codexprogram.BundleHash(bundle)
	if err != nil {
		fmt.Fprintln(os.Stderr, "matomezu could not read its plugin for Codex:", err)
		return codexprogram.ReapproveText()
	}
	request := codexSettingsRequest(executable)
	params, err := codexprogram.HooksListParams()
	if err != nil {
		return codexprogram.ReapproveText()
	}
	list, err := request("hooks/list", params)
	if err != nil {
		fmt.Fprintln(os.Stderr, "matomezu could not read its hooks in Codex:", err)
		return codexprogram.ReapproveText()
	}
	edits, foreign, err := codexprogram.ChangedHooks(list, content)
	switch {
	case err != nil:
		fmt.Fprintln(os.Stderr, "matomezu could not read its hooks in Codex:", err)
		return codexprogram.ReapproveText()
	case foreign:
		return fmt.Sprintf(codexprogram.ForeignText, bundle) + " " + codexprogram.ReapproveText()
	case len(edits) == 0:
		return ""
	}
	if !yes && !askYes(codexprogram.AskText) {
		return codexprogram.ReapproveText()
	}
	if _, err := request("config/batchWrite", codexprogram.TrustParams(edits)); err != nil {
		fmt.Fprintln(os.Stderr, "matomezu could not trust its hooks in Codex:", err)
		return codexprogram.ReapproveText()
	}
	return codexprogram.TrustedText()
}

// codexSettingsRequest は、Codex の app-server に頼みを 1 つ送る物: 会話を持つ app-server（CODEX_HOME の制御ソケット）があればそこへ、無ければ立てた app-server へ
func codexSettingsRequest(executable string) func(method string, params any) ([]byte, error) {
	socket := codexdeliver.SocketPath(codexprogram.Home())
	return func(method string, params any) ([]byte, error) {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if result, err := codexdeliver.Request(ctx, socket, version, method, params); err == nil {
			return result, nil
		}
		return codexprogram.Request(executable, os.Stderr, 0, method, params)
	}
}

// codexAllowTools は、Codex の設定に matomezu の MCP 公開ツールの許可の形が決めてなければ、ask で訊いてから聞かずに呼ぶ形を書き、利用者に伝える文を返す（決めてあれば空）。
// request は Codex の app-server に頼みを 1 つ送る物
func codexAllowTools(request func(method string, params any) ([]byte, error), ask func(question string) bool) string {
	config, err := request("config/read", codexprogram.ReadConfigParams())
	if err != nil {
		fmt.Fprintln(os.Stderr, "matomezu could not read the Codex settings:", err)
		return codexprogram.AllowFixText
	}
	set, err := codexprogram.ToolsApprovalSet(config)
	switch {
	case err != nil:
		fmt.Fprintln(os.Stderr, "matomezu could not read the Codex settings:", err)
		return codexprogram.AllowFixText
	case set:
		return ""
	case !ask(codexprogram.AllowAsk):
		return codexprogram.AllowFixText
	}
	if _, err := request("config/batchWrite", codexprogram.AllowToolsParams()); err != nil {
		fmt.Fprintln(os.Stderr, "matomezu could not write the Codex settings:", err)
		return codexprogram.AllowFixText
	}
	return codexprogram.AllowedText
}

// codexHooksStoppedFix は、Codex の会話 thread（会話を持つ app-server の制御ソケットで読む）が matomezu のフックを、利用者が承認し直すまで止めているときの、利用者が直す操作（止めていないか、読めなければ空）。
// Codex は MCP に CODEX_HOME を渡さないので、起こす知らせを渡すのと同じく、家は ~/.codex か matomezu の環境の CODEX_HOME。
// 共有の物とは別の app-server（デスクトップ版など）が持つ会話なら、その app-server には訊けないので、同じ設定を読む app-server を立てて、フォルダで頼んだ一覧だけを見る
func codexHooksStoppedFix(thread string) string {
	if host := hostProcess(); codexprogram.OwnServer(codexprogram.Home(), host) {
		if !codexOwnServerHooksStopped(host) {
			return ""
		}
		if runSocket() != "" {
			return codexprogram.StoppedFixInRun(thread)
		}
		if codexAtTerminal() {
			return codexprogram.StoppedFix // matomezu run の外で、共有の app-server を使わない端末の Codex
		}
		return codexprogram.StoppedFixOwnServer
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	socket := codexdeliver.SocketPath(codexprogram.Home())
	// 会話から見た一覧は、宣言の変わりだけを数える（中身の変わりは動かすときに確かめる）ので、フォルダで頼んだ一覧（中身の変わりも数える）と合わせて見る
	own, err := codexdeliver.ThreadHooks(ctx, socket, thread, version)
	if err != nil {
		return ""
	}
	lists := [][]byte{own}
	if params, err := codexprogram.HooksListParams(); err == nil {
		if here, err := codexdeliver.Request(ctx, socket, version, "hooks/list", params); err == nil {
			lists = append(lists, here)
		}
	}
	if !codexprogram.HooksStopped(lists...) {
		return ""
	}
	return codexprogram.StoppedFix
}

// codexStoppedInTurn は、matomezu run の中の Codex が、呼び出し（_meta が meta）のターンで matomezu のフックを動かしていないときの、利用者が直す操作を返す関数（動かしたか分からなければ空。中でなければ nil）。
// 承認し直したあとも、開いていた会話だけは止まったままになり、設定を読む app-server に訊いても分からないので、そのターンのフックを matomezu run が聞いたかで見る
func codexStoppedInTurn(run runPlace) func(session string, meta json.RawMessage) string {
	if run.socket == "" {
		return nil
	}
	return func(session string, meta json.RawMessage) string {
		if turn := codexprogram.UserTurn(meta); turn == "" || !run.missed(turn) {
			return ""
		}
		return codexprogram.StoppedFixInRun(session)
	}
}

// codexHooksLimit は、join の答えに添えるフックの様子を、立てた app-server に訊くのを待つ上限（join の答えを長く待たせない）
const codexHooksLimit = 5 * time.Second

// codexOwnServerHooksStopped は、共有の app-server とは別の Codex のプロセス host と同じ設定を読む app-server を立てて訊いたとき、matomezu のフックが止まっているか（読めなければ偽）
func codexOwnServerHooksStopped(host string) bool {
	params, err := codexprogram.HooksListParams()
	if err != nil {
		return false
	}
	executable, err := codexExecutable(host)
	if err != nil {
		return false
	}
	list, err := codexprogram.Request(executable, os.Stderr, codexHooksLimit, "hooks/list", params)
	return err == nil && codexprogram.HooksStopped(list)
}

// codexExecutable は、会話を持つ Codex のプロセス host の実行ファイル（読めないか Codex でなければ、PATH などで見つかる codex）。
// 会話を持つ物と同じ版の app-server を立てるため（デスクトップ版だけを入れた人には、PATH に codex が無い）
func codexExecutable(host string) (string, error) {
	if path := processExecutable(host); procName(filepath.Base(path)) == "codex" {
		return path, nil
	}
	return findProgram("codex")
}

// Run は、Codex の MCP を出し、起こす知らせを Codex の会話に渡す watch（codex watch）も子のプロセスで動かす。
// matomezu run の中で、matomezu run が watch を持つなら、watch は動かさず、Codex のプロセスがこの会話の続きを持つ（/clear のあとも同じプロセス）と名乗る
func (codexMCPCmd) Run() error {
	run := findRun().asked()
	c := codexMCP(run.host != "" && slices.Contains(run.can, ptyrun.CanWatch), codexprogram.InstalledFrom(codexprogram.Home()))
	if root := codexDev(); root != "" {
		c.serverFlags = devServerFlags(root)
	}
	c.StoppedInTurn = codexStoppedInTurn(run)
	_, launcher := hostProgram()
	c.RefuseJoin = codexRefuseJoin(codexprogram.Home(), procName(launcher), outsideRun(), codexAtTerminal)
	if run.host != "" {
		// 開き直した会話には、最初のターンまでフックが来ない。matomezu run に Codex のプロセス id を知らせ、どの会話かを調べさせる（ptyrun.Options.Reopened）
		go run.notify(string(ptyrun.EventOther), "", "")
	}
	return c.Run()
}

// codexDeliver は、起こす知らせを、Codex のプロセス host の会話に渡すコマンド
func codexDeliver(host string) []string {
	return append(append([]string{selfExecutable()}, codexprogram.DeliverArgs...), "--host", host)
}

type codexWatchCmd struct {
	Host   string `required:"" help:"Process id of the Codex whose conversations get the notices."`
	Opened string `help:"Session id of the conversation that Codex reopened (matomezu run gives it). Without it, the conversations are read from the app-server when --host is one."`
}

// Run は、Codex のプロセス Host の起こす知らせを、その会話に渡す
func (c codexWatchCmd) Run() error {
	codexDev()
	return c.watch().Run()
}

// watch は、Codex のプロセス Host の起こす知らせの watch
func (c codexWatchCmd) watch() *watchCmd {
	look := &openedLook{sessions: func() []string { return codexLoaded(c.Host) }, waits: codexprogram.OpenedWaits}
	if c.Opened != "" {
		look.sessions = func() []string { return codexStillOpen(c.Host, c.Opened) }
		look.endWithHost = codexsessionend.WatchInRun() == codexsessionend.Program
	}
	return &watchCmd{Host: c.Host, MaxNotice: typedMost(), Deliver: codexDeliver(c.Host), Opened: look}
}

// codexStillOpen は、会話を 1 つずつしか持たない Codex のプロセス host が、起動のときに開き直した会話 session を今も開いていれば、その id
// （ほかの会話に替わったか、確かめられなければ空: 本体の入れ替えで起動し直した watch も、起動のときの引数を持ち続ける）
func codexStillOpen(host, session string) []string {
	if codexReopened(host) != session {
		return nil
	}
	return []string{session}
}

// codexReopened は、会話を 1 つずつしか持たない Codex のプロセス host が今開いている、前のターンのある会話の id（無ければ空）
func codexReopened(host string) string {
	return codexprogram.OpenedConversation(openFiles(host))
}

// codexLoaded は、Codex のプロセス host が共有の app-server（制御ソケットの物）なら、今持っている会話の id（違うか、確かめられなければ空:
// 別の app-server の会話を host の物と取り違えないように）
func codexLoaded(host string) []string {
	home := codexprogram.Home()
	if codexprogram.DaemonPID(home) != host {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	loaded, _ := codexdeliver.Loaded(ctx, codexdeliver.SocketPath(home), version)
	return loaded
}

type codexHookCmd struct {
	Prompt     codexPromptCmd     `cmd:"" help:"UserPromptSubmit: tell matomezu the user talked, and add the notes that wait for AI."`
	Model      codexModelCmd      `cmd:"" help:"SessionStart: tell matomezu the session's model and how much context it uses."`
	Stop       codexStopCmd       `cmd:"" help:"Stop and Interrupt: write the work title to the display name of the ADE workspace this session runs in, if any, and tell matomezu how much context the session uses and how many commits only its git branch has; at a Stop, keep the turn going once when the session's AI must have its conversation cleared first, must be told it could not be cleared, or, once for each work, must be told to go on with the work it holds while not waiting for the user."`
	ContextUse codexContextUseCmd `cmd:"" name:"context-use" help:"PostToolUse, PostCompact and PermissionRequest: tell matomezu how much context the session uses, read from its rollout, and that a tool was used or the user is asked for leave to use one (prints nothing: the user is asked as usual)."`
}

// renameCodexSession は作業名を付ける。接続できなくても、本来のフックの仕事は続ける。
func renameCodexSession(session, title string) {
	ctx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
	defer cancel()
	_ = codexdeliver.RenameThread(ctx, codexdeliver.SocketPath(codexprogram.Home()), session, version, title)
}

// codexHooks は、Codex のフックが使う常駐と matomezu run への口（テストで差し替える）
type codexHooks struct {
	hookPorts
	renameSession func(session, title string)       // 会話に作業名を付ける
	notify        func(event, session, turn string) // matomezu run にフックの出来事を知らせる（中でなければ何もしない）
	away          func() bool                       // 利用者が端末の前にいないと matomezu run が分かるか
	pending       bool                              // matomezu run が会話のクリアかコンパクトの頼みを待っているか
	refresh       []string                          // matomezu run ができるリフレッシュリクエストのやり方
	clearThen     func(session, text string)        // matomezu run に、会話のクリアをしてから text を打つよう頼む
	compact       func(session string)              // matomezu run に、会話のコンパクトを頼む
}

// liveCodexHooks は、立っている常駐と、このフックが中で動いている matomezu run を使う口（askRun なら、matomezu run ができる事と待つ頼みも訊く）
func liveCodexHooks(askRun bool) codexHooks {
	run := findRun()
	if askRun {
		run = run.asked()
	}
	return codexHooks{
		hookPorts:     liveHookPorts(func() string { return codexHookHost(run) }),
		renameSession: renameCodexSession,
		notify:        run.notify, away: run.away, pending: run.pending, refresh: run.refreshModes(),
		clearThen: func(session, text string) {
			run.typeAfterClear(session, ptyrun.Clear{Command: ptyrun.Command{Line: codexprogram.ClearCommand, Refused: codexprogram.ClearRefused, Wait: codexprogram.ClearWait}}, text)
		},
		compact: func(session string) {
			run.typeCompact(session, ptyrun.Compact{Command: ptyrun.Command{Line: codexprogram.CompactCommand, Refused: codexprogram.CompactRefused, Wait: codexprogram.ClearWait}, Most: codexprogram.CompactMost})
		},
	}
}

type codexStopCmd struct{}

// Run は、ターンの終わり（割り込まれたときも）に、作業名を ADE のワークスペースの表示名に書き、呼び出しの結果に載った知らせが AI に渡ったかを確かめ、ターンの終わりとコンテキストの量を知らせる。
// matomezu run の中でリフレッシュリクエストのやり方があるなら、割り込まれたのでないターンの終わりに、AI がする事が残っていればターンを止めずに続けさせ、
// 無ければ、AI のリフレッシュリクエスト（会話のクリアをして文を打つ、または会話のコンパクト）を matomezu run に頼む
func (codexStopCmd) Run() error {
	codexDev()
	_, _ = os.Stdout.Write(liveCodexHooks(true).stop(stdinHook()))
	return nil
}

// stop は、フックの答え（無ければ空）を返す
func (h codexHooks) stop(hook hookInput) []byte {
	event := hook.HookEventName
	// matomezu run が会話のクリアかコンパクトの頼みをまだ待っているなら（下書きが消えるのを待つ間に、利用者が話しかけた）、そのまま任せる（続けさせもしない）
	keepable := !h.pending && codexprogram.ClearableTurnEnd(event)
	refreshable := len(h.refresh) > 0 && keepable
	hook.HookEventName = codexprogram.TurnEndName(event)
	hook.Host = h.host()
	hook.RenameSession = h.renameSession
	h.workTitle(hook)
	hook.ChecksReplies = true
	checkReplies(hook, codexprogram.Heard, h.api(aiwire.RepliedNoticesPath), h.api(aiwire.HeardRepliesPath))
	hook.Effort = codexprogram.Effort(hook.TranscriptPath)
	sendContextUse(hook, codexContextUse, h.api(aiwire.ContextUsePath))
	return endCodexTurn(event, keepable, refreshable, codexTurnEnd{
		notify: func(event string) { h.notify(event, hook.SessionID, hook.TurnID) },
		keep: func() []byte {
			var keep bytes.Buffer
			blockForHandoff(&keep, hook, h.api(aiwire.HandoffDuePath), agentio.KeepTurnGoing)
			return keep.Bytes()
		},
		refresh:   func() refreshAsked { return refreshDue(hook.SessionID, h.api(aiwire.RefreshDuePath)) },
		clearThen: func(text string) { h.clearThen(hook.SessionID, text) },
		compact:   func() { h.compact(hook.SessionID) },
	})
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
// 外なら添えない（共有の app-server は、全部の会話のプロセス id が同じ。codexprogram.HooksSendHost）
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
	liveCodexHooks(false).contextUse(os.Stdout, stdinHook())
	return nil
}

func (h codexHooks) contextUse(out io.Writer, hook hookInput) {
	if hook.HookEventName == codexprogram.PostCompactName && hook.AgentID != "" {
		// サブエージェントのコンパクトは、親の会話に頼んだ会話のコンパクトが済んだのではない
		return
	}
	h.notify(codexprogram.RunEvent(hook.HookEventName), hook.SessionID, hook.TurnID)
	if hook.HookEventName == codexprogram.PermissionRequestName && codexprogram.AutoReviewed(hook.TranscriptPath) {
		// 問いには Codex の自動の判定が答え、利用者の画面には出ない（鳥に許可待ちの印を出さない）
		return
	}
	hook.Host = h.host()
	hook.ChecksReplies = true
	hook.Effort = codexprogram.Effort(hook.TranscriptPath)
	sendContextUse(hook, codexContextUse, h.api(aiwire.ContextUsePath))
	if hook.HookEventName == codexprogram.PermissionRequestName {
		h.askPermission(out, hook)
	}
	// ファイルを編集したあと: 編集先の worktree を知らせ、答えの文を AI に渡す（Codex には編集の前に文を渡すフックが無い）
	if hook.HookEventName == "PostToolUse" && hook.ToolName == codexprogram.ApplyPatchName {
		if notice := worktreeEditNotice(hook, codexprogram.PatchPaths(hook.ToolInput), h.api(aiwire.WorktreeEditPath)); notice != "" {
			_, _ = out.Write(hookContextOutput("PostToolUse", notice))
		}
	}
	if hook.HookEventName == codexprogram.PostCompactName {
		compacted(hook.SessionID, 0, h.api(aiwire.CompactedPath))
	}
}

// codexPermissionWait は、許可を求めたフックが、利用者が画面で答えるのを待つ上限（Codex がフックを待つ、初めの 600 秒より短く。延ばすとフックの定義が変わり、利用者が承認し直すことになる）
const codexPermissionWait = 570 * time.Second

// askPermission は、許可を求めたフックで、利用者が画面で答えるのを待ち、その答えを Codex に返す。
// Codex は、フックが終わるまで端末に問いを出さないので、待つのは、利用者が端末の前にいないと matomezu run が分かる間だけ
func (h codexHooks) askPermission(out io.Writer, hook hookInput) {
	call, ok := codexprogram.PermissionCall(hook.ToolName, hook.ToolInput)
	if !ok || !h.away() {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), codexPermissionWait)
	defer cancel()
	go func() {
		// 利用者が端末に戻ったら、待つのをやめる（Codex が端末に問いを出す）
		for h.away() {
			time.Sleep(codexAwayEvery)
		}
		cancel()
	}()
	if waitPermission(ctx, out, hook, call, h.permission()) {
		// 端末に問いは出ない。matomezu run に、キーを問いへの答えと見るのをやめさせる
		h.notify(codexprogram.RunEventTool, hook.SessionID, hook.TurnID)
	}
}

// codexAwayEvery は、利用者が端末に戻ったかを matomezu run に訊く間
const codexAwayEvery = 300 * time.Millisecond

// codexContextUse は、Codex の会話の記録（rollout）から、今のコンテキストの量と上限を読む（codexprogram の context.go）
func codexContextUse(hook hookInput) (aiwire.ContextUse, bool) {
	u := codexprogram.ReadContextUse(hook.TranscriptPath, codexprogram.Home())
	if u == agentio.NoContextUse {
		return aiwire.ContextUse{}, false
	}
	return aiwire.ContextUse(u), true
}

type codexPromptCmd struct{}

// Run は、ターンの始まりを知らせ、待つアノテーションを添える（matomezu run の中なら、それがさせられるリフレッシュリクエストのやり方を名乗る）
func (codexPromptCmd) Run(call partCall) error {
	codexDev()
	liveCodexHooks(true).talk(os.Stdout, stdinHook(), call.newerPart())
	return nil
}

// talk は、ターンの始まりのフック（mismatch は、部品がこの matomezu より新しい事。新しくなければ nil）
func (h codexHooks) talk(out io.Writer, hook hookInput, mismatch *aiwire.PartMismatch) {
	h.prompt(out, hook, promptClient{
		renameSession: h.renameSession,
		titled:        codexprogram.HookSetsTitle,
		mismatch:      mismatch,
		refresh:       h.refresh,
		joinedMax:     codexprogram.JoinedMax,
		seen: func(hook hookInput) {
			h.notify(codexprogram.RunEvent(hook.HookEventName), hook.SessionID, hook.TurnID)
		},
	})
}

type codexModelCmd struct{}

// Run は、セッションのモデルとコンテキストの量を知らせる。会話のコンパクトのあとの始まり（Codex では、そのあと最初に打った文で来る）なら、
// 参加を伝える文を会話に渡し直す（hookCompacted）
func (codexModelCmd) Run() error {
	codexDev()
	liveCodexHooks(false).model(os.Stdout, stdinHook())
	return nil
}

func (h codexHooks) model(out io.Writer, hook hookInput) {
	h.notify(codexprogram.RunEvent(hook.HookEventName), hook.SessionID, hook.TurnID)
	hook.Host = h.host()
	sendModel(hook, h.api(aiwire.ModelPath))
	hook.ChecksReplies = true
	sendContextUse(hook, codexContextUse, h.api(aiwire.ContextUsePath))
	hookCompacted(out, hook, codexprogram.JoinedMax, h.api(aiwire.CompactedPath))
}

// codexRun は、matomezu run codex の事情
var codexRun = &ptyProgram{
	check:       codexprogram.PrepareRun,
	command:     codexprogram.RunCommand,
	watch:       codexprogram.WatchArgs,
	reopened:    codexReopened,
	clears:      codexprogram.ClearCommands,
	keeps:       codexprogram.KeepCommands,
	promptShown: codexprogram.PromptShown,
	newline:     ptyrun.Newline(codexprogram.RunNewline),
	notice:      func(body string) ptyrun.Event { return ptyrun.Event(codexprogram.NoticeEvent(body)) },
}

type deliverCodexCmd struct {
	Host string `help:"Process id of the Codex that holds the conversation. When it is not the shared daemon, its conversations are woken through Codex's queue."`
}

// Run は、標準入力の本文を、MATOMEZU_SESSION の Codex の会話に渡す。matomezu run の疑似端末の中なら、matomezu run にCLIプロンプトへ打たせる
// （ターンが動いている間など、打てないあいだと、打ってもターンが始まらなかったときは失敗と答え、常駐が間を置いて渡し直す。始まらなかったときは、matomezu run が次のターンの終わりまで打たない）。
// でなければ共有の app-server に渡す。そこに会話が無く、会話を持つ Codex（Host）が共有の app-server とは別の物なら、Codex のキューに決まり文を積んで起こす（本文は、AI の次の呼び出しの結果で渡る）
func (c deliverCodexCmd) Run() error {
	return deliverWith("codex deliver", func(ctx context.Context, session, text string) (agentio.Result, error) {
		if socket := runSocket(); socket != "" {
			got, err := ptyrun.Type(ctx, socket, session, text)
			return agentio.Result(got), err
		}
		home := codexprogram.Home()
		got, err := codexdeliver.Deliver(ctx, codexdeliver.SocketPath(home), session, text, version)
		if got != agentio.Absent || !codexprogram.OwnServer(home, c.Host) {
			return got, err
		}
		executable, err := codexExecutable(c.Host)
		if err != nil {
			return agentio.Absent, err
		}
		return codexprogram.WakeByQueue(ctx, executable, home, session, aiwire.WakeCallText, os.Stderr)
	})
}
