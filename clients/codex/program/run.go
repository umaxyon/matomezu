package program

import (
	"slices"
	"strings"
	"time"
)

// matomezu run codex で、Codex を matomezu の疑似端末の中で起動するときの、Codex の事情

// RunCommand は、Codex を起動する実行ファイルと引数（args は利用者が続けて書いた Codex の引数。そのまま渡す）。
// 共有の常駐（app-server の daemon）を通すと、フックと MCP がその常駐の子になり、疑似端末の中で動いていると分からないので、--no-daemon を足す。
// 許可の画面にはフックが来ないことがある（MCP 公開ツールの許可など）ので、端末の知らせ（NoticeEvent）で知る。そのため知らせを、
// フォーカスによらず OSC 9 で書かせる（matomezu run が、フォーカスが外れているときだけ利用者の端末に書く）。利用者が同じ設定を -c で書いていれば足さない
func RunCommand(args []string) []string {
	cmd := []string{"codex"}
	if !slices.Contains(args, "--no-daemon") {
		cmd = append(cmd, "--no-daemon")
	}
	for _, setting := range noticeSettings {
		key, _, _ := strings.Cut(setting, "=")
		if !configured(args, key) {
			cmd = append(cmd, "-c", setting)
		}
	}
	return append(cmd, args...)
}

// noticeSettings は、端末の知らせをフォーカスによらず OSC 9 で書かせる Codex の設定（-c の値）
var noticeSettings = []string{`tui.notification_condition="always"`, `tui.notification_method="osc9"`}

// configured は、Codex の引数 args が、設定 key を -c（--config）で書いているか
func configured(args []string, key string) bool {
	for i, arg := range args {
		value, ok := "", false
		switch {
		case arg == "-c" || arg == "--config":
			if i+1 < len(args) {
				value, ok = args[i+1], true
			}
		case strings.HasPrefix(arg, "--config="):
			value, ok = strings.TrimPrefix(arg, "--config="), true
		case strings.HasPrefix(arg, "-c") && len(arg) > 2:
			value, ok = strings.TrimPrefix(strings.TrimPrefix(arg, "-c"), "="), true
		}
		if name, _, _ := strings.Cut(value, "="); ok && strings.TrimSpace(name) == key {
			return true
		}
	}
	return false
}

// approvalNotices は、Codex が許可の画面を出したときの、端末の知らせの本文の頭（コマンドの実行・MCP の問い・ファイルの編集）
var approvalNotices = []string{"Approval requested: ", "Approval requested by ", "Codex wants to edit "}

// NoticeEvent は、Codex が書いた端末の知らせの本文を、matomezu run に知らせる出来事に読み替える。
// 許可の画面の知らせなら RunEventAsk。見分けられない物（ターンの終わりなど）は RunEventOther
func NoticeEvent(body string) string {
	for _, head := range approvalNotices {
		if strings.HasPrefix(body, head) {
			return RunEventAsk
		}
	}
	return RunEventOther
}

// matomezu run に知らせる出来事の名前（internal/ptyrun の Event の値）
const (
	RunEventSession = "session"
	RunEventTurn    = "turn"
	RunEventTool    = "tool"
	RunEventAsk     = "ask"
	RunEventIdle    = "idle"
	RunEventOther   = "other"
	// RunEventCompacted は、会話のコンパクトが済んだ（PostCompact）
	RunEventCompacted = "compacted"
)

// RunEvent は、Codex のフックの名前（hook_event_name）を、matomezu run に知らせる出来事に読み替える。
// SessionStart は最初の発言のときに走る。Esc で割り込むと Stop は来ず、Interrupt が来る
func RunEvent(hookEventName string) string {
	switch hookEventName {
	case "SessionStart":
		return RunEventSession
	case "UserPromptSubmit":
		return RunEventTurn
	case "PostToolUse":
		return RunEventTool
	case "PermissionRequest":
		return RunEventAsk
	case "Stop", "Interrupt":
		return RunEventIdle
	case PostCompactName:
		return RunEventCompacted
	}
	return RunEventOther
}

// TurnEndName は、常駐に伝えるフックの名前（hook_event_name）。Esc で割り込んだときは Stop が来ないので、Interrupt もターンの終わり（Stop）として伝える
func TurnEndName(hookEventName string) string {
	if hookEventName == "Interrupt" {
		return "Stop"
	}
	return hookEventName
}

// ClearCommand は、Codex の会話を空にするコマンド（matomezu run が CLIプロンプトに打つ。/clear のあとは、次に打った文で新しい会話が始まる）
const ClearCommand = "/clear"

// ClearCommands は、利用者が送ると Codex の会話が空になるコマンド（そのあとの起こす知らせは、matomezu run が新しい会話に打つ）
var ClearCommands = []string{ClearCommand, "/new"}

// ClearRefused は、ターンの中で ClearCommand を打つと Codex が書く断りの文（「■ '/clear' is disabled while a task is in progress.」の一部）
const ClearRefused = "is disabled while a task is in progress"

// ClearWait は、ClearCommand を打ってから、新しい会話への文を打つまでに置く間（/clear にはフックが来ないので、待つ物が無い。
// 長い会話を片付ける間を見込む。この間に ClearRefused が書かれなければ、空にしたと見る）
const ClearWait = 2 * time.Second

// PostCompactName は、会話のコンパクトのあとのフックの名前（hook_event_name）
const PostCompactName = "PostCompact"

// CompactCommand は、Codex の会話のコンパクトをするコマンド（matomezu run が CLIプロンプトに打つ。会話は同じセッションのまま続く。
// 済むと PostCompact のフックが来て、次に打った文で SessionStart（source compact）のフックが来る）
const CompactCommand = "/compact"

// CompactRefused は、ターンの中で CompactCommand を打つと Codex が書く断りの文（「■ '/compact' is disabled while a task is in progress.」の一部。ClearRefused と同じ）
const CompactRefused = ClearRefused

// CompactMost は、CompactCommand を打ってから、PostCompact のフックを待つ上限（その間は、matomezu run がほかの文を打たない。
// 長い会話の要約はモデルを呼ぶので時間がかかる。来なくても、利用者が打ってターンが始まれば待つのをやめる。済んだかは常駐が次のターンの終わりに確かめる）
const CompactMost = 5 * time.Minute

// ClearableTurnEnd は、ターンの終わりのフックの名前が、会話を空にしてよいターンの終わりか（Esc で割り込んだ直後の Interrupt では、空にしない・続けさせない）
func ClearableTurnEnd(hookEventName string) bool {
	return hookEventName == "Stop"
}
