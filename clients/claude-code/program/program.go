// Package program は、Claude Code のプラグインの外し方と、プラグインが matomezu を起動するとき・フックに答えるときの、Claude Code の事情（matomezu claude-code の中身のうち、Claude Code に依る所）。
package program

import "time"

// PackageFolder は、npm の matomezu のパッケージの中の、このプラグインのフォルダ（scripts/npm-pack.ts が置く）
const PackageFolder = "plugin"

// SessionEnv は、Claude Code が立てたプロセス（MCP・フック・monitor）に渡す、立てたときのセッション id の環境変数（MCP と monitor では /clear でも変わらない）
const SessionEnv = "CLAUDE_CODE_SESSION_ID"

// ProjectDirEnv は、Claude Code がフック・monitor・MCP に渡す、開いているプロジェクトのフォルダの環境変数
const ProjectDirEnv = "CLAUDE_PROJECT_DIR"

// PluginRootEnv は、Claude Code がフックのプロセスに渡す、会話が読み込んだプラグインの場所の環境変数（monitor には渡さない）
const PluginRootEnv = "CLAUDE_PLUGIN_ROOT"

// Claude Code の monitor は、1 行を UTF-16 の長さ 500 で、続けて出した行を 1 回の知らせにまとめて約 3,000 で切り、切れた先を捨てる。間を 1 秒空ければ別の知らせになる
const (
	MaxLine   = 480
	MaxNotice = 2800
	Gap       = time.Second
)

// JoinedMax は、参加を伝える文の字数の上限（常駐に名乗り、常駐が収める）。Claude Code のフックの additionalContext は 1 つの値に 10,000 字までで、
// 超えると先頭の 2,000 字しか AI に届かない。フックが同じ値に足す文（待つアノテーションなど）の分を空けて、9,000 字にする。MCP の呼び出しの結果に添える知らせも同じ値で収める
const JoinedMax = 9000

// MetaToolUse は、Claude Code が MCP のツールの呼び出しの _meta に添える、ツールの呼び出しの id の置き場所（JSON Pointer。フックの tool_use_id と同じ値）。
// _meta にはサブエージェントの印が無く、フックにだけある（agent_id）ので、この id で照らす
const MetaToolUse = "/claudecode~1toolUseId"

// PartWatchesExe は、Claude Code の部品が MCP の本体の入れ替わりを自分で見るか（真: プラグインの印に本体の印も入り、話しかけのフックが比べる。
// 読み直せば MCP も新しい本体で立て直し、読み直せないときは起動し直しが要ると常駐に知らせる。だから MCP は入れ替わりを添えない）
const PartWatchesExe = true

// Claude Desktop の Code タブは CLI を非対話で立て、プラグインの monitor を起動しない。そこではプラグインの mod（hooks/register.ts）が
// matomezu claude-code watch --via mod を立て、出た 1 行ごとに $.prompt.submit でターンを始める。EntrypointEnv は Claude Code の起動のされ方の環境変数
const (
	EntrypointEnv     = "CLAUDE_CODE_ENTRYPOINT"
	cliEntrypoint     = "cli"
	desktopEntrypoint = "claude-desktop"
	// 会社の推論の口など、claude.ai でない所につなぐ設定で動く Desktop
	desktopThirdPartyEntrypoint = "claude-desktop-3p"
)

// onDesktop は、起動のされ方 entrypoint が Claude Desktop の Code タブか
func onDesktop(entrypoint string) bool {
	return entrypoint == desktopEntrypoint || entrypoint == desktopThirdPartyEntrypoint
}

// ModWakes は、起動のされ方 entrypoint の会話を mod の watch で起こすか（Desktop の会話だけ。-p・SDK は起こさず、知らせは呼び出しの結果で渡る）
func ModWakes(entrypoint string) bool {
	return onDesktop(entrypoint)
}

// ModUnneededExit は、mod の watch（matomezu claude-code watch --via mod）が、この会話は mod では起こさないと答える終わりの値。mod は、ほかの終わり方なら立て直す
const ModUnneededExit = 4

// WatchFailedFix は、立て直しても mod の watch が続かないときに、利用者がする操作
const WatchFailedFix = "quit Claude Desktop completely (on Windows, from the system tray too; on macOS, with Cmd+Q), start it again, and open this conversation again."

// AiUi は、起動のされ方 entrypoint から、利用者がその会話と話している AI の UI（join で常駐に添える値）を返す。
// 端末の会話は terminal、Claude Desktop の Code タブは desktop。ほか（-p・SDK など）は分からないので空（添えない）
func AiUi(entrypoint string) string {
	switch {
	case entrypoint == cliEntrypoint:
		return "terminal"
	case onDesktop(entrypoint):
		return "desktop"
	}
	return ""
}

// mod の watch が渡す知らせの上限。mod は watch の 1 行（JSON の文字列にした知らせ 1 つ。--escaped）を 1 つのターンにするので、行は切らず、間も空けない。
// 1 回の知らせの上限は monitor と同じ値にする。そのターンが知らせで始まったかは、常駐が渡した知らせと照らして決める（talked の prompt）
// 知らせは JSON の文字列の 1 行で受け（ModEscaped。改行を含む知らせも 1 つのターンになる）、mod が読み戻す。
// --ack=mod なら、1 行は知らせの番号を添えた JSON で、会話に入ったかを mod が matomezu claude-code watch-ack で返す（付けない古い mod には JSON の文字列の行）
const (
	ModMaxLine   = 0
	ModMaxNotice = MaxNotice
	ModGap       = 0
	ModEscaped   = true
)

// SessionEndsWith は、mcp --session-ends-with の値: セッションと同じだけ生きるプロセス。matomezu が親をたどって当たったプロセス（名前 name は小文字、.exe を除いた物）が
// Claude Code の本体なら、その会話 1 つだけを受け持つので program。確かめられるのはネイティブの版（claude）だけで、npm で入れた版（node）は node で動くほかのプログラムと
// 見分けられないので名乗らない（空）。起動のされ方 entrypoint が Desktop なら名乗らない: Desktop は手の空いた会話の本体を止め、話しかけられると同じ会話を立て直す（--resume）ので、
// 本体の終わりは会話の終わりでない
func SessionEndsWith(name, entrypoint string) string {
	if name == "claude" && !onDesktop(entrypoint) {
		return "program"
	}
	return ""
}

// HooksSendHost は、フックが AI のプログラムのプロセス id を添えるか。Claude Code の本体は会話ごとなので、/clear で変わったセッション id を同じ参加者に結び直すのに使える
const HooksSendHost = true

// Remove は、Claude Code から matomezu のプラグインと、その置き場所の登録を外すコマンド（順に打つ。置き場所のフォルダが消えたあとでも通る）
var Remove = [][]string{
	{"claude", "plugin", "uninstall", "matomezu@matomezu"},
	{"claude", "plugin", "marketplace", "remove", "matomezu"},
}

// HookSetsTitle は、話しかけのフックの答えに会話の題名（sessionTitle）を書くか。Claude Code はそれでセッション名を替える
const HookSetsTitle = true
