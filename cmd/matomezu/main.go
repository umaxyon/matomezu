// matomezu の CLI。常駐（serve）を立てる・止める入口。
package main

import (
	"fmt"
	"os"

	"github.com/alecthomas/kong"
)

var version = devVersion

// DefaultPort は、利用者がポートを選んでいない保管庫の常駐が 127.0.0.1 で待つポート。画面 cookie は名前にポートを入れるので、ポートを変えたら matomezu open で渡し直す
const DefaultPort = 7230

type cli struct {
	VersionFlag     kong.VersionFlag   `name:"version" help:"Print the version."`
	Serve           serveCmd           `cmd:"" help:"Run the server in the foreground."`
	Start           startCmd           `cmd:"" help:"Start the server in the background unless it is running, and print its URL."`
	Stop            stopCmd            `cmd:"" help:"Stop the background server."`
	Open            openCmd            `cmd:"" help:"Open the screen in your browser and give it the server's screen cookie (for a browser that has none). Nothing is printed."`
	MCP             mcpCmd             `cmd:"" name:"mcp" help:"Serve the MCP tools for an AI on stdin and stdout (starts the server unless it is running)."`
	Annotations     annotationsCmd     `cmd:"" help:"Print the annotations (such as the user's notes and marks) that wait for AI's answer, and AI's changes the user undid before seeing them, for an AI's hook. Prints nothing when there are none or the server is not running."`
	Talked          talkedCmd          `cmd:"" help:"Tell the server the user talked to AI, for an AI's hook that passes the hook's JSON on stdin (the notes AI has read start their expiry; the session is tied to the participant who joined from it, and a participant who just joined is welcomed in the hook's JSON). Prints --context when there is nothing else to say, and does nothing when the server is not running."`
	Watch           watchCmd           `cmd:"" help:"Print one line for each thing the user did on the screen that should wake AI (such as accepting AI's request to join), for an AI's background monitor. Waits for the server and reconnects; prints nothing else."`
	Model           modelCmd           `cmd:"" help:"Tell the server the model of AI's session, for an AI's hook (SessionStart or PostModelSwitch) that passes the hook's JSON on stdin (model or to_model). Does nothing when the JSON has no model or the server is not running."`
	ClaudeCode      claudeCodeCmd      `cmd:"" name:"claude-code" part:"" help:"Commands that matomezu's Claude Code plugin runs (its MCP, hooks and monitor)."`
	Run             runCmd             `cmd:"" help:"Start an AI program (codex) in matomezu's terminal, so that matomezu can wake its conversation even without the shared background server. Pass the program's own options after its name. Not available on Windows."`
	Codex           codexCmd           `cmd:"" part:"" help:"Commands that matomezu's Codex plugin runs (its MCP, hooks, and the command that hands wake notices to a Codex conversation)."`
	Opencode        opencodeCmd        `cmd:"" part:"" help:"Commands that matomezu's opencode plugin runs (its MCP, hooks and watch, and the command that hands wake notices to an opencode conversation)."`
	Antigravity     antigravityCmd     `cmd:"" part:"" help:"Commands that matomezu's Antigravity plugin runs (its MCP and hooks)."`
	PluginPath      pluginPathCmd      `cmd:"" name:"plugin-path" help:"Print the folder of matomezu's plugin for an AI program, to add it from (such as claude plugin marketplace add)."`
	Plugin          pluginCmd          `cmd:"" help:"Manage matomezu plugins for AI clients."`
	NewPlugin       newPluginCmd       `cmd:"" name:"new-plugin" help:"Write a new developer project of a matomezu plugin (types, a small example and a test) into a folder."`
	InstallPlugin   installPluginCmd   `cmd:"" name:"install-plugin" help:"Install a matomezu plugin from its developer project folder: the server copies it into the vault and adds it turned off (turn it on in the screen's settings)."`
	UninstallPlugin uninstallPluginCmd `cmd:"" name:"uninstall-plugin" help:"Uninstall a matomezu plugin installed with install-plugin, by its id."`
	ListPlugins     listPluginsCmd     `cmd:"" name:"list-plugins" help:"List the installed matomezu plugins with their versions and whether they are on, to fix a screen that a plugin broke."`
	DisablePlugin   disablePluginCmd   `cmd:"" name:"disable-plugin" help:"Turn an installed matomezu plugin off, by its id, keeping it and its annotations (turn it on again in the screen's settings)."`
	ResetUiMapping  resetUiMappingCmd  `cmd:"" name:"reset-ui-mapping" help:"Put the screen's parts back to the default arrangement: the parts you moved or hid are put back."`
	PackPlugin      packPluginCmd      `cmd:"" name:"pack-plugin" help:"Pack the developer project of a matomezu plugin into a zip to give to others: its libraries are bundled in, and it installs as it is."`
	Use             useCmd             `cmd:"" help:"Use the matomezu server of the other OS of this machine (Windows and WSL) instead of starting one here."`
	Restore         restoreCmd         `cmd:"" help:"List the backups of your books and settings, or restore one by its number (the server is stopped and started again, and the data before it is kept as a backup)."`
	DB              dbCmd              `cmd:"" name:"db" help:"Choose the database the server keeps its data in. Write it in database.json in the vault folder as {\"url\": \"...\"}: sqlite:///<absolute path of a file> or postgres://<user>@<host>:<port>/<database> (without database.json, the data.db in the vault folder). To keep several people's data in one PostgreSQL database, give each their own schema: postgres://<user>@<host>:<port>/<database>?search_path=<schema>. For PostgreSQL, make the tables with matomezu db init first. Start the server again to use it. Through pgbouncer, use its session mode (its transaction mode loses the search_path and the lock that keeps one server on a schema)."`
	Update          updateCmd          `cmd:"" help:"Update matomezu the way it was installed (npm, Volta, pnpm, bun or install.ps1), update the plugins of the AI programs to the same version, and start the server again with the new version."`
	Uninstall       uninstallCmd       `cmd:"" help:"Remove matomezu installed with install.ps1 (Windows): the server, the plugins of the AI programs, the PATH entry and matomezu itself. Your books stay. For matomezu installed with npm, print the steps."`
	InstallApp      installAppCmd      `cmd:"" name:"install-app" hidden:"" help:"Put the matomezu of this unpacked package in its folder and add the folder to your PATH (install.ps1 and matomezu update run this)."`
	Version         versionCmd         `cmd:"" help:"Print the version."`
	WSLProxy        wslProxyCmd        `cmd:"" name:"wsl-proxy" hidden:"" help:"On Windows: for the server of WSL that started this, read and write the Windows firewall rules, and while asked, forward the entrance for other hosts to it and announce it with mDNS (the server of WSL with NAT networking starts it on stdin and stdout, and it ends when stdin closes)."`
}

type versionCmd struct{}

func main() {
	parser := kong.Must(&cli{}, cliOptions()...)
	args, call := partArgs(parser.Model, os.Args[1:])
	ctx, err := parser.Parse(args)
	if err != nil && call.program != "" {
		os.Exit(partFailed(call, os.Args[1:], err, stdinHook, os.Stdout, os.Stderr))
	}
	parser.FatalIfErrorf(err)
	if err := ctx.Run(call); err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
}

// cliOptions は CLI の名前・説明と、--version が出す版
func cliOptions() []kong.Option {
	return []kong.Option{kong.Name("matomezu"), kong.Description("Diagrams you and your AI read and edit together."), kong.Vars{"version": version}}
}

func (versionCmd) Run() error {
	fmt.Println(version)
	return nil
}
