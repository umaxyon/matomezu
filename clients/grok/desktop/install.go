package desktop

import (
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
)

//go:embed all:plugin
var pluginFiles embed.FS

// askInstall は、初めてアプリに入れる前に利用者に訊く文（%s は、行を足すフックのファイルと、プラグインを置くフォルダ）
const askInstall = "The Grok Build app was found. matomezu will add its hooks to %s (other hooks stay) and its MCP server to %s. The Cursor editor reads these too, so they may also run there. They run with your permissions. Install them? [Y/n] "

// AskInstall は、初めて a に入れる前に利用者に訊く文
func (a App) AskInstall() string { return fmt.Sprintf(askInstall, a.HooksPath(), a.pluginDir()) }

// AllowTools は、Mac と Windows の Grok Build で確かめた MCP サーバーの名前に付ける全ツールの許可。
// mcp.json の名前で照合する環境もあるので、確認が続くときだけそちらも案内する
const AllowTools = "plugin-matomezu-matomezu-app:*"

// AllowText は、アプリが matomezu の呼び出しを止めないように、利用者がアプリの許可リストに足す物。
// matomezu は書かない: 書ける所（~/.cursor/permissions.json）に書くと、利用者がアプリの画面で決めた許可リストが使われなくなる
const AllowText = "The app may stop to ask before matomezu's calls; while it asks, a notice cannot wake the conversation. " +
	"To make it ask less, open Settings > Agents in the app and add these to its allowlists:\n" +
	"  commands:  " + WatchCommand + "\n" +
	"  MCP tools: " + AllowTools + "\n" +
	"If the app still asks about matomezu MCP tools, also add matomezu-app:* to the MCP allowlist.\n" +
	"If ~/.cursor/permissions.json has terminalAllowlist or mcpAllowlist, add the line there instead: the app does not use its own list of that kind then."

// App は、利用者のホームフォルダ Home に入った Grok Build のアプリ
type App struct{ Home string }

func (a App) hooks() HooksFile { return UserHooks(a.Home) }

// HooksPath は、matomezu が行を足すフックのファイル
func (a App) HooksPath() string { return a.hooks().Path }

// pluginDir は、アプリが読む、利用者のプラグインの置き場の matomezu のフォルダ
func (a App) pluginDir() string {
	return filepath.Join(a.Home, ".cursor", "plugins", "local", "matomezu")
}

// Exists は、アプリを使ったことがあるか（アプリだけが作るフォルダを見る）
func (a App) Exists() bool {
	info, err := os.Stat(appDir(a.Home))
	return err == nil && info.IsDir()
}

// Installed は、matomezu がアプリに入れた物がどれか残っているか
func (a App) Installed() bool {
	_, err := os.Stat(a.pluginDir())
	return err == nil || a.hooks().Installed()
}

// Install は、フックの行とプラグインのフォルダを、この matomezu が配る形にする（フックのファイルが読めなければ、何も置かずに失敗する）
func (a App) Install() error {
	if _, err := a.hooks().Add(); err != nil {
		return fmt.Errorf("%s was left as it is: %w", a.HooksPath(), err)
	}
	if err := os.RemoveAll(a.pluginDir()); err != nil {
		return err
	}
	return fs.WalkDir(pluginFiles, "plugin", func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel("plugin", filepath.FromSlash(path))
		if err != nil {
			return err
		}
		to := filepath.Join(a.pluginDir(), rel)
		if d.IsDir() {
			return os.MkdirAll(to, 0o755)
		}
		data, err := pluginFiles.ReadFile(path)
		if err != nil {
			return err
		}
		return os.WriteFile(to, data, 0o644)
	})
}

// Remove は、フックの matomezu の行とプラグインのフォルダを消し、消した物があったかを返す
func (a App) Remove() (bool, error) {
	was := a.Installed()
	_, err := a.hooks().Remove()
	if err != nil {
		err = fmt.Errorf("%s was left as it is: %w", a.HooksPath(), err)
	}
	return was, errors.Join(err, os.RemoveAll(a.pluginDir()))
}
