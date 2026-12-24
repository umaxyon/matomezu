package program

import (
	"bufio"
	"encoding/json"
	"io"
	"os"
	"path/filepath"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// matomezu run の外で開いた Codex に、matomezu run で開き直してもらうときの、Codex の事情

// terminalOriginator は、端末の Codex が作った会話の記録の originator
// （デスクトップ版は Codex Desktop、VS Code の拡張は codex_vscode、codex exec は codex_exec。Codex の文書には無い、Codex 0.180.0 までの記録で見た値）
const terminalOriginator = "codex-tui"

// firstOriginator は、共有の常駐に端末の Codex より先に matomezu がつないだときの、端末の Codex が作った会話の記録の originator。
// 常駐は、最初につないだ相手の名前を、そのあと作る会話の全部に書く（Codex 0.180.0 で見た）。deliver の ClientName と同じ値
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

// ReopenInRun は、会話 session を matomezu run で開き直す操作（join を断る文に入れる）
func ReopenInRun(session string) string {
	return "1. Close this Codex. 2. " + resumeInRun(session)
}

// ReopenAfterExec は、codex exec で動いている会話 session を、終わってから matomezu run で開き直す操作（join を断る文に入れる）
func ReopenAfterExec(session string) string {
	return "1. Wait until this " + ExecCommand + " ends. 2. " + resumeInRun(session)
}

// resumeInRun は、閉じた会話 session の続きを matomezu run で開く操作。
// 閉じた会話は、共有の常駐が 1 分ほど持ち続け、その間は開けない（Codex 0.180.0 で 63 秒）
func resumeInRun(session string) string {
	return "Run `" + resumeCommand + " " + session + "` in the terminal to go on with this conversation " +
		"(if Codex says that it is open in another app, wait about a minute and press R), or `matomezu run codex` for a new conversation."
}
