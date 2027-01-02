// matomezu の CLI。常駐（serve）を立てる・止める入口。
package main

import (
	"errors"
	"fmt"
	"os"

	"github.com/alecthomas/kong"

	"github.com/umaxyon/matomezu/internal/storage"
)

var version = devVersion

// DefaultPort は、利用者がポートを選んでいない保管庫の常駐が 127.0.0.1 で待つポート。画面 cookie は名前にポートを入れるので、ポートを変えたら matomezu open で渡し直す
const DefaultPort = 7230

// cli はコマンドの表。group は --help の組（helpGroups）、help は一覧に出る短い説明、detail はそのコマンドの --help にだけ足す説明。
// part の付いた組（AI ごとの部品だけが呼ぶ）は、--help の一覧に出さない
type cli struct {
	VersionFlag     kong.VersionFlag   `name:"version" help:"Print the version."`
	Open            openCmd            `cmd:"" group:"start" help:"Open the screen in your browser (starts the server when it is not running)." detail:"The browser gets the server's screen cookie (for a browser that has none)."`
	Start           startCmd           `cmd:"" group:"start" help:"Start the server without opening the screen, and print its URL." detail:"The server runs in the background. When it is running already, only its URL is printed."`
	Stop            stopCmd            `cmd:"" group:"start" help:"Stop the server."`
	Serve           serveCmd           `cmd:"" group:"start" help:"Run the server in this terminal."`
	Plugin          pluginCmd          `cmd:"" group:"ai" help:"Add matomezu to an AI program, turn it on or off, or remove it (install, enable, disable, remove)."`
	PluginPath      pluginPathCmd      `cmd:"" group:"ai" name:"plugin-path" help:"Print the folder of matomezu's plugin for an AI program." detail:"To add the plugin from it with the commands of the AI program (such as claude plugin marketplace add)."`
	Run             runCmd             `cmd:"" group:"ai" help:"Start an AI program (${runnableAIs}) so that matomezu can wake its conversation." detail:"${wrappedAIs} run in matomezu's terminal, so that matomezu can wake their conversations. ${unwrappedAIs} start as they are: opening them with their own commands works the same. Pass the program's own options after its name."`
	Update          updateCmd          `cmd:"" group:"update" help:"Update matomezu and its plugins in your AI programs." detail:"Update matomezu the way it was installed (npm, Volta, pnpm, bun or install.ps1), update the plugins of the AI programs to the same version, and start the server again with the new version."`
	Uninstall       uninstallCmd       `cmd:"" group:"update" help:"Remove matomezu (installed with npm: print the steps)." detail:"Remove matomezu installed with install.ps1 (Windows): the server, the plugins of the AI programs, the PATH entry and matomezu itself. Your books stay. For matomezu installed with npm, print the steps."`
	Version         versionCmd         `cmd:"" group:"update" help:"Print the version."`
	Restore         restoreCmd         `cmd:"" group:"data" help:"List the backups of your books and settings, or restore one." detail:"Give the number of a backup to restore it. It shows when the backup was taken and asks first: then the server is stopped and started again, and the data before it is kept as a backup."`
	DB              dbCmd              `cmd:"" group:"data" name:"db" help:"Choose the database that keeps your data." detail:"Write it in database.json in the vault folder as {\"url\": \"...\"}: sqlite:///<absolute path of a file> or postgres://<user>@<host>:<port>/<database> (without database.json, the data.db in the vault folder). On Windows, if the vault folder or the SQLite file is in a folder outside your user folder, other users of this machine may be able to read it (and the password in database.json): use a folder only you can open. To keep several people's data in one PostgreSQL database, give each their own schema: postgres://<user>@<host>:<port>/<database>?search_path=<schema>. For PostgreSQL, make the tables with matomezu db init first. Start the server again to use it. Through pgbouncer, use its session mode (its transaction mode loses the search_path and the lock that keeps one server on a schema)."`
	Use             useCmd             `cmd:"" group:"data" help:"Use the server of the other OS of this machine (Windows and WSL)." detail:"No server is started on this OS then."`
	InstallPlugin   installPluginCmd   `cmd:"" group:"added" name:"install-plugin" help:"Install a plugin from a folder, a zip, npm or a URL." detail:"The server copies it into the vault and adds it turned off (turn it on in the screen's settings)."`
	ListPlugins     listPluginsCmd     `cmd:"" group:"added" name:"list-plugins" help:"List the installed plugins." detail:"With their versions and whether they are on, to fix a screen that a plugin broke."`
	DisablePlugin   disablePluginCmd   `cmd:"" group:"added" name:"disable-plugin" help:"Turn a plugin off." detail:"Give its id. The plugin and its annotations are kept (turn it on again in the screen's settings)."`
	UninstallPlugin uninstallPluginCmd `cmd:"" group:"added" name:"uninstall-plugin" help:"Uninstall a plugin." detail:"Give the id of a plugin installed with install-plugin. Its annotations and the books it published are deleted. Only you can run it, in a terminal: it asks first."`
	ResetUiMapping  resetUiMappingCmd  `cmd:"" group:"added" name:"reset-ui-mapping" help:"Put the screen's parts back to the default arrangement." detail:"The parts you moved or hid are put back."`
	NewPlugin       newPluginCmd       `cmd:"" group:"added" name:"new-plugin" help:"Make a project folder for a new plugin." detail:"It has the types, a small example and a test."`
	PackPlugin      packPluginCmd      `cmd:"" group:"added" name:"pack-plugin" help:"Pack a plugin into a zip to give to others." detail:"Its libraries are bundled in, and it installs as it is."`
	MCP             mcpCmd             `cmd:"" group:"connect" name:"mcp" help:"Serve the MCP tools for an AI." detail:"On stdin and stdout. Starts the server unless it is running."`
	Watch           watchCmd           `cmd:"" group:"connect" help:"Print a line for each thing that should wake the AI." detail:"Print one line for each thing the user did on the screen that should wake AI (such as accepting AI's request to join), for an AI's background monitor. Waits for the server and reconnects; prints nothing else."`
	Annotations     annotationsCmd     `cmd:"" group:"connect" help:"Print the notes and marks that wait for the AI's answer." detail:"Print the annotations (such as the user's notes and marks) that wait for AI's answer, and AI's changes the user undid before seeing them, for an AI's hook. Prints nothing when there are none or the server is not running."`
	Talked          talkedCmd          `cmd:"" group:"connect" help:"Tell the server the user talked to the AI." detail:"Tell the server the user talked to AI, for an AI's hook that passes the hook's JSON on stdin (the notes AI has read start their expiry; the session is tied to the participant who joined from it, and a participant who just joined is welcomed in the hook's JSON). Prints --context when there is nothing else to say, and does nothing when the server is not running."`
	Model           modelCmd           `cmd:"" group:"connect" help:"Tell the server the AI's model." detail:"Tell the server the model of AI's session, for an AI's hook (SessionStart or PostModelSwitch) that passes the hook's JSON on stdin (model or to_model). Does nothing when the JSON has no model or the server is not running."`
	ClaudeCode      claudeCodeCmd      `cmd:"" name:"claude-code" part:"" help:"Commands that matomezu's Claude Code plugin runs (its MCP, hooks and monitor)."`
	Codex           codexCmd           `cmd:"" part:"" help:"Commands that matomezu's Codex plugin runs (its MCP, hooks, and the command that hands wake notices to a Codex conversation)."`
	Opencode        opencodeCmd        `cmd:"" part:"" help:"Commands that matomezu's opencode plugin runs (its MCP, hooks and watch, and the command that hands wake notices to an opencode conversation)."`
	Antigravity     antigravityCmd     `cmd:"" part:"" help:"Commands that matomezu's Antigravity plugin runs (its MCP and hooks)."`
	Muse            museCmd            `cmd:"" part:"" help:"Commands for the Muse Code plugin."`
	Grok            grokCmd            `cmd:"" part:"" help:"Commands that matomezu's Grok Build plugin runs (its MCP and hooks)."`
	InstallApp      installAppCmd      `cmd:"" name:"install-app" hidden:"" help:"Put the matomezu of this unpacked package in its folder and add the folder to your PATH (install.ps1 and matomezu update run this)."`
	WSLProxy        wslProxyCmd        `cmd:"" name:"wsl-proxy" hidden:"" help:"On Windows: for the server of WSL that started this, read and write the Windows firewall rules, and while asked, forward the entrance for other hosts to it and announce it with mDNS (the server of WSL with NAT networking starts it on stdin and stdout, and it ends when stdin closes)."`
}

type versionCmd struct{}

func main() {
	if len(os.Args) == 1 {
		fmt.Print(shortUsage(typedName))
		return
	}
	parser := kong.Must(&cli{}, cliOptions()...)
	args, call := partArgs(parser.Model, os.Args[1:])
	ctx, err := parser.Parse(endRunFlags(args))
	if err != nil && call.program != "" {
		os.Exit(partFailed(call, os.Args[1:], err, stdinHook, os.Stdout, os.Stderr))
	}
	parser.FatalIfErrorf(err)
	if err := ctx.Run(call); err != nil {
		fmt.Fprintln(os.Stderr, "error:", errorText(err))
		os.Exit(1)
	}
}

// errorText は、コマンドの誤り err を利用者に見せる文。常駐を裏で起動したコマンドは、常駐の最後の 1 行だけを見せる（lastLogLine）ので、直し方は同じ行に足す
func errorText(err error) string {
	if errors.Is(err, storage.ErrNewerData) {
		return err.Error() + ". To open it, run: matomezu update"
	}
	return err.Error()
}

func (versionCmd) Run() error {
	fmt.Println(version)
	return nil
}
