package main

// matomezu が部品を配る AI のプログラムの表（clients/<AI の名前> と同じ名前）。AI の名前を受けるコマンド（plugin・plugin-path・plugin remove・update）と、
// 部品の食い違いの知らせは、この表を見る（update の opencode の入れ直しは、npm のパッケージで入れるので opencodeprogram を直に使う）。AI ごとの事情は clients/<AI の名前> が持ち、表はそれを並べるだけ

import (
	"fmt"
	"os"
	"strings"

	claudeprogram "github.com/umaxyon/matomezu/clients/claude-code/program"
	codexprogram "github.com/umaxyon/matomezu/clients/codex/program"
	opencodeprogram "github.com/umaxyon/matomezu/clients/opencode/program"
)

// aiClient は、部品を配る AI のプログラム 1 つ
type aiClient struct {
	name    string     // 部品の組の名前（clients/<AI の名前>・matomezu <AI の名前>）
	aliases []string   // コマンドの引数で、name の代わりに受ける名前（AI のプログラムのコマンドの名前など）
	title   string     // 利用者に見せる AI のプログラムの名前
	remove  [][]string // プラグインを外すコマンド（並びは打つ順。最初の語が AI のプログラムのコマンド）
	// packageFolder は、npm の matomezu のパッケージの中のプラグインのフォルダ（matomezu plugin-path が答える。AI のプログラムが npm から入れるなら空）
	packageFolder string
	// pluginRootEnvs・manifest は、AI のプログラムが部品の行に渡す部品の場所の環境変数と、その下の plugin.json のフォルダ（部品の版を読む。読めなければ空）
	pluginRootEnvs []string
	manifest       string
	// splitAnswer は、部品のフックが答えを talked --format split の形で読むか（偽なら Claude Code のフックの形）
	splitAnswer bool
	// plugin は、matomezu plugin install・enable・disable と update が扱う、同梱のプラグイン（AI のプログラムが npm から入れるなら nil）
	plugin func() aiPlugin
}

// aiClients は、部品を配る AI のプログラム（並びはプラグインを外す順と、全部を扱うときの順）
var aiClients = []aiClient{
	{
		name: "claude-code", aliases: []string{"claude"}, title: "Claude Code", remove: claudeprogram.Remove,
		packageFolder: claudeprogram.PackageFolder, pluginRootEnvs: []string{claudeprogram.PluginRootEnv}, manifest: claudeprogram.ManifestDir,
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
		name: "codex", title: "Codex", remove: codexprogram.Remove,
		packageFolder: codexprogram.PackageFolder, pluginRootEnvs: codexprogram.PluginRootEnvs, manifest: codexprogram.ManifestDir,
		plugin: func() aiPlugin {
			return aiPlugin{
				name: "codex", program: "codex", manifest: codexprogram.ManifestDir,
				list: codexprogram.ListPlugins, listMarketplaces: codexprogram.ListMarketplaces,
				install: codexprogram.InstallPlugin, update: codexprogram.InstallPlugin,
				status: codexprogram.PluginStatus, marketplacePath: codexprogram.MarketplacePath,
				setEnabled: func(executable string, enabled bool) error {
					return codexprogram.SetPluginEnabled(executable, enabled, os.Stderr)
				},
			}
		},
	},
	{name: "opencode", title: "opencode", remove: opencodeprogram.Remove, splitAnswer: true},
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

// aiClientNames は、条件 keep に合う AI のプログラムの名前を「a, b or c」の形で並べた物（知らない名前を断る文に書く）
func aiClientNames(keep func(aiClient) bool) string {
	var names []string
	for _, c := range aiClients {
		if keep(c) {
			names = append(names, c.name)
		}
	}
	if len(names) < 2 {
		return strings.Join(names, "")
	}
	return strings.Join(names[:len(names)-1], ", ") + " or " + names[len(names)-1]
}

// withPlugin は、同梱のプラグインがある AI のプログラムか
func withPlugin(c aiClient) bool { return c.plugin != nil }

// aiPluginFor は、名前 name の AI のプログラムの同梱のプラグイン（知らない名前か、同梱のプラグインが無ければ断る）
func aiPluginFor(name string) (aiPlugin, error) {
	c, ok := aiClientNamed(name)
	if !ok {
		return aiPlugin{}, fmt.Errorf("unknown AI client %q (%s)", name, aiClientNames(withPlugin))
	}
	if c.plugin == nil {
		return aiPlugin{}, fmt.Errorf("%s has no bundled plugin (%s have one)", c.name, aiClientNames(withPlugin))
	}
	return c.plugin(), nil
}
