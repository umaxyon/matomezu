package program

import (
	"time"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// matomezu run antigravity で、Antigravity CLI（agy）を matomezu の疑似端末の中で起動するときの、Antigravity の事情

// RunCommand は、Antigravity CLI を起動する実行ファイルと引数（args は利用者が続けて書いた agy の引数。そのまま渡す）
func RunCommand(args []string) []string {
	return append([]string{"agy"}, args...)
}

// ReopenInRun は、会話 session（分からなければ空）を matomezu run で開き直す操作（join を断る文に入れる）
func ReopenInRun(session string) string {
	fresh := "`matomezu run antigravity`"
	if session == "" {
		return "1. Close this Antigravity CLI. 2. Run " + fresh + " in the terminal."
	}
	return "1. Close this Antigravity CLI. 2. Run `matomezu run antigravity --conversation " + session + "` in the terminal to go on with this conversation, or " + fresh + " for a new conversation."
}

// WatchArgs は、Antigravity のプロセスの起こす知らせを渡す watch のコマンドの、matomezu の実行ファイルに続く引数（matomezu run が --host を足して立てる）
var WatchArgs = []string{"antigravity", "watch"}

// DeliverArgs は、起こす知らせを Antigravity の会話に渡すコマンドの、matomezu の実行ファイルに続く引数（watch が呼ぶ）
var DeliverArgs = []string{"antigravity", "deliver"}

// ClearCommand は、Antigravity CLI の会話を空にするコマンド（matomezu run が CLIプロンプトに打つ）
const ClearCommand = "/clear"

// ClearCommands は、利用者が送ると Antigravity の会話が空になるコマンド（/new は /clear の別名。そのあとの起こす知らせは、matomezu run が新しい会話に打つ）
var ClearCommands = []string{ClearCommand, "/new"}

// ClearWait は、ClearCommand を打ってから新しい会話への文を打つまでに置く間
const ClearWait = 2 * time.Second

// CompactCommand は、Antigravity CLI の会話のコンパクトをするコマンド（matomezu run が CLIプロンプトに打つ。デスクトップ版のコマンドの項目も、フックにはこの文で届く）
const CompactCommand = "/compact"

// CompactMost は、CompactCommand を打ってからコンパクト完了（RunEventCompacted）を待つ上限
const CompactMost = 5 * time.Minute

// promptHint は、Antigravity の CLIプロンプトが空で、ほかの画面が開いていないときだけ、画面の一番下の行に出る案内
// （ターンの間・許可の画面・コマンドの一覧では「esc to cancel」、CLIプロンプトに字があるときは何も出ない）
const promptHint = "? for shortcuts"

// PromptShown は、利用者の端末に出ている画面の行 rows（上から）から、Antigravity の CLIプロンプトが空で、ほかの画面が開いていないかを読む
// （空でない一番下の行に promptHint があるか）
func PromptShown(rows []string) bool {
	return agentio.PromptHintShown(rows, promptHint)
}

// matomezu run に知らせる出来事の名前（internal/ptyrun の Event の値）
const (
	RunEventSession   = agentio.RunEventSession
	RunEventTurn      = agentio.RunEventTurn
	RunEventTool      = agentio.RunEventTool
	RunEventIdle      = agentio.RunEventIdle
	RunEventOther     = agentio.RunEventOther
	RunEventCompacted = agentio.RunEventCompacted
)

// terminalCustomHook は、/compact 完了時の Stop フックの terminationReason
const terminalCustomHook = "TERMINAL_CUSTOM_HOOK"

// CompactedTurnEnd は、/compact の完了によって発火した Stop フックか
func CompactedTurnEnd(in Input) bool {
	return in.HookEventName == StopName && in.TerminationReason == terminalCustomHook
}

// RunEvent は、Antigravity のフックの入力 in を、matomezu run に知らせる出来事に読み替える。
// サブエージェントの会話のフックは、一番上の会話のターンが動いている（ターンの頭・終わりにしない）。
// 利用者が Esc で割り込んだときは Stop が来ないので、matomezu run が画面で見る（ptyrun.Options.InterruptIdles）
func RunEvent(in Input) string {
	switch in.HookEventName {
	case "SessionStart":
		return RunEventSession
	case "PreInvocation":
		if in.TurnStart() && !in.Subagent() {
			return RunEventTurn
		}
		return RunEventTool
	case "PostToolUse":
		return RunEventTool
	case "Stop":
		if in.Subagent() {
			return RunEventTool
		}
		return RunEventIdle
	}
	return RunEventOther
}
