package program

import (
	"encoding/json"
	"strings"
)

// デスクトップ版の Antigravity の事情: ハブ（language_server）がいくつもの会話を持ち、プラグインのサイドカーを子として立てる。
// 起こす知らせは、サイドカーが立てる watch が、ハブの実行ファイルの agentapi で会話にシステムメッセージとして送る

// SidecarArgs は、プラグインのサイドカー（sidecars/notices/sidecar.json）が立てる、matomezu の実行ファイルに続く引数
var SidecarArgs = []string{"antigravity", "sidecar"}

// IsCLI は、matomezu が親をたどって当たったプロセスの名前 name（小文字、.exe を除いた物）が、CLI の本体（agy）か。
// CLI の会話の起こす知らせは matomezu run が渡すので、サイドカーは渡さない
func IsCLI(name string) bool {
	return name == "agy"
}

// ハブがサイドカーに渡す環境変数: agentapi を持つ実行ファイル（ハブの物）と、それがハブにつなぐ所と鍵
const (
	agentAPIExeEnv  = "ANTIGRAVITY_AGENTAPI_EXE"
	agentAPIAddrEnv = "ANTIGRAVITY_LS_ADDRESS"
	agentAPITokEnv  = "ANTIGRAVITY_CSRF_TOKEN"
)

// AgentAPIExe は、環境 getenv から、agentapi を持つ実行ファイル（ハブのサイドカーの中でなければ空）
func AgentAPIExe(getenv func(string) string) string {
	if getenv(agentAPIAddrEnv) == "" || getenv(agentAPITokEnv) == "" {
		return ""
	}
	return getenv(agentAPIExeEnv)
}

// MetadataArgs は、会話 session の様子を読む agentapi の引数（実行ファイルに続く物）。無い会話なら ConversationMissing で答える
func MetadataArgs(session string) []string {
	return []string{"agentapi", "get-conversation-metadata", session}
}

// SendArgs は、会話 session に本文 text をシステムメッセージとして送る agentapi の引数（実行ファイルに続く物）。
// 止まっている会話はターンを始め、ターンの途中なら同じターンに入る。無い会話にも送れたと答える（届かずに溜まる）ので、先に MetadataArgs で確かめる
func SendArgs(session, text string) []string {
	return []string{"agentapi", "send-message", "--", session, text}
}

// ConversationMissing は、MetadataArgs の答え out が、その会話が無いと言っているか
func ConversationMissing(out []byte) bool {
	var r struct {
		Error string `json:"error"`
	}
	return json.Unmarshal(out, &r) == nil && strings.Contains(r.Error, "code = NotFound")
}

// MaxNotice は、agentapi に一度に送る知らせの字数の上限（本文を引数で渡すので、Windows のコマンド行の 32,767 字と、Linux の引数 1 つの 128KiB より小さく）
const MaxNotice = 30000
