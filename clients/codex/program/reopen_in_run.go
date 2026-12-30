package program

import (
	"bufio"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"regexp"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// matomezu run の外で開いた Codex に、matomezu run で開き直してもらうときの、Codex の事情

// terminalOriginator は、端末の Codex が作った会話の記録の originator
// （デスクトップ版は Codex Desktop、VS Code の拡張は codex_vscode、codex exec は codex_exec。Codex の文書には無い、Codex 0.180.0 までの記録で見た値）
const terminalOriginator = "codex-tui"

// firstOriginator は、共有の app-server に端末の Codex より先に matomezu がつないだときの、端末の Codex が作った会話の記録の originator。
// 共有の app-server は、最初につないだ相手の名前を、そのあと作る会話の全部に書く（Codex 0.180.0 で見た）。deliver の ClientName と同じ値
const firstOriginator = "matomezu"

// sessionMetaMost は、会話の記録の 1 行目（指示の全文が入る）を読む上限
const sessionMetaMost = 4 << 20

// InTerminal は、Codex の家 home の会話 session を端末の Codex が作ったか（記録が読めなければ偽）。
// 会話の記録の originator は、ほかで開き直しても作った物のまま。端末で作った会話をデスクトップ版か VS Code で開いているのは、記録からは見分けられない（会話を持つプロセスで見る。ServesApp）
func InTerminal(home, session string) bool {
	rollout := rolloutOf(home, session)
	if rollout == "" {
		return false
	}
	f, err := os.Open(rollout)
	if err != nil {
		return false
	}
	defer func() { _ = f.Close() }()
	line, err := bufio.NewReader(io.LimitReader(f, sessionMetaMost)).ReadBytes('\n')
	if err != nil {
		return false
	}
	var meta struct {
		Type    string `json:"type"`
		Payload struct {
			Originator string `json:"originator"`
		} `json:"payload"`
	}
	if json.Unmarshal(line, &meta) != nil || meta.Type != "session_meta" {
		return false
	}
	return meta.Payload.Originator == terminalOriginator || meta.Payload.Originator == firstOriginator
}

// WorkDir は、Codex の家 home の会話 session の今のターンの作業フォルダ（記録が読めないか、まだターンが無ければ空）。
// 会話を作ったときのフォルダは記録の 1 行目にもあるが、ほかのフォルダで開き直しても変わらないので使わない
func WorkDir(home, session string) string {
	dir := ""
	agentio.ScanBackward(rolloutOf(home, session), func(line []byte) bool {
		var l struct {
			Type    string `json:"type"`
			Payload struct {
				Cwd string `json:"cwd"`
			} `json:"payload"`
		}
		if json.Unmarshal(line, &l) != nil || l.Type != "turn_context" {
			return false
		}
		dir = l.Payload.Cwd
		return true
	})
	return dir
}

// rolloutOf は、Codex の家 home の会話 session の記録のファイル（1 つに決まらなければ空）
func rolloutOf(home, session string) string {
	if home == "" || !conversationID.MatchString(session) {
		return ""
	}
	files, _ := filepath.Glob(filepath.Join(home, "sessions", "*", "*", "*", "rollout-*-"+session+".jsonl"))
	if len(files) != 1 {
		return ""
	}
	return files[0]
}

// ExecCommand は、頼まれたターンが終わると閉じる Codex のコマンド
const ExecCommand = "codex exec"

// InExec は、Codex の家 home の会話 session の一番新しいターンを codex exec（codex exec resume も）が始めたか（記録が読めなければ偽。--ephemeral は記録を残さない）
func InExec(home, session string) bool {
	rollout := rolloutOf(home, session)
	if rollout == "" {
		return false
	}
	exec := false
	agentio.ScanBackward(rollout, func(line []byte) bool {
		var l struct {
			Payload struct {
				Type        string `json:"type"`
				Attribution struct {
					Trigger string `json:"turn_trigger"`
				} `json:"turn_attribution"`
			} `json:"payload"`
		}
		if json.Unmarshal(line, &l) != nil || l.Payload.Type != "task_started" {
			return false
		}
		exec = l.Payload.Attribution.Trigger == "exec"
		return true
	})
	return exec
}

// scriptLauncher は、スクリプトを実行するプログラムの名前。python3.12 など版が付く物もある
var scriptLauncher = regexp.MustCompile(`^(pythonw?|pypy|node(js)?|bun|deno|ruby|perl)([0-9]+(\.[0-9]+)*)?$`)

// OtherLauncher は、中継を除いた MCP の親（小文字、.exe なし）が Codex 以外と分かるか。
// OS が名前を途中で切ることもあるので、知らない名前だけでは断らない。
func OtherLauncher(name string) bool {
	return scriptLauncher.MatchString(name)
}

// ReopenWithPlugin は、会話の外で起動した MCP からの参加を断るとき、利用者に頼む操作
const ReopenWithPlugin = "Check that the matomezu plugin is installed and enabled in the CODEX_HOME you use for Codex. " +
	"If it is missing, run `matomezu plugin install codex` there. Close Codex and reopen it with `matomezu run codex`."

// ReopenInRun は、会話 session を matomezu run で開き直す操作（join を断る文に入れる）
func ReopenInRun(session string) string {
	return "1. Close this Codex. 2. " + resumeInRun(session)
}

// ReopenAfterExec は、codex exec で動いている会話 session を、終わってから matomezu run で開き直す操作（join を断る文に入れる）
func ReopenAfterExec(session string) string {
	return "1. Wait until this " + ExecCommand + " ends. 2. " + resumeInRun(session)
}

// resumeInRun は、閉じた会話 session の続きを matomezu run で開く操作。
// 閉じた会話は、共有の app-server が 1 分ほど持ち続け、その間は開けない（Codex 0.180.0 で 63 秒）
func resumeInRun(session string) string {
	return "Run `" + resumeCommand + " " + session + "` in the terminal to go on with this conversation " +
		"(if Codex says that it is open in another app, wait about a minute and press R), or `matomezu run codex` for a new conversation."
}
