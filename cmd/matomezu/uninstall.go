package main

// 外す（matomezu uninstall）: install.ps1 で入れた matomezu を、AI のプラグイン・PATH・本体・常駐の順に外す。保管庫フォルダのブックは残す。
// 本体を消すとやり直せないので、プラグインが外れたことを確かめてから消す。npm などで入れた物は、その道具で消してもらうので、手順を見せて何も変えない

import (
	"errors"
	"fmt"
	"os"
	"strings"

	"github.com/umaxyon/matomezu/internal/home"
)

type uninstallCmd struct {
	Force bool `help:"Remove matomezu even when its plugin could not be removed from an AI program."`
}

// uninstaller は、外すのに使う、OS への口（テストで差し替える）
type uninstaller struct {
	// removePlugins は、常駐を止めて AI のプラグインを外し、まだ残っている（か、確かめられない）AI の名前を返す
	removePlugins                    func() ([]string, error)
	leavePath, removeApp, stopServer func() error
}

func (c *uninstallCmd) Run() error {
	dir := home.AppOf(selfExecutable())
	if dir == "" {
		fmt.Printf("This matomezu was not installed with install.ps1. Remove it in this order:\n  %s plugin remove\n  %s uninstall -g matomezu   (or the tool you installed it with)\n", typedName("matomezu"), typedName("npm"))
		return errors.New("nothing was removed")
	}
	u := uninstaller{
		removePlugins: func() (left []string, err error) {
			err = withPluginLock(func() error {
				// 入れていない AI では外すコマンドが失敗で返るので、失敗ではなく、残っているかで決める
				_ = removePlugins(nil)
				left = leftPlugins()
				return nil
			})
			return left, err
		},
		leavePath: func() error {
			return changeUserPath(func(path string) string { return withoutPathDir(path, dir) })
		},
		removeApp:  func() error { return home.RemoveApp(dir, os.TempDir()) },
		stopServer: stopRevived,
	}
	if err := withAppLock(dir, func() error { return u.uninstall(c.Force) }); err != nil {
		return err
	}
	tellBooksStay()
	fmt.Println("If you let other devices connect to matomezu, its Windows Firewall rules stay. To remove them, run this in PowerShell as administrator: Remove-NetFirewallRule -Name 'matomezu-*'")
	fmt.Println("matomezu is removed. Restart Claude Code, Claude Desktop, Codex and opencode if they are open.")
	return nil
}

func (u uninstaller) uninstall(force bool) error {
	left, err := u.removePlugins()
	if err != nil {
		return fmt.Errorf("matomezu was not removed: %w", err)
	}
	if len(left) > 0 && !force {
		return fmt.Errorf("matomezu was not removed: its plugin may still be in %s. Remove the plugin there and run this again, or run: matomezu uninstall --force", strings.Join(left, ", "))
	}
	if err := u.leavePath(); err != nil {
		return fmt.Errorf("your PATH could not be changed: %w", err)
	}
	removed := u.removeApp()
	// プラグインを外す間に、開いている会話が常駐を立て直していることがある。実行ファイルが無くなった今なら、止めればもう立たない
	if err := u.stopServer(); err != nil {
		return errors.Join(removed, fmt.Errorf("the matomezu server is still running (it ends when you sign out of Windows): %w", err))
	}
	if removed != nil {
		return fmt.Errorf("some files of matomezu stay (close the AI programs and delete the folder): %w", removed)
	}
	return nil
}

// leftPlugins は、matomezu のプラグインか置き場所の登録が残っている（か、確かめられない）AI の名前
func leftPlugins() []string {
	var left []string
	for _, c := range aiClients {
		if app := appOf(c); app != nil && app.installed() {
			left = append(left, c.name)
			continue
		}
		executable, err := findProgram(c.command())
		if err != nil {
			continue
		}
		if !withPlugin(c) {
			if c.parts != nil && c.parts.installed() {
				left = append(left, c.name)
			}
			continue
		}
		p := c.plugin()
		v, _, err := p.installed(executable)
		if err == nil && v == "" && p.listMarketplaces == nil {
			continue
		}
		if err == nil && v == "" {
			var out []byte
			var found bool
			if out, err = pluginOutput(executable, p.listMarketplaces...); err == nil {
				_, found, err = p.marketplacePath(out)
			}
			if err == nil && !found {
				continue
			}
		}
		left = append(left, c.name)
	}
	return left
}

// stopRevived は、この OS の常駐がまた立っていれば止める
func stopRevived() error {
	h, err := openHome()
	if err != nil {
		return err
	}
	if u, err := h.ReadCounterpart(); err != nil || u != nil {
		return err
	}
	s, err := running(h)
	if err != nil || s == nil {
		return err
	}
	return stopServer(h, s)
}
