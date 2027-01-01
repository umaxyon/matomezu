package program

import (
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// matomezu run grok で、Grok Build（端末）を matomezu の疑似端末の中で起動するときの、Grok の事情

// RunCommand は、Grok を起動する実行ファイルと引数（args は利用者が続けて書いた grok の引数。そのまま渡す）。
// --no-leader は、ほかの Grok と裏方のプロセスを分け合わせない（分け合うと、フックと MCP が matomezu run の外で動く）
func RunCommand(args []string) []string {
	return append([]string{"grok", "--no-leader"}, args...)
}

// RunNewline は、CLIプロンプトで改行になるキー（internal/ptyrun の Newline の値）
const RunNewline = "shift-enter"

// OneTurnCommand は、頼まれたターンが終わると閉じる Grok の起動
const OneTurnCommand = "`grok -p`"

// OneTurn は、引数 args で起動した Grok が、頼まれたターンが終わると閉じるか
func OneTurn(args []string) bool {
	for _, a := range args {
		if a == "-p" || a == "--single" || strings.HasPrefix(a, "--single=") {
			return true
		}
	}
	return false
}

// ReopenInRun は、会話 session（分からなければ空）を matomezu run で開き直す操作（join を断る文に入れる）
func ReopenInRun(session string) string {
	fresh := "`matomezu run grok`"
	if session == "" {
		return "1. Close this Grok Build. 2. Run " + fresh + " in the terminal."
	}
	return "1. Close this Grok Build. 2. Run `matomezu run grok --resume " + session + "` in the terminal to go on with this conversation, or " + fresh + " for a new conversation."
}

// WatchArgs は、Grok のプロセスの起こす知らせを渡す watch のコマンドの、matomezu の実行ファイルに続く引数（matomezu run が --host を足して立てる）
var WatchArgs = []string{"grok", "watch"}

// DeliverArgs は、起こす知らせを Grok の会話に渡すコマンドの、matomezu の実行ファイルに続く引数（watch が呼ぶ）
var DeliverArgs = []string{"grok", "deliver"}

// ClearCommand は、Grok で新しい会話を始めるコマンド（matomezu run が CLIプロンプトに打つ。前の会話は、同じプロセスの中で動き続ける）
const ClearCommand = "/new"

// ClearCommands は、利用者が送ると新しい会話が前に出るコマンド（/clear は /new の別名）
var ClearCommands = []string{ClearCommand, "/clear"}

// KeepCommands は、利用者が送っても、前に出ている会話が替わらないコマンド（すぐ CLIプロンプトに戻る物と、開いた画面で選んでも害の小さい物。
// 送ったあとも、matomezu run は同じ会話あての起こす知らせを打つ。コンパクトの間と、開いた画面が出ている間は、PromptShown で打たない）。
// 会話を替える・権限を変えるコマンドと、打った名前と違う物を Grok が選ぶことのあるコマンド（/status は /statusline になる）は入れない（送ったあとは、話しかけのフックまでどの会話か分からないと見る）
var KeepCommands = []string{
	CompactCommand, "/context", "/session-info", "/info", "/copy", "/usage", "/cost",
	"/mcps", "/hooks", "/theme", "/model", "/compact-mode", "/release-notes",
}

// ClearWait は、ClearCommand を打ってから新しい会話への文を打つまでに置く間
const ClearWait = 2 * time.Second

// CompactCommand は、Grok の会話のコンパクトをするコマンド（matomezu run が CLIプロンプトに打つ）
const CompactCommand = "/compact"

// CompactMost は、CompactCommand を打ってからコンパクトの終わり（PostCompact のフック）を待つ上限
const CompactMost = 5 * time.Minute

// promptFrame は、Grok の CLIプロンプトの枠の縦線
const promptFrame = "│"

// promptMarks は、Grok の CLIプロンプトの行の頭の印（Windows では > で描く）
var promptMarks = []string{"❯", ">"}

// busyHints は、一番下の行の案内のうち、文を打てない間に出る物（CLIプロンプトに字がある・ターンの間・許可や選ぶ画面）
var busyHints = []string{"Enter:", "Ctrl+c:cancel", ":select", "Esc:"}

// compacting は、会話のコンパクトの間に CLIプロンプトの上に出る行（回る印の後ろ。一番下の行の案内は、入力を待っているときと変わらない）
const compacting = "Compacting…"

// overlayHints は、CLIプロンプトの上に重なる画面（/context・/hooks・/release-notes など）の一番下の行の終わりの案内（空の CLIプロンプトが下に見えたままのことがある）
var overlayHints = []string{"Esc close", "Esc back"}

// covered は、画面の行 row が、会話のコンパクトの間か、重なる画面が開いている印か（重なる画面の案内のすぐ後ろは、その画面の枠）
func covered(row string) bool {
	mark, rest, _ := strings.Cut(strings.TrimSpace(row), " ")
	if utf8.RuneCountInString(mark) == 1 && strings.HasPrefix(rest, compacting) {
		return true
	}
	return slices.ContainsFunc(overlayHints, func(hint string) bool {
		_, after, found := strings.Cut(row, hint)
		return found && strings.HasPrefix(strings.TrimLeft(after, " "), promptFrame)
	})
}

// PromptShown は、利用者の端末に出ている画面の行 rows（上から）から、Grok の CLIプロンプトが空で、ターンの間でもコンパクトの間でもほかの画面でもないかを読む
// （covered の行も、一番下の行の busyHints も無く、その上の枠の中の一番下の promptMarks の後ろに字が無い）
func PromptShown(rows []string) bool {
	last := len(rows) - 1
	for last >= 0 && strings.TrimSpace(rows[last]) == "" {
		last--
	}
	if last < 0 {
		return false
	}
	if slices.ContainsFunc(rows, covered) {
		return false
	}
	for _, hint := range busyHints {
		if strings.Contains(rows[last], hint) {
			return false
		}
	}
	// 枠の下の線と案内の行の間に空の行があることがあるので、字のある行を 4 つまで見る（それより上の印は、会話に出ている利用者の文）
	for i, seen := last-1, 0; i >= 0 && seen < 4; i-- {
		if strings.TrimSpace(rows[i]) == "" {
			continue
		}
		seen++
		for _, mark := range promptMarks {
			if _, after, found := strings.Cut(rows[i], promptFrame+" "+mark); found {
				return strings.Trim(after, " "+promptFrame) == ""
			}
		}
	}
	return false
}

// matomezu run に知らせる出来事の名前（internal/ptyrun の Event の値）
const (
	RunEventSession   = agentio.RunEventSession
	RunEventTurn      = agentio.RunEventTurn
	RunEventTool      = agentio.RunEventTool
	RunEventAsk       = agentio.RunEventAsk
	RunEventIdle      = agentio.RunEventIdle
	RunEventOther     = agentio.RunEventOther
	RunEventCompacted = agentio.RunEventCompacted
)

// RunEvent は、Grok のフックの入力 in（サブエージェントの物は除いておく）を、matomezu run に知らせる出来事に読み替える
func RunEvent(in Input) string {
	if in.AsksPermission() {
		return RunEventAsk
	}
	if in.TurnEnd() {
		return RunEventIdle
	}
	switch in.HookEventName {
	case "SessionStart":
		return RunEventSession
	case "UserPromptSubmit":
		return RunEventTurn
	case "PostToolUse", "PostToolUseFailure":
		return RunEventTool
	case "PostCompact":
		return RunEventCompacted
	}
	return RunEventOther
}
