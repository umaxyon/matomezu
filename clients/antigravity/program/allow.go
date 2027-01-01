package program

import (
	"path/filepath"
	"strings"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// matomezu plugin install antigravity が、利用者に訊いてから Antigravity の設定に書く、matomezu の MCP 公開ツールを呼ぶ許可。プラグインを外すときに消す

// ServerName は、Antigravity が付けるプラグインの MCP のサーバー名（プラグインの名前と、mcp_config.json のサーバーの名前を _ でつないだ物）
const ServerName = PluginName + "_matomezu"

// allowPrefix は、matomezu のプラグインの MCP 公開ツールを呼ぶ許可の項目の頭
const allowPrefix = "mcp(" + ServerName + "/"

// AllowAsk は、許可を書いてよいかを訊く文（端末のときだけ）
const AllowAsk = "Antigravity (the CLI and the desktop app) asks before each call of a matomezu tool. Let it call matomezu's tools without asking (this adds them to the allowed tools in %s)? [Y/n] "

// AllowedText は、許可を書いたこと
const AllowedText = "Antigravity calls matomezu's tools without asking now."

// AllowFixText は、書かなかったときの直し方
const AllowFixText = "Antigravity asks before each call of a matomezu tool: choose \"always allow\" there, or run matomezu plugin install antigravity again in a terminal."

// AllowsRemovedText は、許可を消したこと（消した設定のパスを入れる）
const AllowsRemovedText = "removed the permission to call matomezu's tools without asking from %s"

// AllowsStayText は、許可を消せなかったこと（設定のパスと誤りを入れる）
const AllowsStayText = "could not remove the permission to call matomezu's tools from %s (%v). Delete the lines that start with " + allowPrefix + " there yourself."

// AllowFile は、ツールを呼ぶ許可の並び allow を持つ Antigravity の設定のファイル
type AllowFile struct{ agentio.JSONList }

func allowFile(path string, holder ...string) AllowFile {
	return AllowFile{agentio.JSONList{Path: path, Keys: append(holder, "allow")}}
}

// SharedAllows は、dir（利用者のホーム）の、CLI とデスクトップ版が共に読む設定。アプリも書く
func SharedAllows(dir string) AllowFile {
	return allowFile(Files{Home: dir}.config(), "userSettings", "globalPermissionGrants")
}

// CLIAllows は、dir（利用者のホーム）の、CLI だけが読む設定。matomezu はここに許可を書かず、あれば消す
func CLIAllows(dir string) AllowFile {
	return allowFile(filepath.Join(dir, ".gemini", "antigravity-cli", "settings.json"), "permissions")
}

// Allows は、MCP 公開ツール tools を呼ぶ許可の項目
func Allows(tools []string) []string {
	allows := make([]string, 0, len(tools))
	for _, t := range tools {
		allows = append(allows, allowPrefix+t+")")
	}
	return allows
}

// Remove は、matomezu のプラグインの MCP 公開ツールを呼ぶ許可だけを消し、消したかを返す（無ければ書かない。読めないか知らない形なら、書かずに誤り）
func (f AllowFile) Remove() (bool, error) {
	return f.JSONList.Remove(func(entry string) bool { return strings.HasPrefix(entry, allowPrefix) })
}
