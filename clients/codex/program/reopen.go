package program

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

// 閉じた会話を開き直した（codex resume）ときの、Codex の事情。
// SessionStart のフックは、開き直しただけでは来ない（最初のターンで来る。Codex 0.179.0 で見た）ので、どの会話を開いたかはこちらから調べる

// Experimental は、Codex に MCP のツールの一覧を覚えさせない名乗り（initialize の capabilities.experimental）。
// 覚えさせると、app-server は会話を開き直しても、ツールを呼ぶまで MCP を起動しない（mcp_lazy_stdio_startup。Codex 0.179.0 で見た）。MCP が立てる起こす知らせの watch も無いままになる
var Experimental = map[string]any{"codex/tool-catalog-cache": map[string]any{"cacheable": false}}

// OpenedWaits は、通り道がつながってから、開いている会話を常駐に伝えるまでの間（続けて待つ）。
// app-server は MCP を起動してから会話を読み込み終える（通り道がつながって 0.5 秒ほどあと。Codex 0.179.0 で測った）
var OpenedWaits = []time.Duration{0, 500 * time.Millisecond, 500 * time.Millisecond, time.Second, 2 * time.Second, 4 * time.Second}

// rolloutName は、会話の記録のファイル名（rollout-<時刻>-<会話の id>.jsonl）
var rolloutName = regexp.MustCompile(`^rollout-.+-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.jsonl$`)

// conversationID は、会話の id の形
var conversationID = regexp.MustCompile(`^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)

// OpenedConversation は、会話を 1 つずつしか持たない Codex のプロセスが開いているファイル files から、前のターンのある会話の id を読む。
// 新しい会話の記録は、最初のターンまで無い。違う会話の記録が 2 つ以上開いていれば、どれか決まらないので空
func OpenedConversation(files []string) string {
	found := ""
	for _, file := range files {
		m := rolloutName.FindStringSubmatch(filepath.Base(file))
		if m == nil || m[1] == found {
			continue
		}
		if found != "" {
			return ""
		}
		found = m[1]
	}
	return found
}

// AppConversations は、アプリの app-server が書き手になっている会話の id。
// 記録は読むだけでも開くので、プロセスが開いているファイルのうち書き手のロックだけを見る。
func AppConversations(files []string) []string {
	var ids []string
	for _, file := range files {
		id, ok := strings.CutSuffix(filepath.Base(file), ".lock")
		if ok && filepath.Base(filepath.Dir(file)) == "thread-writer-locks" && conversationID.MatchString(id) && !slices.Contains(ids, id) {
			ids = append(ids, id)
		}
	}
	return ids
}

// DaemonPID は、Codex の家 home の共有の app-server のプロセス id（分からなければ空）
func DaemonPID(home string) string {
	b, err := os.ReadFile(filepath.Join(home, "app-server-daemon", "daemon.pid"))
	if err != nil {
		return ""
	}
	var record struct {
		PID int `json:"pid"`
	}
	if json.Unmarshal(b, &record) != nil || record.PID <= 0 {
		return ""
	}
	return strconv.Itoa(record.PID)
}

// OwnServer は、会話を持つ Codex のプロセス host（MCP の親）が、家 home の共有の app-server とは別の物か（デスクトップ版などが自分で立てた app-server。host が分からなければ偽）
func OwnServer(home, host string) bool {
	return host != "" && host != DaemonPID(home)
}

// ServesApp は、引数 args（先頭は実行ファイル）で起動した Codex が、ほかのアプリ（デスクトップ版・VS Code の拡張など）に会話を出す app-server か（共有の app-server は、daemon.pid で見分けられなくても --managed-daemon で除く。Codex 0.180.0 で見た）。
// 端末の Codex は、共有の app-server を使わないとき（--no-daemon）、会話も MCP も自分のプロセスで持つ（Codex 0.169.0 と 0.180.0 で見た）
func ServesApp(args []string) bool {
	return len(args) > 1 && slices.Contains(args[1:], "app-server") && !slices.Contains(args, "--managed-daemon")
}
