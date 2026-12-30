// Package program は、opencode のプラグイン（npm のパッケージ matomezu-opencode）の入れ方・外し方と、プラグインが matomezu を起動するときの、
// opencode の事情（matomezu opencode の中身のうち、opencode に依る所）。
package program

import (
	"os"
	"path/filepath"
	"strings"
)

// Package は、opencode のプラグインの npm のパッケージの名前（opencode plugin add で入れる）
const Package = "matomezu-opencode"

// TipPersonalInstructions は、opencode が、自分用の AGENTS.md が無いと Claude Code 用の個人の指示（~/.claude/CLAUDE.md）も、使っているモデルに送る事を、
// 部品を入れる利用者に知らせる Tips の名前（文は画面の「AI を参加させる」が持つ）
const TipPersonalInstructions = "opencode-personal-instructions"

// PluginRootEnv は、プラグインが matomezu を動かすときに入れる、プラグインのフォルダの環境変数（その package.json の版が、プラグインの版）
const PluginRootEnv = "MATOMEZU_OPENCODE_PLUGIN_ROOT"

// ClearEnv は、プラグインが会話のクリアを受け取れると見張りに伝える環境変数。
const ClearEnv = "MATOMEZU_OPENCODE_CLEAR"

// ClearableEnv は、プラグインが、クリアできる会話の集まりを見張りの標準入力に送ると伝える環境変数。
const ClearableEnv = "MATOMEZU_OPENCODE_CLEARABLE"

// WatchEndedEnv は、前の見張りが終わった訳を、プラグインが次の見張りに伝える環境変数。
const WatchEndedEnv = "MATOMEZU_OPENCODE_WATCH_ENDED"

// MetaSession は、opencode が MCP のツールの呼び出しの _meta に添えるセッション id の置き場所（matomezu mcp --meta-session の値。JSON Pointer）
var MetaSession = []string{"/ai.opencode~1sessionID"}

// DeliverArgs は、起こす知らせを opencode の会話に渡すコマンドの、matomezu の実行ファイルに続く引数（matomezu opencode watch が渡す）
var DeliverArgs = []string{"opencode", "deliver"}

// RestartFix は、opencode のサーバーを立て直すために利用者がする操作（プラグインはサーバーの中で動き、見張りもそこから起こすので、画面を開き直しても替わらない）
const RestartFix = "run `opencode service restart` in a terminal (closing and opening opencode's screen is not enough; a reply in progress is interrupted, and goes on after the restart)."

// Remove は、opencode から matomezu のプラグインを外すコマンド
var Remove = [][]string{
	{"opencode", "plugin", "remove", Package},
}

// Add は、opencode に matomezu のプラグインの版 version（空なら最新）を入れるコマンド（入っている物は、その版に替わる）
func Add(version string) []string {
	name := Package
	if version != "" {
		name += "@" + version
	}
	return []string{"opencode", "plugin", "add", name}
}

// Installed は、opencode の利用者の設定（XDG_CONFIG_HOME か ~/.config の opencode/opencode.json か .jsonc）に matomezu のプラグインがあるか
func Installed() bool {
	dir := os.Getenv("XDG_CONFIG_HOME")
	if dir == "" {
		h, err := os.UserHomeDir()
		if err != nil {
			return false
		}
		dir = filepath.Join(h, ".config")
	}
	for _, name := range []string{"opencode.json", "opencode.jsonc"} {
		if b, err := os.ReadFile(filepath.Join(dir, "opencode", name)); err == nil && strings.Contains(string(b), Package) {
			return true
		}
	}
	return false
}
