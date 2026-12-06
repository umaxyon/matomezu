package program

import (
	"encoding/json"
	"io"
	"slices"
	"time"
)

// matomezu run codex で、Codex を matomezu の疑似端末の中で起動するときの、Codex の事情

// RunCommand は、Codex を起動する実行ファイルと引数（args は利用者が続けて書いた Codex の引数。そのまま渡す）。
// 共有の常駐（app-server の daemon）を通すと、フックと MCP がその常駐の子になり、疑似端末の中で動いていると分からないので、--no-daemon を足す
func RunCommand(args []string) []string {
	cmd := []string{"codex"}
	if !slices.Contains(args, "--no-daemon") {
		cmd = append(cmd, "--no-daemon")
	}
	return append(cmd, args...)
}

// matomezu run に知らせる出来事の名前（internal/ptyrun の Event の値）
const (
	RunEventSession = "session"
	RunEventTurn    = "turn"
	RunEventTool    = "tool"
	RunEventAsk     = "ask"
	RunEventIdle    = "idle"
	RunEventOther   = "other"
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

// ClearWait は、ClearCommand を打ってから、新しい会話への文を打つまでに置く間（/clear にはフックが来ないので、待つ物が無い。
// 長い会話を片付ける間を見込む）
const ClearWait = 2 * time.Second

// ClearableTurnEnd は、ターンの終わりのフックの名前が、会話を空にしてよいターンの終わりか（Esc で割り込んだ直後の Interrupt では、空にしない・続けさせない）
func ClearableTurnEnd(hookEventName string) bool {
	return hookEventName == "Stop"
}

// KeepTurnGoing は、ターンの終わりのフック（Stop）の、ターンを終えずに続けさせる答えを書く（reason は AI に渡す、続けてする事）。
// 続けさせたターンの終わりには、フックの入力に stop_hook_active が付く
func KeepTurnGoing(out io.Writer, reason string) {
	_ = json.NewEncoder(out).Encode(map[string]string{"decision": "block", "reason": reason})
}
