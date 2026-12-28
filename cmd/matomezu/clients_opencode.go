package main

// OpenCode のコマンド（matomezu opencode ...）。AI を問わない部分は clients.go

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"strings"
	"sync"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/clients/agentio"
	opencodeprogram "github.com/umaxyon/matomezu/clients/opencode/program"
	opencodeserver "github.com/umaxyon/matomezu/clients/opencode/server"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/home"
)

// opencodeCmd は、opencode のプラグインが呼ぶコマンドの組
type opencodeCmd struct {
	MCP        opencodeMCPCmd        `cmd:"" name:"mcp" help:"Serve the MCP tools for opencode."`
	Hook       opencodeHookCmd       `cmd:"" hook:"" help:"The turn hooks of opencode's plugin (the hook's JSON on stdin)."`
	Watch      opencodeWatchCmd      `cmd:"" help:"Hand each wake notice for the conversations of an opencode server to the conversation (matomezu opencode deliver)."`
	Executable opencodeExecutableCmd `cmd:"" help:"Print the path of this matomezu's own program (the plugin asks it once through matomezu.cmd, which Node cannot start without a shell, and then starts the program directly)."`
	Deliver    deliverOpencodeCmd    `cmd:"" help:"Hand a wake notice to an opencode conversation through the opencode background server (opencode/service.json under XDG_STATE_HOME, ~/.local/state when unset), as an input that is not the user's (synthetic) marked as a wake notice: the text on stdin, the conversation in MATOMEZU_SESSION. Exits 0 when delivered, 3 when the server does not have that conversation, 1 when it failed."`
}

// opencodeExecutableCmd は、opencode のプラグインが、npm の Windows の入口 matomezu.cmd を見つけたときに 1 度だけ聞く、本体の実行ファイルの場所
type opencodeExecutableCmd struct{}

// Run は、この matomezu の実行ファイルの場所を出す（npm の Windows の入口 matomezu.cmd の先にある物）
func (opencodeExecutableCmd) Run() error {
	_, err := fmt.Println(selfExecutable())
	return err
}

// opencodeMCPCmd は、opencode の MCP。常駐の立て方は opencode のプラグインが渡す（開発の常駐かを、プラグインが見分ける）
type opencodeMCPCmd struct {
	serverFlags
}

// Run は、opencode の MCP を出す
func (c opencodeMCPCmd) Run() error {
	m := opencodeMCP(c.serverFlags)
	return m.Run()
}

// opencodeMCP は、opencode の MCP のコマンド: 常駐の立て方 f。呼び出しは _meta で会話を運ぶ（sessions）。
// サブエージェントの会話の呼び出しは自分の会話の id を運ぶので、opencode のサーバーに聞いて、一番上の会話の id に替える
func opencodeMCP(f serverFlags) mcpCmd {
	roots := opencodeserver.NewRoots(opencodeserver.ServicePath(os.Getenv("XDG_STATE_HOME")))
	return mcpCmd{serverFlags: f, MetaSession: opencodeprogram.MetaSession, AdeWorkspace: adeWorkspaceName, sessions: true, rootSession: roots.Root}
}

const opencodeWatchLogFile = "opencode-watch.log"

// logOpencodeWatchEnded は、プラグインが伝えた、前の見張りの終わった訳を、保管庫フォルダのログに残す
// （この見張りから起こす物が継いで 2 度書かないよう、環境変数は消す）
func logOpencodeWatchEnded() {
	why := os.Getenv(opencodeprogram.WatchEndedEnv)
	if why == "" {
		return
	}
	_ = os.Unsetenv(opencodeprogram.WatchEndedEnv)
	if h, err := openHome(); err == nil {
		appendLog(h.Dir, opencodeWatchLogFile, strings.Join(strings.Fields(why), " "))
	}
}

// opencodeWatchCmd は、opencode のサーバーのプロセスに 1 つの watch（そのプロセスの会話への起こす知らせを、会話に渡す）
type opencodeWatchCmd struct {
	Host string `required:"" help:"Process id of the opencode server whose conversations get the notices."`
}

// Run は、起こす知らせを matomezu opencode deliver で opencode の会話に渡し続ける
func (c opencodeWatchCmd) Run() error {
	logOpencodeWatchEnded()
	w := watchCmd{Host: c.Host, Deliver: append([]string{selfExecutable()}, opencodeprogram.DeliverArgs...)}
	// 標準入出力をつないだ新しいプラグインだけが、会話のクリアを受け取れる。
	if os.Getenv(opencodeprogram.ClearEnv) == "1" {
		w.Refresh = []string{aiwire.RefreshClear}
		out := json.NewEncoder(os.Stdout)
		w.OnRefresh = func(_ context.Context, s *home.Server, r aiwire.WatchRefresh) {
			if err := out.Encode(r); err != nil {
				postRefreshAck(s, r.Session, r.Mode, aiwire.WakeFailed)
			}
		}
		list := &opencodeClearable{host: c.Host, api: runningAPI}
		// 印の無い古いプラグインは集まりを送らないので、名乗らない（どの会話もクリアできなくなる）
		if os.Getenv(opencodeprogram.ClearableEnv) == "1" {
			w.ClearListed = true
			w.OnConnected = func(context.Context, *home.Server) { list.tell() }
		}
		go readOpencodeRefresh(os.Stdin, runningAPI, list)
	}
	return w.Run()
}

// opencodeClearable は、プラグインが最後に送った、クリアできる会話の集まり（常駐につなぎ直したら、送り直しを待たずに伝える）
type opencodeClearable struct {
	host string
	api  func(string) agenthook.API

	mu       sync.Mutex
	sessions []string
	told     bool // プラグインが 1 度でも送ったか
}

// set は、集まりを sessions に入れ替えて常駐に伝える
func (l *opencodeClearable) set(sessions []string) {
	l.mu.Lock()
	l.sessions, l.told = sessions, true
	l.mu.Unlock()
	l.tell()
}

// tell は、最後の集まりを常駐に伝える。常駐が立っていない・口を知らない古い常駐なら何もしない（プラグインが送り直す）。
// 伝える順が前後して古い集まりが残らないよう、伝え終えるまで l.mu を持つ
func (l *opencodeClearable) tell() {
	l.mu.Lock()
	defer l.mu.Unlock()
	if !l.told {
		return
	}
	send := l.api(aiwire.ClearablePath)
	if send == nil {
		return
	}
	body, _ := json.Marshal(aiwire.Clearable{Host: l.host, HostSpace: agenthook.HostSpace(l.host), Sessions: append([]string{}, l.sessions...)})
	_, _ = send(body)
}

// readOpencodeRefresh は、プラグインから届くターンの正常終了と、クリアできなかった知らせと、クリアできる会話の集まりを常駐へ渡す。
func readOpencodeRefresh(in io.Reader, api func(string) agenthook.API, list *opencodeClearable) {
	dec := json.NewDecoder(in)
	for {
		var row struct {
			Session string `json:"session"`
			Result  string `json:"result"`
			// Clearable は、クリアできる会話の集まり（この行のときだけある）
			Clearable *[]string `json:"clearable"`
		}
		if dec.Decode(&row) != nil {
			return
		}
		if row.Clearable != nil {
			list.set(*row.Clearable)
			continue
		}
		if row.Session == "" {
			continue
		}
		switch row.Result {
		case "ready":
			agenthook.RefreshReady(row.Session, api(aiwire.RefreshReadyPath))
		case aiwire.WakeFailed:
			if send := api(aiwire.RefreshAckPath); send != nil {
				b, _ := json.Marshal(aiwire.RefreshAck{Session: row.Session, Mode: aiwire.RefreshClear, Result: aiwire.WakeFailed})
				_, _ = send(b)
			}
		}
	}
}

type opencodeHookCmd struct {
	ContextUse opencodeContextUseCmd `cmd:"" name:"context-use" help:"Report the latest model response's context usage ({session_id, used, limit} on stdin)."`
	Prompt     opencodePromptCmd     `cmd:"" help:"The start of a turn ({session_id, prompt} on stdin): tell matomezu the user talked, and print what to show the user, what to add for AI (with the notes that wait for AI) and the conversation's title as one JSON (talked --format split)."`
	Model      opencodeModelCmd      `cmd:"" help:"The conversation's model changed ({session_id, model} on stdin): tell matomezu (prints nothing)."`
	Compacted  opencodeCompactedCmd  `cmd:"" help:"The conversation was compacted ({session_id} on stdin): tell matomezu, and print the text that tells the AI it joined, given again, as one JSON {joined} (the same field as hook prompt --joined=split), or nothing."`
	Edit       opencodeEditCmd       `cmd:"" help:"A tool edited files ({session_id, cwd, paths} on stdin): tell matomezu the Git worktree of the files, and print, as one JSON {notice}, what to add to the tool's result when another AI is in that worktree (or nothing)."`
	Offscreen  opencodeOffscreenCmd  `cmd:"" help:"The conversations of the opencode server that are shown in no TUI and no desktop tab now ({sessions} on stdin, all of them each time): tell matomezu, which wakes none of them until they are shown again (prints nothing)."`
}

// opencodePromptCmd は、ターンの始まりのフック。AI のプログラムのプロセス id は添えない（常駐は同じプロセスの新しいセッション id を同じ会話として結び直すが、opencode は 1 つのプロセスに会話がいくつもある）
type opencodePromptCmd struct {
	Woken    bool   `help:"The turn was started by a wake notice (matomezu opencode deliver), not by the user talking."`
	Replaces string `help:"The session id of the conversation this new conversation replaces (the user left it with /new or /clear in the same TUI): matomezu moves its participant here."`
	Joined   string `help:"With split, answer the text that tells the AI it joined (and that it was carried from the conversation it replaced) apart from the rest, as joined, with joinedState (held or none: whether a participant is in this conversation), for the plugin to keep in the conversation."`

	WatchFailed string `help:"Why the plugin's watch (matomezu opencode watch) keeps stopping although the plugin starts it again: matomezu tells the AI, when a participant is in this conversation."`
}

// opencodeHooks は、OpenCode のフックが使う常駐への口（テストで差し替える。項目は agenthook.Ports と同じ）
type opencodeHooks struct {
	api   func(path string) agenthook.API
	git   agenthook.GitPorts
	notes func(session string) string
}

// liveOpencodeHooks は、立っている常駐を使う口
func liveOpencodeHooks() opencodeHooks {
	live := liveHookPorts(nil)
	return opencodeHooks{api: live.API, git: live.Git, notes: live.Notes}
}

// Run は、待つアノテーションを添えて、ターンの始まりを知らせる
func (c opencodePromptCmd) Run(call partCall) error {
	hook := c.told(stdinHook())
	hook.PartMismatch = call.newerPart()
	liveOpencodeHooks().talk(os.Stdout, hook)
	return nil
}

// told は、フックの入力 hook に、プラグインが引数で渡した事を足した物
func (c opencodePromptCmd) told(hook agenthook.Input) agenthook.Input {
	hook.Woken = c.Woken
	hook.Replaces = c.Replaces
	hook.JoinedApart = c.Joined == joinedSplit
	if c.WatchFailed != "" {
		hook.WakesStopped = wakesStoppedText(c.WatchFailed, opencodeprogram.RestartFix)
	}
	return hook
}

// talk は、ターンの始まりのフック
func (h opencodeHooks) talk(out io.Writer, hook agenthook.Input) {
	agenthook.Talked(out, hook, h.notes(hook.SessionID), agenthook.FormatSplit, h.api(aiwire.TalkedPath))
}

// joinedSplit は、opencode hook prompt --joined の、参加を伝える文を分けて答える値
const joinedSplit = "split"

// opencodeCompactedCmd は、会話のコンパクトのあと（opencode には会話の始まりのフックが無いので、プラグインがコンパクトを見分けて呼ぶ）
type opencodeCompactedCmd struct{}

// Run は、会話がコンパクトされたと常駐に知らせ、渡し直す参加を伝える文を、hook prompt --joined=split の答えの joined に入れて出す（無ければ何も出さない）
func (opencodeCompactedCmd) Run() error {
	liveOpencodeHooks().compacted(os.Stdout, stdinHook())
	return nil
}

func (h opencodeHooks) compacted(out io.Writer, hook agenthook.Input) {
	if text := agenthook.Compacted(hook.SessionID, 0, h.api(aiwire.CompactedPath)); text != "" {
		_ = json.NewEncoder(out).Encode(agenthook.TalkedSplit{Joined: text})
	}
}

type opencodeContextUseCmd struct{}

// Run は、プラグインが応答ごとに渡す量を、会話の id で知らせる。
func (opencodeContextUseCmd) Run() error {
	liveOpencodeHooks().contextUse(os.Stdin)
	return nil
}

func (h opencodeHooks) contextUse(stdin io.Reader) {
	var in struct {
		SessionID string `json:"session_id"`
		Used      int64  `json:"used"`
		Limit     int64  `json:"limit"`
	}
	if json.NewDecoder(io.LimitReader(stdin, 1<<20)).Decode(&in) != nil {
		return
	}
	agenthook.SendContextUse(agenthook.Input{SessionID: in.SessionID}, func(agenthook.Input) (aiwire.ContextUse, bool) {
		u := agenthook.WithScale(in.Used, in.Limit)
		return u, u != agenthook.NoContextUse
	}, h.git, h.api(aiwire.ContextUsePath))
}

type opencodeModelCmd struct{}

// Run は、会話のモデルと effort を知らせる（AI のプログラムのプロセス id は、opencodePromptCmd と同じ理由で添えない）
func (opencodeModelCmd) Run() error {
	liveOpencodeHooks().model(stdinHook())
	return nil
}

func (h opencodeHooks) model(hook agenthook.Input) {
	hook.Effort = &hook.EffortSetting.Level
	agenthook.SendModel(hook, h.api(aiwire.ModelPath))
}

// opencodeEditCmd は、opencode のプラグインが、ファイルを編集したツールのあとに呼ぶ（opencode には、編集の前に AI へ文を渡す口が無い）
type opencodeEditCmd struct{}

// Run は、標準入力の会話 session_id（cwd はそのフォルダ）が編集したファイル paths の worktree を常駐に知らせ、AI に渡す文を {notice} で書く。
// --host は渡さない（opencode hook prompt と同じ理由）
func (opencodeEditCmd) Run() error {
	liveOpencodeHooks().edit(os.Stdout, os.Stdin)
	return nil
}

func (h opencodeHooks) edit(out io.Writer, stdin io.Reader) {
	b, err := io.ReadAll(io.LimitReader(stdin, 1<<20))
	if err != nil {
		return
	}
	hook := agenthook.ReadInput(bytes.NewReader(b))
	var in struct {
		Paths []string `json:"paths"`
	}
	_ = json.Unmarshal(b, &in)
	if notice := agenthook.WorktreeEditNotice(hook, in.Paths, h.git, h.api(aiwire.WorktreeEditPath)); notice != "" {
		line, _ := json.Marshal(map[string]string{"notice": notice})
		_, _ = out.Write(line)
	}
}

// opencodeOffscreenCmd は、opencode のサーバーのプラグインが伝える、どの TUI にもデスクトップ版のタブにも出ていない会話の集まり（決まった間隔で、まるごと送り直す）
type opencodeOffscreenCmd struct {
	Host string `required:"" help:"Process id of the opencode server whose conversations they are (the same as matomezu opencode watch --host)."`
}

// Run は、標準入力の出ていない会話の集まりを常駐に伝える。常駐を立てず、立っていない・答えないときは何もしない
func (c opencodeOffscreenCmd) Run() error {
	var in struct {
		Sessions []string `json:"sessions"`
	}
	if err := json.NewDecoder(os.Stdin).Decode(&in); err != nil {
		return nil
	}
	api := runningAPI(aiwire.OffscreenPath)
	if api == nil {
		return nil
	}
	body, _ := json.Marshal(aiwire.Offscreen{Host: c.Host, HostSpace: agenthook.HostSpace(c.Host), Sessions: append([]string{}, in.Sessions...)})
	_, _ = api(body)
	return nil
}

type deliverOpencodeCmd struct{}

// Run は、標準入力の本文を、MATOMEZU_SESSION の opencode の会話に渡す
func (deliverOpencodeCmd) Run() error {
	return deliverWith("opencode deliver", func(ctx context.Context, session, text string) (agentio.Result, error) {
		return opencodeserver.Deliver(ctx, opencodeserver.ServicePath(os.Getenv("XDG_STATE_HOME")), session, text)
	})
}
