package main

// matomezu が部品を配る AI のプログラムの表（clients/<AI の名前> と同じ名前）。AI の名前を受けるコマンド（plugin・plugin-path・plugin remove・update・run）と、
// 部品の食い違いの知らせと、AI のプログラムを探す所は、この表を見る。AI ごとの事情は clients/<AI の名前> と cmd/matomezu の clients_<AI の名前>.go が持ち、表はそれを並べるだけ

import (
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"

	agyprogram "github.com/umaxyon/matomezu/clients/antigravity/program"
	claudeprogram "github.com/umaxyon/matomezu/clients/claude-code/program"
	codexprogram "github.com/umaxyon/matomezu/clients/codex/program"
	grokprogram "github.com/umaxyon/matomezu/clients/grok/program"
	museprogram "github.com/umaxyon/matomezu/clients/muse/program"
	opencodeprogram "github.com/umaxyon/matomezu/clients/opencode/program"
)

// aiClient は、部品を配る AI のプログラム 1 つ
type aiClient struct {
	name    string     // 部品の組の名前（clients/<AI の名前>・matomezu <AI の名前>）
	aliases []string   // コマンドの引数で、name の代わりに受ける名前（AI のプログラムのコマンドの名前など）
	typed   string     // 利用者に見せる、matomezu plugin install に打つ名前
	title   string     // 利用者に見せる AI のプログラムの名前
	remove  [][]string // プラグインを外すコマンド（並びは打つ順。最初の語が AI のプログラムのコマンド）
	// afterRemove は、プラグインを外したあとに、入れたときに利用者の設定へ書いた物を消し、利用者に伝える文を返す（nil なら何もしない）
	afterRemove func() []string
	// packageFolder は、npm の matomezu のパッケージの中のプラグインのフォルダ（matomezu plugin-path が答える。AI のプログラムが npm から入れるなら空）
	packageFolder string
	// pluginRootEnvs・partManifest は、部品の行に渡る部品の場所の環境変数（AI のプログラムか部品が入れる）と、その下の、部品の版を書いたファイル（部品の版を読む。読めなければ空）
	pluginRootEnvs []string
	partManifest   string
	// partVersionByContents は、部品の版が中身から決まり、matomezu の版と比べられないか（部品のほうが新しいかを、版では見ない）
	partVersionByContents bool
	// splitAnswer は、部品のフックが答えを talked --format split の形で読むか（偽なら Claude Code のフックの形）
	splitAnswer bool
	// hookFailed は、部品の行を読めなかったフックの答えを、その AI のプログラムの形で書く物（原因の部品と直し方 text を渡す。nil なら splitAnswer の形）
	hookFailed func(out io.Writer, text string)
	// plugin は、matomezu plugin install・enable・disable と update が扱う、同梱のプラグイン（AI のプログラムが npm から入れるなら nil）
	plugin func() aiPlugin
	// parts は、同梱のプラグインでなく、AI のプログラムの設定に npm のパッケージを書いて部品を入れる物（uninstall と update が扱う。plugin と一緒には持たない）
	parts *configParts
	// app は、plugin とは別に部品を入れるデスクトップアプリ（無ければ nil）
	app func() *aiApp
	// process は、プロセスの id と名前から、この AI のプログラムかを見る物（nil なら、名前がコマンドの名前と同じか）
	process func(pid, name string) bool
	// nodeHost は、フックと MCP を、自分の立てた裏方の node の下で動かすか
	nodeHost bool
	// desktop は、コマンドが PATH に無いときに使う、デスクトップアプリが置いた CLI（無ければ nil）
	desktop *desktopCLI
	// run は、matomezu run での起動の仕方（matomezu run で起動しないなら nil）
	run *aiRun
	// reloadsItself は、開いている会話が次のターンのあとで、更新した部品を自分で読み直すか（update の文に書く）
	reloadsItself bool
	// asksHookTrust は、部品を入れたあとの初めの会話で、フックの承認を利用者に聞くか（画面の「AI を参加させる」が書き添える）
	asksHookTrust bool
	// trustTip は、更新で止まったフックを承認する、端末のほかの所の名前（画面が、名前ごとの文を出す。無ければ空）
	trustTip string
	// tips は、部品を入れる利用者に知らせておく事の名前（画面の「AI を参加させる」が、名前ごとの文を Tips に出す。server.AIProgram の Tips）
	tips []string
	// later は、まだ対応を始めていないか。見つけても、名前を付けない install と update では入れず、案内にも出さない
	later bool
}

// command は、AI のプログラムのコマンドの名前（プラグインを外すコマンドの最初の語）
func (c aiClient) command() string { return c.remove[0][0] }

// removeCommands は、いま入っているプラグインを外すコマンド（並びは打つ順）
func (c aiClient) removeCommands() [][]string {
	if c.parts != nil {
		return c.parts.remove()
	}
	return c.remove
}

// isProcess は、名前 name のプロセス pid が、この AI のプログラムか
func (c aiClient) isProcess(pid int, name string) bool {
	if c.process != nil {
		return c.process(strconv.Itoa(pid), name)
	}
	return procName(name) == c.command()
}

// configParts は、AI のプログラムの設定に書いて入れる部品: 入っているか（installed。開けないファイルは数えない）、開けない設定のファイルがあるか（unopened）、部品の行がある（か、読めずに確かめられない）設定のファイル（files）、版 version（空なら最新）の部品を入れるコマンド（add）、
// 設定の行に合わせて部品を外すコマンド（remove）。コマンドの最初の語は AI のプログラムのコマンド
type configParts struct {
	installed func() bool
	unopened  func() bool
	files     func() []string
	add       func(version string) []string
	remove    func() [][]string
}

// sight は、コマンド command の AI のプログラムと、部品の様子
func (p configParts) sight(find func(string) (string, error), command string) (partSight, error) {
	if _, err := find(command); err != nil {
		return sightNoAI, nil
	}
	switch {
	case p.installed():
		return sightIn, nil
	case p.unopened():
		return sightUnread, errors.New("its settings could not be opened")
	}
	return sightMissing, nil
}

// put は、AI のプログラム c に、動いているこの本体と同じ版の部品を入れる（開発の版なら最新）。npm から取るので、時間を限らない
func (p configParts) put(c aiClient) error {
	executable, err := findProgram(c.command())
	if err != nil {
		return err
	}
	to := version
	if to == devVersion {
		to = ""
	}
	cmd := exec.Command(executable, p.add(to)[1:]...)
	cmd.Stdout, cmd.Stderr = os.Stderr, os.Stderr
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("%s: %w", strings.Join(p.add(to), " "), err)
	}
	if !p.installed() {
		return fmt.Errorf("%s did not add the matomezu plugin to its settings", c.title)
	}
	fmt.Printf("%s: matomezu plugin is installed. Open a new session to load it.\n", c.title)
	if fromDesktop(c.command(), executable) {
		fmt.Println(c.desktop.restart)
	}
	return nil
}

// desktopCLI は、デスクトップアプリが置いた CLI: アプリの利用者に見せる名前（appTitle）、置き場（roots）、置き場から一番新しい物を探す（find）、プラグインを入れたあと利用者に伝える文（restart）
type desktopCLI struct {
	appTitle string
	roots    func() []string
	find     func(roots []string) (string, error)
	restart  string
}

// aiClients は、部品を配る AI のプログラム（並びはプラグインを外す順と、全部を扱うときの順）
var aiClients = []aiClient{
	{
		name: "claude-code", aliases: []string{"claude"}, typed: "claude", title: "Claude Code", remove: claudeprogram.Remove, run: &aiRun{command: asTyped("claude")}, desktop: claudeDesktop, reloadsItself: true,
		packageFolder: claudeprogram.PackageFolder, pluginRootEnvs: []string{claudeprogram.PluginRootEnv}, partManifest: filepath.Join(claudeprogram.ManifestDir, "plugin.json"),
		plugin: func() aiPlugin {
			return aiPlugin{
				name: "claude-code", program: "claude", manifest: claudeprogram.ManifestDir,
				list: claudeprogram.ListPlugins, listMarketplaces: claudeprogram.ListMarketplaces,
				install: claudeprogram.InstallPlugin, update: claudeprogram.UpdatePlugin,
				status: claudeprogram.PluginStatus, marketplacePath: claudeprogram.MarketplacePath,
				setEnabled: func(executable string, enabled bool) error {
					return runPluginCommand(executable, claudeprogram.SetEnabledArgs(enabled)...)
				},
			}
		},
	},
	{
		name: codexprogram.Name, typed: "codex", title: "Codex", remove: codexprogram.Remove, run: codexRun, desktop: codexDesktop, asksHookTrust: true, trustTip: codexprogram.TrustTip,
		packageFolder: codexprogram.PackageFolder, pluginRootEnvs: codexprogram.PluginRootEnvs, partManifest: filepath.Join(codexprogram.ManifestDir, "plugin.json"), partVersionByContents: true,
		plugin: func() aiPlugin {
			return aiPlugin{
				name: codexprogram.Name, program: "codex", manifest: codexprogram.ManifestDir,
				list: codexprogram.ListPlugins, listMarketplaces: codexprogram.ListMarketplaces,
				install: codexprogram.InstallPlugin, update: codexprogram.InstallPlugin,
				status: codexprogram.PluginStatus, marketplacePath: codexprogram.MarketplacePath,
				setEnabled: func(executable string, enabled bool) error {
					return codexprogram.SetPluginEnabled(executable, enabled, os.Stderr)
				},
				trust: func(executable, bundle string, updating bool) string {
					return codexTrustHooks(codexSettingsRequest(executable), askYes, bundle, updating)
				},
				hooksStopped: func(executable string) (stopped, known bool) {
					return codexHooksChanged(codexSettingsRequest(executable))
				},
				installNote: func(executable string) string { return codexAllowTools(codexSettingsRequest(executable), askYes) },
			}
		},
	},
	{name: "opencode", typed: "opencode", title: "opencode", desktop: opencodeDesktop, remove: opencodeprogram.Remove, run: &aiRun{command: asTyped("opencode")}, splitAnswer: true,
		pluginRootEnvs: []string{opencodeprogram.PluginRootEnv}, partManifest: "package.json", tips: []string{opencodeprogram.TipPersonalInstructions},
		parts: &configParts{installed: opencodeprogram.Installed, unopened: opencodeprogram.Unopened, files: opencodeprogram.Files, add: opencodeprogram.Add, remove: opencodeprogram.RemoveListed}},
	{
		name: "antigravity", aliases: []string{"agy"}, typed: "antigravity", title: "Antigravity", remove: agyprogram.Remove, afterRemove: antigravityAfterRemove, hookFailed: antigravityPartFailed, run: antigravityRun,
		packageFolder: agyprogram.PackageFolder, pluginRootEnvs: agyprogram.PluginRootEnvs, partManifest: filepath.Join(agyprogram.ManifestDir, "plugin.json"),
		plugin: func() aiPlugin {
			return aiPlugin{
				name: "antigravity", program: "agy", manifest: agyprogram.ManifestDir,
				list: agyprogram.ListPlugins, installFolder: agyprogram.InstallPlugin, installNote: func(string) string { return antigravityAfterInstall() },
				status: agyprogram.PluginStatus, files: antigravityFiles(),
				setEnabled: func(executable string, enabled bool) error {
					return runPluginCommand(executable, agyprogram.SetEnabledArgs(enabled)...)
				},
			}
		},
	},
	{
		name: "grok", typed: "grok", title: grokprogram.Title, remove: grokprogram.Remove, hookFailed: grokPartFailed, process: grokProcess, nodeHost: true, run: grokRun,
		app: grokApp, afterRemove: func() []string { return grokApp().afterRemove(askYes) },
		packageFolder: grokprogram.PackageFolder, pluginRootEnvs: grokprogram.PluginRootEnvs, partManifest: "plugin.json",
		plugin: func() aiPlugin {
			return aiPlugin{
				name: "grok", program: "grok", list: grokprogram.ListPlugins, installFolder: grokprogram.InstallPlugin, askFirst: grokprogram.AskInstall, replaceFirst: grokprogram.Remove[0][1:], status: grokPluginStatus,
				setEnabled: func(executable string, enabled bool) error {
					return runPluginCommand(executable, grokprogram.SetEnabledArgs(enabled)...)
				},
			}
		},
	},
	{
		name: "muse", typed: "muse", title: museprogram.Title, later: true, remove: museprogram.Remove, afterRemove: museAfterRemove, asksHookTrust: true, run: museRun,
		packageFolder: museprogram.PackageFolder, pluginRootEnvs: []string{"MUSE_PLUGIN_ROOT"}, partManifest: filepath.Join(museprogram.ManifestDir, "plugin.json"),
		plugin: func() aiPlugin {
			return aiPlugin{
				name: "muse", program: "muse", manifest: museprogram.ManifestDir, list: []string{"plugins", "list", "--json"},
				installFolder: museprogram.InstallPlugin, status: museprogram.PluginStatus,
				installNote: museAfterInstall,
				setEnabled: func(executable string, enabled bool) error {
					return runPluginCommand(executable, museprogram.SetEnabledArgs(enabled)...)
				},
			}
		},
	},
}

// aiClientNamed は、名前 name（部品の組の名前か、受ける別名）の AI のプログラム
func aiClientNamed(name string) (aiClient, bool) {
	for _, c := range aiClients {
		if c.name == name {
			return c, true
		}
		for _, a := range c.aliases {
			if a == name {
				return c, true
			}
		}
	}
	return aiClient{}, false
}

// aiClientOfProgram は、コマンドの名前 program の AI のプログラム
func aiClientOfProgram(program string) (aiClient, bool) {
	for _, c := range aiClients {
		if c.command() == program {
			return c, true
		}
	}
	return aiClient{}, false
}

// aiClientNames は、条件 keep に合う AI のプログラムの名前を「a, b or c」の形で並べた物（知らない名前を断る文に書く）
func aiClientNames(keep func(aiClient) bool) string {
	var names []string
	for _, c := range aiClients {
		if keep(c) {
			names = append(names, c.name)
		}
	}
	return joinWords(names, "or")
}

// aiClientArguments は、条件 keep に合う AI のプログラムの、コマンドの引数で受ける名前の全部を、別名を添えて「a (or b), c or d」の形で並べた物（help に書く）
func aiClientArguments(keep func(aiClient) bool) string {
	return joinArguments(keep, func(aiClient) string { return "" })
}

// runnableAIs は、matomezu run が起動する AI のプログラムの名前を、別名と、OS が限られるならその名前を添えて並べた物（help に書く）
func runnableAIs() string {
	return joinArguments(withRun, func(c aiClient) string {
		if c.run.onlyOn == "" {
			return ""
		}
		return " (on " + c.run.onlyOn + ")"
	})
}

func joinArguments(keep func(aiClient) bool, note func(aiClient) string) string {
	var names []string
	for _, c := range aiClients {
		if !keep(c) {
			continue
		}
		name := c.name
		if len(c.aliases) > 0 {
			name += " (or " + strings.Join(c.aliases, " or ") + ")"
		}
		names = append(names, name+note(c))
	}
	return joinWords(names, "or")
}

// aiClientEnum は、条件 keep に合う AI のプログラムの、コマンドの引数で受ける名前の全部（別名も）を、kong の enum の形で並べた物
func aiClientEnum(keep func(aiClient) bool) string {
	var names []string
	for _, c := range aiClients {
		if keep(c) {
			names = append(append(names, c.name), c.aliases...)
		}
	}
	return strings.Join(names, ",")
}

// installable は、matomezu plugin install で部品を入れられる AI のプログラムか
func installable(c aiClient) bool { return c.plugin != nil || c.parts != nil }

// aiTitles は、条件 keep に合う AI のプログラムの、利用者に見せる名前を「a, b and c」の形で並べた物
func aiTitles(keep func(aiClient) bool) string {
	var titles []string
	for _, c := range aiClients {
		if keep(c) {
			titles = append(titles, c.title)
		}
	}
	return joinWords(titles, "and")
}

// aiAppTitles は、部品が入っていることのある、利用者が閉じるか起動し直すプログラムの名前（デスクトップアプリも。「a, b and c」の形）
func aiAppTitles() string {
	var titles []string
	for _, c := range aiClients {
		titles = append(titles, c.title)
		if c.desktop != nil {
			titles = append(titles, c.desktop.appTitle)
		}
	}
	return joinWords(titles, "and")
}

// runTitles は、疑似端末の中で起動する（inPTY）か、そのまま起動するかが同じ AI のプログラムの、利用者に見せる名前を並べた物（まだ対応を始めていない物は除く。matomezu run の --help に書く）
func runTitles(inPTY bool) string {
	return aiTitles(func(c aiClient) bool { return withRun(c) && !c.later && (c.run.pty != nil) == inPTY })
}

// joinWords は、words を「a, b <last> c」の形でつなぐ（last は最後の語の前に置く and か or）
func joinWords(words []string, last string) string {
	if len(words) < 2 {
		return strings.Join(words, "")
	}
	return strings.Join(words[:len(words)-1], ", ") + " " + last + " " + words[len(words)-1]
}

// withPlugin は、同梱のプラグインがある AI のプログラムか
func withPlugin(c aiClient) bool { return c.plugin != nil }

// withPackageFolder は、npm の matomezu のパッケージの中にプラグインのフォルダがある AI のプログラムか
func withPackageFolder(c aiClient) bool { return c.packageFolder != "" }

// withRun は、matomezu run で起動する AI のプログラムか
func withRun(c aiClient) bool { return c.run != nil }

// aiPluginFor は、名前 name の AI のプログラムの同梱のプラグイン（知らない名前か、同梱のプラグインが無ければ断る）
func aiPluginFor(name string) (aiPlugin, error) {
	c, ok := aiClientNamed(name)
	if !ok {
		return aiPlugin{}, fmt.Errorf("unknown AI program %q (%s)", name, aiClientNames(withPlugin))
	}
	if c.plugin == nil {
		return aiPlugin{}, fmt.Errorf("%s has no bundled plugin (%s have one)", c.name, aiClientNames(withPlugin))
	}
	return c.plugin(), nil
}
