package main

import (
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"runtime"
	"slices"
	"strconv"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/browser"
	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/mcp"
	"github.com/umaxyon/matomezu/internal/process"
)

type mcpCmd struct {
	panel *mcp.PanelOptions `kong:"-"`
	serverFlags
	Resident bool `help:"With a deliver command: start it once and keep it running (as watch --resident)."`
	// sessions は、呼び出しが会話の id を運ぶ（AI のプログラムのプロセスがいくつもの会話を持つことがある。AI ごとの MCP のコマンドが決める。mcp.Options.Sessions）
	sessions bool `kong:"-"`
	// metaOwn は、呼び出した会話自身のセッション id の、_meta の中の置き場所（AI ごとの MCP のコマンドが決める。mcp.Meta.Own）
	metaOwn         string      `kong:"-"`
	callArg         mcp.CallArg `kong:"-"` // _meta の代わりに、AI の側のフックが会話を書き足す引数（mcp.Options.CallArg）
	metaToolUse     string      `kong:"-"` // ツールの呼び出しの id の、_meta の中の置き場所（mcp.Meta.ToolUse）
	CallSession     bool        `name:"call-session" help:"When there is no session id from the AI program, send the session id of each tool call instead, so matomezu finds the participant of that conversation (when the AI's program process holds many conversations at once, only with --session-ends-with mcp)."`
	SessionEndsWith string      `enum:"program,mcp," default:"" help:"Say which process lives as long as this session, so that when it is gone the session has ended and matomezu may remove the participant: program is the AI's program (when it runs this one session only), mcp is this MCP's own process (or the entry that started it). Leave it out when neither can be said."`
	MetaSession     []string    `name:"meta-session" help:"Where in a tool call's _meta the AI program puts its session id (a JSON Pointer such as /ai.opencode~1sessionID), looked at after /sessionId and /threadId. Repeat for more."`
	JoinedMax       int         `name:"joined-max" help:"The longest text that tells the AI it joined matomezu, which comes with a call's answer (characters). matomezu leaves out the largest parts of it to fit, naming them so that the AI reads them. 0 for no limit."`
	MetaModel       string      `name:"meta-model" help:"Where in a tool call's _meta the AI program puts its model (a JSON Pointer such as /x-codex-turn-metadata/model)."`
	Deliver         []string    `arg:"" optional:"" passthrough:"" help:"A command (after --) that hands each wake notice to the AI, as watch does with it. The MCP then also watches for the notices of its host program while it runs (for an AI program that has no background monitor)."`
	// WatchArgs は、AI のプログラムの起こす知らせを渡す watch のコマンドの、matomezu の実行ファイルに続く引数（MCP が --host を足して子のプロセスで立てる。
	// AI ごとのコマンドが入れ、あれば Deliver の代わりに使う。渡すコマンドの場所は、その watch が自分の本体から決めるので、本体が別の版のフォルダに入れ替わっても古い場所を呼ばない）
	WatchArgs []string `kong:"-"`
	// PartWatchesExe は、AI ごとの部品が、MCP の本体の入れ替わりを自分で見る（読み直して MCP を新しい本体で立て直すか、起動し直しが要ると常駐に知らせる）。
	// AI ごとのコマンドが入れ、真なら MCP は入れ替わりを常駐に添えない（添えると、部品が読み直すまでと、読み直した MCP が呼ぶまで、起動し直しが要ると誤って出る）
	PartWatchesExe bool `kong:"-"`
	// Session は、AI のプログラムが立てたときのセッション id（常駐への呼び出しに添える）。AI ごとのコマンドがその AI の環境変数から入れる
	// （Claude Code の Bash から起こされたほかの AI もその環境変数を受け継ぐので、ほかの MCP が読むと、常駐がその Claude Code の参加者と取り違える）
	Session string `kong:"-"`
	// DevDir は、配る版が開発のリポジトリの中で呼ばれたかを見るフォルダ（AI が開いているプロジェクト）。空なら今いるフォルダ
	DevDir string `kong:"-"`
	// rootSession は、呼び出しの会話の id を一番上の会話の id に替える（mcp.Options.RootSession。AI のプログラムごとのコマンドが入れる）
	rootSession func(session string) string
	// AdeWorkspace は、join のときに、AI が動いている ADE のワークスペースの名前を読む（clients/ade の部品を、AI のプログラムごとのコマンドが入れる。nil なら読まない）
	AdeWorkspace func() string `kong:"-"`
	// AiUi は、join のときに添える AI の UI（端末・Desktop など。clients の部品で決めた値を、AI のプログラムごとのコマンドが入れる。空なら添えない）。
	// Session と同じく、その AI のプログラムのコマンドだけが入れる（ほかの AI の MCP が環境変数を読むと、受け継いだ値を取り違える）
	AiUi string `kong:"-"`
	// WorkDir は、join のときに、セッション session の会話の作業フォルダを読む（分からなければ空）。AI のプログラムが作業フォルダを確かに教えるときだけ、
	// その AI のプログラムのコマンドが入れる（MCP をプラグインのフォルダなどで立てる物もあり、今いるフォルダで代えると、リポジトリが無いと取り違える）
	WorkDir func(session string) string `kong:"-"`
	// StoppedFix は、join のときに、AI のプログラムがその会話の matomezu の部品を止めているかを見る（clients の部品の事情を、AI のプログラムごとのコマンドが入れる。nil なら見ない）
	StoppedFix func(session string) string `kong:"-"`
	// StoppedInTurn は、呼び出しのたびに、AI のプログラムがそのターンで matomezu の部品を止めているかを見る（mcp.Options.StoppedInTurn。nil なら見ない）
	StoppedInTurn func(session string, meta json.RawMessage) string `kong:"-"`
	// RefuseJoin は、join のときに、AI のプログラムの開き方のために断るかを見る（mcp.Joining.Refuse。AI のプログラムごとのコマンドが入れる。nil なら見ない）
	RefuseJoin func(session string) *mcp.JoinRefusal `kong:"-"`
	// ai は、参加者の表に載せる AI の名前（mcp.Options.AI。AI のプログラムごとのコマンドが入れる）
	ai string `kong:"-"`
	// readOnly は、読むだけでない MCP 公開ツールを断る文（mcp.Options.ReadOnly。AI のプログラムごとのコマンドが入れる）
	readOnly string `kong:"-"`
	// readOnlyFor は、MCP で名乗った名前から readOnly を決める（mcp.Options.ReadOnlyFor）
	readOnlyFor func(client string) string `kong:"-"`
	// Experimental は、AI のプログラムごとの口の名乗り（mcp.Options.Experimental。AI のプログラムごとのコマンドが入れる）
	Experimental map[string]any `kong:"-"`
}

func (c *mcpCmd) Run() error {
	h, err := openHome()
	if err != nil {
		return err
	}
	api := &httpAPI{
		reconnect: func() (*home.Server, error) { return ensure(h, c.serverFlags) },
		titled:    newTitleWriter(renameAdeHere),
		notes: func(s *home.Server) []string {
			return []string{devStaleNote(devRoot(c.devDir()), s)}
		},
		counterpartNote: func(s *home.Server) string { return usedNote(h, s) },
	}
	api.begin()
	defer api.settle()
	// 起こす知らせの watch のコマンドか渡すコマンドがあれば、watch も子のプロセスで並べて動かす（標準出力は MCP が使うので、渡すコマンドが無いときは動かさない。
	// watch は本体が入れ替わると自分で起動し直すので、MCP のプロセスと分ける）
	host := hostProcess()
	session := c.Session
	if len(c.WatchArgs) > 0 && host == "" {
		fmt.Fprintln(os.Stderr, "matomezu mcp: wake notices are not handed to the AI: the AI program's process is not known")
	}
	if args := c.watchArgs(host, session); args != nil {
		w := exec.Command(selfExecutable(), args...)
		w.Stderr = os.Stderr
		if err := w.Start(); err != nil {
			fmt.Fprintln(os.Stderr, "matomezu mcp: wake notices are not handed to the AI:", err)
		} else {
			go func() { _ = w.Wait() }()
			defer func() { _ = w.Process.Kill() }()
		}
	}
	return mcp.Serve(os.Stdin, os.Stdout, api, mcp.Options{
		Panel:         c.panel,
		Version:       version,
		Experimental:  c.Experimental,
		Joining:       mcp.Joining{Env: envName(), AdeWorkspace: c.AdeWorkspace, AiUi: c.AiUi, Repository: c.repository(), StoppedFix: c.StoppedFix, Refuse: c.RefuseJoin},
		StoppedInTurn: c.StoppedInTurn,
		Branch:        gitBranch,
		Host:          host,
		HostSpace:     agenthook.HostSpace(host),
		HostSession:   session,
		CallSession:   c.CallSession,
		Sessions:      c.sessions,
		RootSession:   c.rootSession,
		SessionPid:    sessionPid(c.SessionEndsWith, host),
		PidSpace:      sessionPidSpace(c.SessionEndsWith),
		Meta:          mcp.Meta{Session: c.MetaSession, Own: c.metaOwn, Model: c.MetaModel, ToolUse: c.metaToolUse},
		CallArg:       c.callArg,
		AI:            c.ai,
		ReadOnly:      c.readOnly,
		ReadOnlyFor:   c.readOnlyFor,
		JoinedMax:     c.JoinedMax,
		Replaced:      c.replaced(runSocket()),
		Note:          devNotUsedNote(c.devDir()),
	})
}

// replaced は、MCP が呼び出しのたびに見る、本体の入れ替わり（socket は MCP が中で動いている matomezu run のソケット。中でなければ空。AI ごとの部品が見るなら nil）
func (c *mcpCmd) replaced(socket string) func() bool {
	if c.PartWatchesExe {
		return nil
	}
	return mcpExeReplaced(socket)
}

// watchArgs は、MCP が子のプロセスで立てる起こす知らせの watch の引数（AI のプログラムのプロセス id host・セッション id session。
// AI ごとの watch のコマンドがあればそれに host を足し（host が分からなければ立てない）、無ければ渡すコマンドで立てる。どちらも無ければ nil）
func (c *mcpCmd) watchArgs(host, session string) []string {
	if len(c.WatchArgs) > 0 {
		if host == "" {
			return nil
		}
		return append(slices.Clone(c.WatchArgs), "--host", host)
	}
	deliver := deliverCommand(c.Deliver)
	if len(deliver) == 0 {
		return nil
	}
	args := []string{"watch"}
	if host != "" {
		args = append(args, "--host", host)
	}
	if session != "" {
		args = append(args, "--session", session)
	}
	if c.Resident {
		args = append(args, "--resident")
	}
	return append(append(args, "--"), deliver...)
}

// startedIn は、MCP を作業フォルダで立てる AI のプログラムの WorkDir: MCP が起動したフォルダ
func startedIn(string) string {
	dir, _ := os.Getwd()
	return dir
}

// repository は、join のときに、作業フォルダに Git のリポジトリがあるかを見る関数（作業フォルダを教えない AI のプログラムなら nil）
func (c *mcpCmd) repository() func(session string) string {
	if c.WorkDir == nil {
		return nil
	}
	return func(session string) string { return gitRepository(c.WorkDir(session)) }
}

// devDir は、配る版が開発のリポジトリの中で呼ばれたかを見るフォルダ
func (c *mcpCmd) devDir() string {
	if c.DevDir != "" {
		return c.DevDir
	}
	d, _ := os.Getwd()
	return d
}

// sessionPid は、--session-ends-with の値 endsWith が指す、セッションと同じだけ生きるプロセスの id（空なら名乗らない）。
// program は AI のプログラム（親をたどった host）。mcp はこの MCP のプロセスで、npm の node の入口を通ったなら（入口が親なら）その入口のプロセス
func sessionPid(endsWith, host string) string {
	switch endsWith {
	case "program":
		return host
	case "mcp":
		if entry := os.Getenv(entryPIDEnv); entry != "" && entry == strconv.Itoa(os.Getppid()) {
			return entry
		}
		return strconv.Itoa(os.Getpid())
	}
	return ""
}

// sessionPidSpace は、セッションのプロセスを名乗るとき（endsWith が空でないとき）の、プロセス id が通じる範囲の印
func sessionPidSpace(endsWith string) string {
	if endsWith == "" {
		return ""
	}
	return process.Space()
}

// envName は MCP が参加のときに常駐へ渡す環境名（runtime.GOOS。Linux の中で WSL と分かれば wsl- を頭に付ける）
func envName() string {
	if browser.OnWSL() {
		return "wsl-linux"
	}
	return runtime.GOOS
}

// gitBranch は、MCP が呼び出しのたびに常駐へ添える、作業フォルダの git のブランチ（git が無い・リポジトリでない・ブランチに居ない・待ちきれないなら空）
func gitBranch() string {
	dir, err := os.Getwd()
	if err != nil {
		return ""
	}
	branch, _ := gitOut(dir, "branch", "--show-current")
	return branch
}
