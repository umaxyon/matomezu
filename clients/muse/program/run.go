package program

import (
	"errors"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// matomezu run muse で、Muse Code を matomezu の疑似端末の中で起動するときの、Muse の事情

// onlyInRun は、開いている会話を matomezu run の中でだけ起こせる OS。
// Windows の Muse Code には会話間の送信が無く、macOS の Muse Code は、どの送り手からの送信も sender_unverified と断る
var onlyInRun = []struct{ goos, name string }{{"windows", "Windows"}, {"darwin", "macOS"}}

func wakesInRun(goos string) bool {
	return slices.ContainsFunc(onlyInRun, func(o struct{ goos, name string }) bool { return o.goos == goos })
}

// WakesInRun は、この OS では、開いている会話を matomezu run の中でだけ起こせるか
var WakesInRun = wakesInRun(runtime.GOOS)

// RunsOn は、matomezu run muse で起動できる OS の名前
func RunsOn() string {
	names := make([]string, 0, len(onlyInRun))
	for _, o := range onlyInRun {
		names = append(names, o.name)
	}
	return strings.Join(names, " and ")
}

// CheckRun は、matomezu run muse で起動してよいかを確かめる（会話間の送信で起こせる OS では、そのまま開いた端末を起こせる）
func CheckRun() error {
	if !WakesInRun {
		return errors.New("matomezu run muse is only for " + RunsOn() + "; here, open Muse Code with `muse`")
	}
	return nil
}

// RunCommand は、Muse を起動する実行ファイルと引数（args は利用者が続けて書いた muse の引数。そのまま渡す）
func RunCommand(args []string) []string {
	return append([]string{"muse"}, args...)
}

// RunWatchArgs は、matomezu run が立てる watch のコマンドの、matomezu の実行ファイルに続く引数（matomezu run が --host を足す）
var RunWatchArgs = []string{"muse", "watch"}

// RunNewline は、CLIプロンプトで改行になるキー（internal/ptyrun の Newline の値）
const RunNewline = "shift-enter"

// ClearCommand は、Muse で新しい会話を始めるコマンド（matomezu run が CLIプロンプトに打つ）
const ClearCommand = "/clear"

// ClearCommands は、利用者が送ると新しい会話が始まるコマンド
var ClearCommands = []string{ClearCommand, "/new"}

// KeepCommands は、利用者が送っても会話が替わらず、すぐ CLIプロンプトに戻るか、開いた画面が見るだけのコマンド
// （送ったあとも、matomezu run は同じ会話あての起こす知らせを打つ。開いた画面が閉じたかは PromptShown で見る）
var KeepCommands = []string{"/status", "/usage", "/help", "/keymap", "/hud", "/copy"}

// ClearRefused は、ターンの中で ClearCommand を打つと Muse が書く断りの文の一部
const ClearRefused = "can't run while a turn is active"

// ClearWait は、ClearCommand を打ってから新しい会話への文を打つまでに置く間
const ClearWait = 2 * time.Second

// CompactCommand は、Muse の会話のコンパクトをするコマンド（会話は同じセッションのまま続く）
const CompactCommand = "/compact"

// CompactMost は、CompactCommand を打ってからコンパクトの終わり（PostCompact のフック）を待つ上限
const CompactMost = 5 * time.Minute

// ReopenInRun は、会話 session（分からなければ空）を matomezu run で開き直す操作（join を断る文に入れる）
func ReopenInRun(session string) string {
	fresh := "`matomezu run muse`"
	if session == "" {
		return "1. Close this Muse Code. 2. Run " + fresh + " in the terminal."
	}
	return "1. Close this Muse Code. 2. Run `matomezu run muse resume " + session + "` in the terminal to go on with this conversation, or " + fresh + " for a new conversation."
}

// sessionShape は、Muse のセッション id の形
var sessionShape = regexp.MustCompile(`^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)

// Resumed は、引数 args で起動した Muse が開き直した会話のセッション id（id で名指していなければ空）
func Resumed(args []string) string {
	at := slices.Index(args, "resume")
	if at < 0 {
		return ""
	}
	for _, arg := range args[at+1:] {
		if sessionShape.MatchString(arg) {
			return arg
		}
	}
	return ""
}

const (
	promptMark = "❯"  // CLIプロンプトの行の頭
	promptRule = "──" // CLIプロンプトの上下の線の頭
	// busyHint は、ターンの間・利用者への質問・ターンのあとの見直しの間、CLIプロンプトの上の一番近い行の終わりに出る案内（頭の字は大小どちらもある。後ろに括弧の閉じが付くことがある）。
	// ClearCommand の断りの文も途中に同じ語を持つので、行の終わりだけを見る
	busyHint = "sc to interrupt"
)

// PromptShown は、利用者の端末に出ている画面の行 rows（上から）から、Muse の CLIプロンプトが空で、ターンの間でも質問や許可の画面でもないかを読む。
// 質問の間も空の CLIプロンプトが出たままなので、その上の一番近い行も見る
func PromptShown(rows []string) bool {
	shown := make([]string, 0, len(rows))
	for _, row := range rows {
		if row = strings.TrimSpace(row); row != "" {
			shown = append(shown, row)
		}
	}
	// 下から、案内の行・線・CLIプロンプト・線
	n := len(shown)
	if n < 4 || !strings.HasPrefix(shown[n-2], promptRule) || shown[n-3] != promptMark || !strings.HasPrefix(shown[n-4], promptRule) {
		return false
	}
	return n == 4 || !strings.HasSuffix(strings.TrimSuffix(shown[n-5], ")"), busyHint)
}

// questionPrompt は、Muse が利用者に質問したときの Notification のフックの種類
const questionPrompt = "question_prompt"

// runEvent は、Muse のフックの入力 in を、matomezu run に知らせる出来事に読み替える。
// PreLLMCall は、ターンのあとの見直しでも来るので、ターンの始まりと見ない。Esc で割り込んだときは Stop が来ないので、matomezu run が画面で見る
func runEvent(in input) string {
	switch in.HookEventName {
	case "SessionStart":
		return agentio.RunEventSession
	case "UserPromptSubmit":
		return agentio.RunEventTurn
	case "PostToolUse":
		return agentio.RunEventTool
	case "PermissionRequest":
		return agentio.RunEventAsk
	case "Notification":
		if in.NotificationType == questionPrompt {
			return agentio.RunEventAsk
		}
	case "Stop":
		return agentio.RunEventIdle
	case "PostCompact":
		return agentio.RunEventCompacted
	}
	return agentio.RunEventOther
}
