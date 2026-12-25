package main

// Antigravity のコマンド（matomezu antigravity ...）。AI を問わない部分は clients.go

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/umaxyon/matomezu/clients/agentio"
	agydeliver "github.com/umaxyon/matomezu/clients/antigravity/deliver"
	agyhub "github.com/umaxyon/matomezu/clients/antigravity/hub"
	agyprogram "github.com/umaxyon/matomezu/clients/antigravity/program"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/mcp"
	"github.com/umaxyon/matomezu/internal/ptyrun"
)

// antigravityCmd は、Antigravity のプラグインが呼ぶコマンドの組
type antigravityCmd struct {
	MCP     antigravityMCPCmd     `cmd:"" name:"mcp" help:"Serve the MCP tools for Antigravity."`
	Hook    antigravityHookCmd    `cmd:"" hook:"" help:"Antigravity's hooks (the hook's JSON on stdin; each prints one JSON that Antigravity reads)."`
	Watch   antigravityWatchCmd   `cmd:"" hidden:"" help:"Hand the wake notices of the Antigravity process --host to its conversations (matomezu run starts it)."`
	Sidecar antigravitySidecarCmd `cmd:"" hidden:"" help:"Hand the wake notices of the conversations of the Antigravity desktop app that started this as its sidecar (the plugin's sidecar starts it). Under the Antigravity CLI it waits doing nothing, as matomezu run hands those."`
	Deliver antigravityDeliverCmd `cmd:"" help:"Hand a wake notice to an Antigravity conversation: typed into its input by matomezu run when Antigravity runs in it, else sent as a system message by the Antigravity desktop app's agentapi when its sidecar started this. The text on stdin, the conversation in MATOMEZU_SESSION. Exits 0 when delivered, 3 when that conversation is not there, 1 when it failed."`
}

// agyDevRoot は、Antigravity から呼ばれた matomezu が使う開発の常駐のリポジトリの根（無ければ空）: 開いているフォルダ dir が matomezu のリポジトリの中ならその根、
// そうでなければ、この実行ファイル exe が開発の常駐の物ならその根。デスクトップ版は、MCP とサイドカーをプラグインのフォルダで立て、フックの入力の cwd も会話の作業用のフォルダになるので、
// フォルダだけでは MCP・フック・サイドカーが同じ常駐にそろわない
func agyDevRoot(dir, exe string) string {
	if root := devRoot(dir); root != "" {
		return root
	}
	return exeDevRoot(exe)
}

// antigravityRun は、matomezu run antigravity の事情（割り込まれたターンの終わりにはフックが来ないので、画面で見る）
var antigravityRun = &ptyProgram{
	command:        agyprogram.RunCommand,
	watch:          agyprogram.WatchArgs,
	clears:         agyprogram.ClearCommands,
	promptShown:    agyprogram.PromptShown,
	interruptIdles: true,
}

type antigravityWatchCmd struct {
	Host string `required:"" help:"Process id of the Antigravity whose conversations get the notices."`
}

// Run は、Antigravity のプロセス Host の起こす知らせを、その会話に渡す
func (c antigravityWatchCmd) Run() error {
	return (&watchCmd{Host: c.Host, MaxNotice: typedMost(), Deliver: append([]string{selfExecutable()}, agyprogram.DeliverArgs...)}).Run()
}

type antigravitySidecarCmd struct{}

// antigravitySidecarWatches は、親が分かり、CLI でないときだけサイドカーに見張りを任せる
func antigravitySidecarWatches(host, name string) bool {
	return host != "" && !agyprogram.IsCLI(procName(name))
}

// Run は、デスクトップ版の Antigravity のハブのサイドカーとして、ハブの会話の起こす知らせを渡す watch を立て、
// あわせて参加中の会話がツールの許可を待っているかをハブから定期に見張って常駐へ伝える。
// CLI の本体（agy）の下で立ったときと、ハブが分からないときは、親が居なくなるまで何もせず待つ（すぐ終えると、ハブが立て直し続ける）
func (antigravitySidecarCmd) Run() error {
	host, name := hostProgram()
	if !antigravitySidecarWatches(host, name) {
		alive := ancestorsAlive()
		for alive() {
			time.Sleep(watchRetry)
		}
		return nil
	}
	wd, _ := os.Getwd()
	if root := agyDevRoot(wd, selfExecutable()); root != "" {
		useDev(root)
	}
	w := &watchCmd{
		Host:      host,
		MaxNotice: agyprogram.MaxNotice,
		Deliver:   append([]string{selfExecutable()}, agyprogram.DeliverArgs...),
	}
	if hubEnv, ok := agyprogram.ReadHubEnv(os.Getenv); ok {
		homeDir := ""
		if h, err := openHome(); err == nil {
			homeDir = h.Dir
		}
		var srvMu sync.RWMutex
		var activeSrv *home.Server
		getSrv := func() *home.Server {
			srvMu.RLock()
			defer srvMu.RUnlock()
			return activeSrv
		}
		watcher := agyhub.New(agyhub.Config{
			Address:    hubEnv.Address,
			Token:      hubEnv.Token,
			HubVersion: hubEnv.Version,
			OnAsked: func(session, tool string) {
				postAgyPermission(getSrv(), host, session, aiwire.EventPermissionAsked, tool)
			},
			OnAnswered: func(session, tool string) {
				postAgyPermission(getSrv(), host, session, aiwire.EventPermissionAnswered, tool)
			},
			OnHubError: func(err agyhub.HubError) {
				logAgyPerm(homeDir, "broken: "+err.String())
				noteAgyPermBroken(homeDir, err)
			},
			OnHubRecovered: func() {
				logAgyPerm(homeDir, "recovered")
				clearAgyPermBroken(homeDir)
			},
		})
		w.OnSessions = watcher.SetSessions
		if agyhub.IsLoopbackAddress(hubEnv.Address) {
			userHome, _ := os.UserHomeDir()
			refresher := newAgyRefreshRunner(
				agyhub.Client{Address: hubEnv.Address, Token: hubEnv.Token, HubVersion: hubEnv.Version},
				func(session string) string { return agyprogram.ReadDesktopModel(os.Getenv, userHome, session) },
				homeDir,
			)
			w.Refresh = []string{aiwire.RefreshClear}
			if agyhub.CanCompact(hubEnv.Version) {
				w.Refresh = append(w.Refresh, aiwire.RefreshCompact)
			}
			w.OnRefresh = refresher.handle
		}
		w.OnConnected = func(ctx context.Context, s *home.Server) {
			srvMu.Lock()
			activeSrv = s
			srvMu.Unlock()
			watcher.ResetReported()
			watcher.Run(ctx)
		}
	}
	return w.Run()
}

// agyRefreshRunner は、デスクトップ版のサイドカーが受けた会話のクリアとコンパクトを、同一セッションの重複を防ぎつつ非同期で実行する
type agyRefreshRunner struct {
	client    agyhub.Client
	readModel func(session string) string
	homeDir   string
	ack       func(s *home.Server, session, mode, result string)
	compacted func(s *home.Server, session string) // 会話のコンパクトが済んだと常駐に知らせる
	waits     agyhub.CompactWaits
	mu        sync.Mutex
	inFlight  map[string]bool
}

func newAgyRefreshRunner(client agyhub.Client, readModel func(string) string, homeDir string) *agyRefreshRunner {
	return &agyRefreshRunner{
		client:    client,
		readModel: readModel,
		homeDir:   homeDir,
		ack:       postRefreshAck,
		compacted: postCompacted,
		waits:     agyhub.DefaultCompactWaits,
		inFlight:  map[string]bool{},
	}
}

// handle は、頼み req を裏で始める。同じ会話の頼みをまだしていれば、始めずに失敗と知らせる（黙って捨てると、常駐が済むのを待ち続ける）
func (r *agyRefreshRunner) handle(ctx context.Context, s *home.Server, req aiwire.WatchRefresh) {
	known := req.Mode == aiwire.RefreshClear && req.Text != "" || req.Mode == aiwire.RefreshCompact
	if !known || req.Session == "" {
		return
	}
	r.mu.Lock()
	if r.inFlight[req.Session] {
		r.mu.Unlock()
		logAgyRefresh(r.homeDir, req.Mode+" failed: another refresh of the conversation is in flight")
		r.ack(s, req.Session, req.Mode, aiwire.WakeFailed)
		return
	}
	r.inFlight[req.Session] = true
	r.mu.Unlock()
	go func() {
		defer func() {
			r.mu.Lock()
			delete(r.inFlight, req.Session)
			r.mu.Unlock()
		}()
		r.runOne(ctx, s, req)
	}()
}

// runOne は、頼み req をハブに頼み、失敗をログと常駐に知らせる。会話のコンパクトは済んだ事も知らせる
// （Stop のフックが知らせていても害は無い。会話に渡し直す文は、次の PreInvocation が渡す）。
// 会話のコンパクトを待つ間に ctx（常駐とのつなぎ）が切れたら、済んだかは分からないので、失敗とは知らせない
func (r *agyRefreshRunner) runOne(ctx context.Context, s *home.Server, req aiwire.WatchRefresh) {
	var hubErr *agyhub.HubError
	if req.Mode == aiwire.RefreshCompact {
		hubErr = r.client.Compact(ctx, req.Session, r.waits)
	} else {
		hubErr = r.clear(ctx, req)
	}
	if hubErr == nil {
		if req.Mode == aiwire.RefreshCompact {
			r.compacted(s, req.Session)
		}
		return
	}
	logAgyRefresh(r.homeDir, req.Mode+" failed: "+hubErr.String())
	if hubErr.Kind != agyhub.KindCanceled {
		r.ack(s, req.Session, req.Mode, aiwire.WakeFailed)
	}
}

// clear は、会話のクリアの頼み req を、新しい会話を作ってする
func (r *agyRefreshRunner) clear(ctx context.Context, req aiwire.WatchRefresh) *agyhub.HubError {
	callCtx, cancel := context.WithTimeout(ctx, agyhub.DefaultClearTimeout)
	defer cancel()
	model := ""
	if r.readModel != nil {
		model = r.readModel(req.Session)
	}
	_, hubErr := r.client.Clear(callCtx, agyhub.ClearRequest{
		OldConversationID: req.Session,
		Prompt:            req.Text,
		Model:             model,
		Title:             req.Title,
	})
	return hubErr
}

// postCompacted は、会話のセッション session のコンパクトが済んだと常駐 s に知らせる
func postCompacted(s *home.Server, session string) {
	if s == nil || session == "" {
		return
	}
	b, err := json.Marshal(map[string]string{"sessionId": session})
	if err != nil {
		return
	}
	_, _, _, _ = send(s, http.MethodPost, "api/ai/compacted", b, nil)
}

const agyRefreshLogFile = "antigravity-refresh.log"

func logAgyRefresh(homeDir, line string) {
	ts := time.Now().UTC().Format(time.RFC3339)
	fmt.Fprintf(os.Stderr, "%s antigravity-refresh: %s\n", ts, line)
	if homeDir == "" {
		return
	}
	f, err := os.OpenFile(filepath.Join(homeDir, agyRefreshLogFile), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	_, _ = fmt.Fprintf(f, "%s %s\n", ts, line)
	_ = f.Close()
}

// postAgyPermission は、サイドカーが検出した許可待ちの始まり・終わりを常駐の POST /api/ai/context-use に伝える
func postAgyPermission(s *home.Server, host, session, event, tool string) {
	if s == nil || session == "" || event == "" {
		return
	}
	body := map[string]any{
		"sessionId": session,
		"host":      host,
		"hostSpace": hostSpace(host),
		"event":     event,
	}
	if tool != "" {
		body["tool"] = tool
	}
	b, err := json.Marshal(body)
	if err != nil {
		return
	}
	_, _, _, _ = send(s, http.MethodPost, "api/ai/context-use", b, nil)
}

const agyPermLogFile = "antigravity-permission.log"

// logAgyPerm は、Antigravity デスクトップ版の許可待ち監視の状態変化（鍵を含まない 1 行）を stderr と保管庫フォルダのログに残す
func logAgyPerm(homeDir, line string) {
	ts := time.Now().UTC().Format(time.RFC3339)
	fmt.Fprintf(os.Stderr, "%s antigravity-permission: %s\n", ts, line)
	if homeDir == "" {
		return
	}
	f, err := os.OpenFile(filepath.Join(homeDir, agyPermLogFile), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	_, _ = fmt.Fprintf(f, "%s %s\n", ts, line)
	_ = f.Close()
}

type antigravityDeliverCmd struct{}

// Run は、標準入力の本文を、MATOMEZU_SESSION の Antigravity の会話に渡す。matomezu run の疑似端末の中なら、matomezu run に CLIプロンプトへ打たせる
// （打てないあいだと、打ってもターンが始まらなかったときは失敗と答え、常駐が間を置いて渡し直す）。
// デスクトップ版のハブのサイドカーの中なら、ハブの agentapi でシステムメッセージとして送る
func (antigravityDeliverCmd) Run() error {
	return deliverWith("antigravity deliver", func(ctx context.Context, session, text string) (agentio.Result, error) {
		if socket := runSocket(); socket != "" {
			got, err := ptyrun.Type(ctx, socket, session, text)
			return agentio.Result(got), err
		}
		if exe := agyprogram.AgentAPIExe(os.Getenv); exe != "" {
			return agydeliver.Deliver(ctx, exe, session, text)
		}
		return agentio.Failed, errors.New("Antigravity does not run in matomezu run, nor in the desktop app's sidecar")
	})
}

type antigravityMCPCmd struct{}

// Run は、Antigravity の MCP を出す。CLI の本体（agy）は会話を 1 つずつ持つので、本体をセッションと同じだけ生きるプロセスとして名乗る
// （/clear のあとの会話のフックで参加が移る）。デスクトップ版はハブがいくつもの会話を持つので名乗らない（agyprogram.SessionEndsWith）。
// CLI は MCP を、起動したフォルダ（開いているプロジェクト）で、デスクトップ版はプラグインのフォルダで立てるので、開発の常駐を使うかは、そこと実行ファイルで見分ける（agyDevRoot）
func (antigravityMCPCmd) Run() error {
	wd, _ := os.Getwd()
	c := antigravityMCP(sessionEndsWith(agyprogram.SessionEndsWith), wd)
	if root := agyDevRoot(wd, selfExecutable()); root != "" {
		useDev(root)
		c.DevDir = root
		c.serverFlags = devServerFlags(root)
	}
	if _, name := hostProgram(); agyprogram.IsCLI(procName(name)) && outsideRun() {
		c.RefuseJoin = func(session string) *mcp.JoinRefusal { return mcp.NotInRun(agyprogram.ReopenInRun(session)) }
	}
	return c.Run()
}

// antigravityMCP は、Antigravity の MCP のコマンド: セッションと同じだけ生きるプロセス endsWith（mcp --session-ends-with の値）、起動したフォルダ wd。
// 呼び出しは _meta で会話を運ぶ（sessions）
func antigravityMCP(endsWith, wd string) mcpCmd {
	return mcpCmd{SessionEndsWith: endsWith, MetaSession: agyprogram.MetaSession, metaOwn: agyprogram.MetaOwnSession, DevDir: wd, AdeWorkspace: adeWorkspaceName, sessions: true}
}

type antigravityHookCmd struct {
	Prompt     antigravityPromptCmd     `cmd:"" help:"PreInvocation: at the first model call of a turn, tell matomezu the user talked, and add the notes that wait for AI; at every call, tell matomezu when the conversation's model changed."`
	Model      antigravityModelCmd      `cmd:"" help:"SessionStart: tell matomezu the conversation's model and how much context it uses."`
	ContextUse antigravityContextUseCmd `cmd:"" name:"context-use" help:"PostToolUse: tell matomezu that a tool was used, and after a file edit the Git worktree it edited, holding matomezu's answer for the next model call (prints {})."`
	Stop       antigravityStopCmd       `cmd:"" help:"Stop: write the work title to the display name of the ADE workspace this conversation runs in, if any, tell matomezu the turn ended, and keep the turn going once when the conversation's AI must be told to go on with the work it holds."`
}

// agyHooks は、Antigravity のフックが使う常駐への口（テストで差し替える）
type agyHooks struct {
	api        func(path string) hookAPI   // 常駐の POST path を呼ぶ口（立っていなければ nil を返す）
	notes      func(session string) string // 待つアノテーションの文
	ren        func(dir, name string)      // 作業名を ADE のワークスペースの表示名に書く（nil なら書かない）
	part       *aiwire.PartMismatch        // 部品が、それを動かすこの matomezu より新しい事（新しくない・分からないなら nil）
	host       string                      // 常駐に添える Antigravity のプロセス id（分からなければ空）
	run        func(event, session string) // matomezu run にフックの出来事を知らせる（中でなければ何もしない。nil なら知らせない）
	runPending bool                        // matomezu run が会話のクリアかコンパクトの頼みを待っているか
	refresh    []string                    // matomezu run ができるリフレッシュリクエストのやり方（CLI 用）
	clearThen  func(session, text string)  // matomezu run に会話のクリアをしてから text を打つよう頼む（nil なら CLI 実行なし）
	compact    func(session string)        // matomezu run に会話のコンパクトを頼む（nil なら CLI 実行なし）
	permNotice func() string               // 開発用: 許可待ち監視の壊れを 1 度だけ返す（nil なら何も返さない）
}

// input は、フックの入力 in を、常駐に添える Antigravity のプロセス id を付けて読み替え、matomezu run にフックの出来事を知らせる（ターンの終わりは stop が知らせる）
func (h agyHooks) input(in agyprogram.Input) hookInput {
	hook := antigravityHookInput(in)
	hook.Host = h.host
	if event := agyprogram.RunEvent(in); h.run != nil && event != agyprogram.RunEventIdle {
		h.run(event, hook.SessionID)
	}
	return hook
}

// liveAgyHooks は、立っている常駐を使う口（askRun が真なら matomezu run の機能と待ち状態も訊く）
func liveAgyHooks(part *aiwire.PartMismatch, askRun bool) agyHooks {
	run := findRun()
	if askRun {
		run = run.asked()
	}
	host := run.host
	if host == "" {
		host = hostProcess()
	}
	h := agyHooks{
		host:       host,
		run:        func(event, session string) { run.notify(event, session, "") },
		runPending: run.pending,
		refresh:    run.refreshModes(),
		api:        runningAPI,
		notes: func(session string) string {
			var b bytes.Buffer
			writeAnnotations(&b, session)
			return b.String()
		},
		ren:  renameAdeWorkspace,
		part: part,
		permNotice: func() string {
			h, err := openHome()
			if err != nil {
				return ""
			}
			return takeAgyPermBrokenNotice(h.Dir)
		},
	}
	if run.clears() {
		h.clearThen = func(session, text string) {
			run.typeAfterClear(session, ptyrun.Clear{Command: ptyrun.Command{Line: agyprogram.ClearCommand, Wait: agyprogram.ClearWait}}, text)
		}
	}
	if run.compacts() {
		h.compact = func(session string) {
			run.typeCompact(session, ptyrun.Compact{Command: ptyrun.Command{Line: agyprogram.CompactCommand, Wait: agyprogram.ClearWait}, Most: agyprogram.CompactMost})
		}
	}
	return h
}

// agyHookInputEnv は、開発の実行ファイルへ起動し直すフックが、読み終えた入力を子に渡す環境変数
const agyHookInputEnv = "MATOMEZU_AGY_HOOK_INPUT"

// agyHookInputEnvMax は、agyHookInputEnv に入れる入力のバイト数の上限（Windows の環境変数の 1 つの値の上限 32,767 字より小さく。超えたら利用者の最後の発言を外す）
const agyHookInputEnvMax = 16 << 10

// stdinAgyInput は、Antigravity のフックの入力: 起動し直した子なら親が読んだ物、そうでなければ標準入力に来た JSON（端末なら読まない）。
// フックは Antigravity のプラグインのフォルダで立つので、開発の常駐を使うかは、入力の cwd（開いているプロジェクト）と実行ファイルで見分ける（agyDevRoot。起動し直すことがある）
func stdinAgyInput() agyprogram.Input {
	if s := os.Getenv(agyHookInputEnv); s != "" {
		return agyprogram.ReadInput([]byte(s))
	}
	var in agyprogram.Input
	if st, err := os.Stdin.Stat(); err == nil && st.Mode()&os.ModeCharDevice == 0 {
		b, _ := io.ReadAll(io.LimitReader(os.Stdin, 1<<20))
		in = agyprogram.ReadInput(b)
	}
	if root := agyDevRoot(in.Cwd, selfExecutable()); root != "" {
		b, err := json.Marshal(in)
		if err == nil && len(b) > agyHookInputEnvMax {
			short := in
			short.LastUserInput = ""
			b, err = json.Marshal(short)
		}
		if err == nil {
			_ = os.Setenv(agyHookInputEnv, string(b))
		}
		useDev(root)
	}
	return in
}

// antigravityHookInput は、Antigravity のフックの入力 in を、AI を問わないフックの入力に読み替える。
// 会話は一番上の会話の id で名乗り、サブエージェントの会話なら、その会話の id をサブエージェントの id にする
func antigravityHookInput(in agyprogram.Input) hookInput {
	hook := hookInput{
		SessionID:      in.Session(),
		TranscriptPath: in.TranscriptPath,
		HookEventName:  in.HookEventName,
		Model:          in.ModelName,
		Prompt:         in.LastUserInput,
		ToolName:       in.ToolCall.Name,
		ToolInput:      in.ToolCall.Args,
		ToolCallID:     in.ToolCall.ID,
		Cwd:            in.Cwd,
		StopHookActive: in.ContinuationActive,
	}
	if in.Subagent() {
		hook.AgentID = in.ConversationID
	}
	return hook
}

// prompt は、モデルの呼び出しの前のフック: ターンの頭の呼び出しか、会話のモデルが変わっていれば、モデルを知らせる（常駐は、参加していない会話のモデルを
// メモリにだけ持ち、起動し直すと忘れるので、ターンの頭では変わっていなくても知らせる）。ターンの頭の呼び出しなら、待つアノテーションの文を添えてターンの始まりを知らせ、
// 常駐が AI に渡す文を会話に足す答えを返す（サブエージェントの会話のターンは、利用者が話しかけたのでないので知らせない）。
// 自動・手動のコンパクト（transcript の新規 CHECKPOINT）を検知したら、参加を伝える文を渡し直す（ターンの途中の自動コンパクトも次のモデル呼び出しで拾う）。
// 編集の直後に書き留めた worktree 重複通知があれば、どの呼び出しでも（サブエージェントの会話でも）会話に足す。
// 会話のコンパクトのコマンドのターンは、利用者が話しかけたのでないので知らせず、文も足さない（足しても要約に紛れる。待つ文は次のターンで渡す）
func (h agyHooks) prompt(in agyprogram.Input) []byte {
	if !in.Subagent() && in.CompactTurnStart() {
		h.input(in)
		return agyprogram.Empty
	}
	held := agyprogram.TakeWorktreeNotice(in.ArtifactDirectoryPath)
	if in.Subagent() {
		return agyprogram.Inject(held)
	}
	hook := h.input(in)
	if in.TurnStart() || agyprogram.ModelChanged(in.ArtifactDirectoryPath, in.ModelName) {
		h.sendModel(hook, in)
	}
	extra := held
	if stepIdx, ok := agyprogram.NewCheckpoint(in.ArtifactDirectoryPath, in.TranscriptPath); ok {
		if api := h.api("api/ai/compacted"); api != nil {
			if note := compacted(hook.SessionID, 0, api); note != "" {
				extra = strings.TrimSpace(note + "\n" + extra)
			}
			agyprogram.RememberCheckpoint(in.ArtifactDirectoryPath, stepIdx)
		}
	}
	if !in.TurnStart() {
		return agyprogram.Inject(extra)
	}
	hook.Rename = h.ren
	hook.PartMismatch = h.part
	hook.RefreshModes = h.refresh
	if h.permNotice != nil {
		if note := h.permNotice(); note != "" {
			extra = strings.TrimSpace(extra + "\n" + note)
		}
	}
	var out bytes.Buffer
	talked(&out, hook, h.notes(hook.SessionID), formatSplit, h.api("api/ai/talked"))
	var split talkedSplit
	if json.Unmarshal(out.Bytes(), &split) != nil {
		return agyprogram.Inject(extra)
	}
	return agyprogram.Inject(strings.TrimSpace(split.ForAI + "\n" + extra))
}

// model は、会話の始まりのフック: 会話のモデルとコンテキストの量を知らせる（サブエージェントの会話のモデルは知らせない）
func (h agyHooks) model(in agyprogram.Input) []byte {
	if in.Subagent() {
		return agyprogram.Empty
	}
	hook := h.input(in)
	h.sendModel(hook, in)
	sendContextUse(hook, agyContextUse, h.api("api/ai/context-use"))
	return agyprogram.Empty
}

// sendModel は、会話のモデルと effort を常駐に知らせ、知らせたモデルを会話の成果物のフォルダに書き留める（常駐が立っていなければ書き留めない。立ったあとの呼び出しで知らせる）
func (h agyHooks) sendModel(hook hookInput, in agyprogram.Input) {
	api := h.api("api/ai/model")
	if api == nil || hook.SessionID == "" || in.ModelName == "" {
		return
	}
	model, effort := agyprogram.SplitModel(in.ModelName)
	hook.Model, hook.Effort = model, &effort
	sendModel(hook, api)
	agyprogram.RememberModel(in.ArtifactDirectoryPath, in.ModelName)
}

// contextUse は、ツールを使い終えたフック: ツールを使い終えた事を知らせる。ファイルを編集したツールなら、編集先の worktree を知らせ、
// 常駐が答えた文を次のモデルの呼び出しで会話に足すよう書き留める（PostToolUse の答えは会話に文を足せない）
func (h agyHooks) contextUse(in agyprogram.Input) []byte {
	hook := h.input(in)
	sendContextUse(hook, agyContextUse, h.api("api/ai/context-use"))
	if paths := agyprogram.EditPaths(in.ToolCall.Name, in.ToolCall.Args); len(paths) > 0 {
		agyprogram.HoldWorktreeNotice(in.ArtifactDirectoryPath, worktreeEditNotice(hook, paths, h.api("api/ai/worktree-edit")))
	}
	return agyprogram.Empty
}

// stop は、ターンの終わりのフック: 作業名を ADE のワークスペースの表示名に書き、ターンの終わりを知らせる。
// /compact 完了の Stop なら常駐と matomezu run にコンパクト完了を知らせる（参加文の渡し直しは次の PreInvocation で行う）。
// 利用者が中断したのでないターンの終わりに、AI がする事が残っていれば、1 度だけ続けさせ、続けさせないときにリフレッシュリクエストを実行（または watch へ合図）する
func (h agyHooks) stop(in agyprogram.Input) []byte {
	hook := h.input(in)
	if !in.Subagent() && agyprogram.CompactedTurnEnd(in) {
		if _, ok := agyprogram.NewCheckpoint(in.ArtifactDirectoryPath, in.TranscriptPath); ok {
			sendContextUse(hook, agyContextUse, h.api("api/ai/context-use"))
			compacted(hook.SessionID, 0, h.api("api/ai/compacted"))
			if h.run != nil {
				h.run(agyprogram.RunEventCompacted, hook.SessionID)
			}
			return agyprogram.Empty
		}
	}
	if !in.Subagent() {
		hook.Rename = h.ren
		workTitle(hook, h.api("api/ai/work-title"))
	}
	sendContextUse(hook, agyContextUse, h.api("api/ai/context-use"))
	keepable := !in.Subagent() && !h.runPending && in.KeepableTurnEnd()
	var keep []byte
	if keepable {
		blockForHandoff(io.Discard, hook, h.api("api/ai/handoff-due"), func(_ io.Writer, reason string) {
			keep = agyprogram.KeepTurnGoing(reason)
		})
	}
	if keep != nil {
		return keep
	}
	if h.run != nil && agyprogram.RunEvent(in) == agyprogram.RunEventIdle {
		h.run(agyprogram.RunEventIdle, hook.SessionID)
	}
	if keepable {
		if h.clearThen != nil || h.compact != nil {
			switch due := refreshDue(hook.SessionID, h.api("api/ai/refresh-due")); due.Mode {
			case aiwire.RefreshClear:
				if h.clearThen != nil {
					h.clearThen(hook.SessionID, due.Text)
				}
			case aiwire.RefreshCompact:
				if h.compact != nil {
					h.compact(hook.SessionID)
				}
			}
		} else {
			refreshReady(hook.SessionID, h.api(aiwire.RefreshReadyPath))
		}
	}
	return agyprogram.Empty
}

// agyContextUse は、Antigravity の会話のコンテキストの量と棒の上限を読む
func agyContextUse(hook hookInput) (aiwire.ContextUse, bool) {
	u := agyprogram.ReadContextUse(hook.TranscriptPath, os.Getenv)
	return aiwire.ContextUse(u), u != agentio.NoContextUse
}

type antigravityPromptCmd struct{}

// Run は、モデルの呼び出しの前のフックの答えを出す（フックは何があっても 0 で終える）
func (antigravityPromptCmd) Run(call partCall) error {
	_, _ = os.Stdout.Write(liveAgyHooks(call.newerPart(), true).prompt(stdinAgyInput()))
	return nil
}

type antigravityModelCmd struct{}

// Run は、会話の始まりのフックの答えを出す
func (antigravityModelCmd) Run() error {
	_, _ = os.Stdout.Write(liveAgyHooks(nil, false).model(stdinAgyInput()))
	return nil
}

type antigravityContextUseCmd struct{}

// Run は、ツールを使い終えたフックの答えを出す
func (antigravityContextUseCmd) Run() error {
	_, _ = os.Stdout.Write(liveAgyHooks(nil, false).contextUse(stdinAgyInput()))
	return nil
}

type antigravityStopCmd struct{}

// Run は、ターンの終わりのフックの答えを出す
func (antigravityStopCmd) Run() error {
	_, _ = os.Stdout.Write(liveAgyHooks(nil, true).stop(stdinAgyInput()))
	return nil
}

// antigravityPartFailed は、部品の行を読めなかったフックの答えを out に書く: 原因の部品と直し方 text を、文を足せるフック（会話の始まりとターンの頭の呼び出し）でだけ会話に足す
func antigravityPartFailed(out io.Writer, text string) {
	writeAgyPartFailed(out, stdinAgyInput(), text)
}

// writeAgyPartFailed は、フックの入力 in に、部品の行を読めなかった答え（原因の部品と直し方 text）を out に書く
func writeAgyPartFailed(out io.Writer, in agyprogram.Input, text string) {
	if in.HookEventName == agyprogram.SessionStartName || in.TurnStart() {
		_, _ = out.Write(agyprogram.Inject(text))
		return
	}
	_, _ = out.Write(agyprogram.Empty)
}

// antigravityAfterInstall は、プラグインを入れたあと: matomezu の MCP 公開ツールを呼ぶ許可が足りなければ、端末の利用者に訊いてから Antigravity の設定に書き、
// 手書きの matomezu の MCP があれば消すよう伝える。利用者に伝える文を返す
func antigravityAfterInstall() string {
	allowed := agyprogram.AllowFixText
	if dir, err := os.UserHomeDir(); err == nil {
		allowed = agyAllowTools(agyprogram.SharedAllows(dir), askYes)
	}
	return strings.TrimSpace(allowed + " " + agyprogram.HandWrittenNote())
}

// agyAllowTools は、Antigravity の設定 f に matomezu の MCP 公開ツールを呼ぶ許可が足りなければ、ask で訊いてから足し、利用者に伝える文を返す（足りていれば空）。
// 訊いている間にアプリが設定を書くことがあるので、足すときに読み直す
func agyAllowTools(f agyprogram.AllowFile, ask func(question string) bool) string {
	allows := agyprogram.Allows(mcp.ToolNames())
	missing, err := f.Missing(allows)
	if err != nil {
		fmt.Fprintln(os.Stderr, "matomezu could not read the Antigravity settings:", err)
		return agyprogram.AllowFixText
	}
	if len(missing) == 0 {
		return ""
	}
	if !ask(fmt.Sprintf(agyprogram.AllowAsk, f.Path)) {
		return agyprogram.AllowFixText
	}
	if err := f.Add(allows); err != nil {
		fmt.Fprintln(os.Stderr, "matomezu could not write the Antigravity settings:", err)
		return agyprogram.AllowFixText
	}
	return agyprogram.AllowedText
}

// antigravityAfterRemove は、プラグインを外したあと: matomezu が Antigravity の設定に書いた許可を消し、利用者に伝える文を返す（無ければ空）
func antigravityAfterRemove() []string {
	dir, err := os.UserHomeDir()
	if err != nil {
		return nil
	}
	return agyForgetTools(agyprogram.SharedAllows(dir), agyprogram.CLIAllows(dir))
}

// agyForgetTools は、Antigravity の設定 files から matomezu の MCP 公開ツールを呼ぶ許可を消し、利用者に伝える文を返す（消す物が無ければ空）
func agyForgetTools(files ...agyprogram.AllowFile) []string {
	var told []string
	for _, f := range files {
		removed, err := f.Remove()
		if err != nil {
			told = append(told, fmt.Sprintf(agyprogram.AllowsStayText, f.Path, err))
		} else if removed {
			told = append(told, fmt.Sprintf(agyprogram.AllowsRemovedText, f.Path))
		}
	}
	return told
}
