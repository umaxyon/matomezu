package main

// 利用者に見せる使い方: matomezu だけを打ったときの短い使い方と、--help の組と並び

import (
	"fmt"
	"slices"
	"strings"

	"github.com/alecthomas/kong"
)

const description = "Diagrams you and your AI read and edit together."

// helpGroups は、--help の一覧の組（cli の group の値と見出し）
var helpGroups = []kong.Group{
	{Key: "start", Title: "Start:"},
	{Key: "ai", Title: "Your AI programs:"},
	{Key: "update", Title: "Update and remove:"},
	{Key: "data", Title: "Your data:"},
	{Key: "added", Title: "Added plugins (they add features to matomezu):"},
	{Key: "connect", Title: "For connecting other AI programs:"},
}

// cliOptions は CLI の名前・説明・--help の形と、--version が出す版
func cliOptions() []kong.Option {
	return []kong.Option{
		kong.Name("matomezu"), kong.Description(description), helpVars(),
		kong.ExplicitGroups(helpGroups),
		kong.ConfigureHelp(kong.HelpOptions{Compact: true, NoExpandSubcommands: true}),
		kong.Help(printHelp),
		kong.PostBuild(func(k *kong.Kong) error {
			for _, c := range k.Model.Children {
				c.Detail = c.Tag.Get("detail")
				c.Hidden = c.Hidden || c.Tag.Has("part")
			}
			return nil
		}),
	}
}

// helpVars は、コマンドの表の help と enum に入れる値。AI のプログラムの名前は aiClients から並べる
func helpVars() kong.Vars {
	return kong.Vars{
		"version":      version,
		"removableAIs": aiClientArguments(func(aiClient) bool { return true }),
		"pluginAIs":    aiClientArguments(withPlugin), "pluginNames": aiClientEnum(withPlugin),
		"folderAIs": aiClientArguments(withPackageFolder), "folderNames": aiClientEnum(withPackageFolder),
		"runnableAIs": runnableAIs(), "runnableNames": aiClientEnum(withRun),
	}
}

// printHelp は、kong の --help を出す。kong は隠したコマンドの組も見出しに数えるので、一覧から除いてから渡す。
// コマンドを選んだときは、その下のコマンドに一覧の組の見出しを付けない
func printHelp(options kong.HelpOptions, ctx *kong.Context) error {
	if selected := ctx.Selected(); selected != nil {
		for n := selected; n != nil; n = n.Parent {
			n.Group = nil
		}
	} else {
		ctx.Model.Children = slices.DeleteFunc(slices.Clone(ctx.Model.Children), func(n *kong.Node) bool { return n.Hidden })
	}
	return kong.DefaultHelpPrinter(options, ctx)
}

// shortUsage は、matomezu だけを打ったときの短い使い方。typed は、プログラムを端末で打つときの名前
func shortUsage(typed func(string) string) string {
	return fmt.Sprintf("matomezu %s\n%s\n\n%s\nAll commands: %s --help\n", version, description, firstSteps(typed), typed("matomezu"))
}

// firstSteps は、入れたあと初めにする事の手順（短い使い方と、install.ps1 で入れた直後に出す）
func firstSteps(typed func(string) string) string {
	matomezu := typed("matomezu")
	var b strings.Builder
	fmt.Fprintf(&b, "1. Open the screen in your browser (this also starts matomezu):\n     %s open\n", matomezu)
	b.WriteString("2. Add matomezu to your AI program (once), then open a new session in it:\n")
	installs := aiInstalls(typed)
	for _, p := range installs {
		fmt.Fprintf(&b, "     %-14s %s\n", p.title, p.command)
	}
	for _, p := range installs {
		if p.open != "" {
			fmt.Fprintf(&b, "   Open %s with this command:\n     %s\n", p.title, p.open)
		}
	}
	b.WriteString("3. Tell your AI \"Join matomezu\", then accept it on the screen.\n")
	return b.String()
}

// aiInstall は、部品を配る AI のプログラム 1 つと、部品を入れるコマンド
type aiInstall struct {
	name          string   // 部品の組の名前（aiClient の name）
	title         string   // 利用者に見せる名前
	command       string   // 端末で打つコマンド
	asksHookTrust bool     // 初めの会話でフックの承認を利用者に聞くか
	trustTip      string   // 止まったフックを承認する、端末のほかの所の名前（aiClient の trustTip）
	tips          []string // 部品を入れる利用者に知らせておく事の名前（aiClient の tips）
	open          string   // 参加する会話を開く、端末で打つコマンド（決まった開き方が無ければ空）
}

// aiInstalls は、部品を配る AI のプログラムと、部品を入れるコマンドの並び（短い使い方と、画面の「AI を参加させる」が出す）。matomezu のコマンドで入れる物が先
func aiInstalls(typed func(string) string) []aiInstall {
	var own, others []aiInstall
	for _, c := range aiClients {
		open := ""
		if c.opensInRun {
			open = typed("matomezu") + " run " + c.typed
		}
		switch {
		case c.plugin != nil:
			own = append(own, aiInstall{name: c.name, title: c.title, command: typed("matomezu") + " plugin install " + c.typed, asksHookTrust: c.asksHookTrust, trustTip: c.trustTip, tips: c.tips, open: open})
		case c.parts != nil:
			add := c.parts.add("")
			others = append(others, aiInstall{name: c.name, title: c.title, command: strings.Join(append([]string{typed(add[0])}, add[1:]...), " "), asksHookTrust: c.asksHookTrust, trustTip: c.trustTip, tips: c.tips, open: open})
		}
	}
	return append(own, others...)
}
