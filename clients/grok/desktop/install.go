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

// AllowTools は、プラグイン名を含む MCP サーバー名で全ツールを許可する指定。
const AllowTools = "plugin-matomezu-matomezu-app:*"

// AllowText は、許可を利用者が画面で足す、導入後の手順
func AllowText() string { return allowText(WakeProven()) }

// allowText は、アプリに頼んで会話を起こせる OS（wakes）なら、WatchCommand の許可を、AI が頼んだときだけの手順にする
func allowText(wakes bool) string {
	steps := "1. To receive notices, add this to Command Allowlist, then start a new conversation and join:\n   " + WatchCommand + "\n" +
		"2. " + allowToolsText + allowPersistText
	last := "Then send a message in each joined conversation: matomezu notices do not arrive there until you do."
	if wakes {
		steps = "1. " + allowToolsText + "   " + allowPersistText +
			"2. Only if the AI asks to run the command below to receive notices, add it to Command Allowlist:\n   " + WatchCommand + "\n"
		last = openJoinedText
	}
	return "Open Settings > Agents in Grok Build. You can keep Auto-Review on.\n" + steps + allowNotesText + last
}

const openJoinedText = "Then open each joined conversation: matomezu notices arrive once it is open. If they do not, send a message in it."

// AllowedNextText は、全部のツールの許可があるときの、導入後の手順
const AllowedNextText = "Only if the AI asks to run the command below to receive notices, add it to Command Allowlist in Settings > Agents:\n   " + WatchCommand + "\n" + openJoinedText

const allowToolsText = "Optional: to reduce Run prompts, add one entry to MCP Allowlist.\n" +
	"   For replies and other messages only:\n" +
	"   plugin-matomezu-matomezu-app:send_message\n" +
	"   For all matomezu tools, including changes to records:\n" +
	"   " + AllowTools + "\n"

const allowPersistText = "If prompts persist, try the same entry without the plugin-matomezu- prefix.\n"

const allowNotesText = "If permissions.json already defines terminalAllowlist or mcpAllowlist, add the entry to that list there. " +
	"Creating a list in the file disables the corresponding list in Settings.\n" +
	"If a changed setting or a Grok Build update does not take effect, quit Grok Build and open it again (if it asks about running terminals, choose to quit). "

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
