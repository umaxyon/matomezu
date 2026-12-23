package program

// デスクトップ版の Antigravity の事情: ハブ（language_server）がいくつもの会話を持ち、プラグインのサイドカーを子として立てる。
// 起こす知らせは、サイドカーが立てる watch が、ハブの実行ファイルの agentapi で会話にシステムメッセージとして送る（clients/antigravity/deliver）

// SidecarArgs は、プラグインのサイドカー（sidecars/notices/sidecar.json）が立てる、matomezu の実行ファイルに続く引数
var SidecarArgs = []string{"antigravity", "sidecar"}

// IsCLI は、matomezu が親をたどって当たったプロセスの名前 name（小文字、.exe を除いた物）が、CLI の本体（agy）か。
// CLI の会話の起こす知らせは matomezu run が渡すので、サイドカーは渡さない
func IsCLI(name string) bool {
	return name == "agy"
}

// ハブがサイドカーに渡す環境変数: agentapi を持つ実行ファイル（ハブの物）と、それがハブにつなぐ所・鍵・版
const (
	agentAPIExeEnv  = "ANTIGRAVITY_AGENTAPI_EXE"
	agentAPIAddrEnv = "ANTIGRAVITY_LS_ADDRESS"
	agentAPITokEnv  = "ANTIGRAVITY_CSRF_TOKEN"
	agentAPIVerEnv  = "ANTIGRAVITY_LS_VERSION"
)

// HubEnv は、ハブがサイドカーに渡すローカル接続情報（つなぐ所・鍵・ハブの版）。鍵はログやエラー文に出さない
type HubEnv struct {
	Address string
	Token   string
	Version string
}

// ReadHubEnv は、環境 getenv からハブのローカル接続情報を読む（つなぐ所か鍵が無ければ ok が偽）
func ReadHubEnv(getenv func(string) string) (HubEnv, bool) {
	addr, tok := getenv(agentAPIAddrEnv), getenv(agentAPITokEnv)
	if addr == "" || tok == "" {
		return HubEnv{}, false
	}
	return HubEnv{Address: addr, Token: tok, Version: getenv(agentAPIVerEnv)}, true
}

// AgentAPIExe は、環境 getenv から、agentapi を持つ実行ファイル（ハブのサイドカーの中でなければ空）
func AgentAPIExe(getenv func(string) string) string {
	if _, ok := ReadHubEnv(getenv); !ok {
		return ""
	}
	return getenv(agentAPIExeEnv)
}

// MaxNotice は、agentapi に一度に送る知らせの字数の上限（本文を引数で渡すので、Windows のコマンド行の 32,767 字と、Linux の引数 1 つの 128KiB より小さく）
const MaxNotice = 30000
