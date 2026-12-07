package main

// 外す（matomezu uninstall）: install.ps1 で入れた matomezu を、常駐・AI のプラグイン・PATH・本体の順に外す。保管庫フォルダのブックは残す。
// npm などで入れた物は、その道具で消してもらうので、手順を見せて何も変えない

import (
	"errors"
	"fmt"
	"os"

	"github.com/umaxyon/matomezu/internal/home"
)

type uninstallCmd struct{}

func (c *uninstallCmd) Run() error {
	dir, in := home.AppOf(selfExecutable())
	if in == nil {
		fmt.Printf("This matomezu was not installed with install.ps1. Remove it in this order:\n  %s plugin remove\n  %s uninstall -g matomezu   (or the tool you installed it with)\n", typedName("matomezu"), typedName("npm"))
		return errors.New("nothing was removed")
	}
	// プラグインを入れていない AI では失敗で返ることがあるので、知らせて続ける
	if err := withPluginLock(func() error { return removePlugins(nil) }); err != nil {
		fmt.Println(err)
	}
	if err := changeUserPath(func(path string) string { return withoutPathDir(path, dir) }); err != nil {
		return fmt.Errorf("your PATH could not be changed: %w", err)
	}
	if err := home.RemoveApp(dir, os.TempDir()); err != nil {
		return fmt.Errorf("some files stay in %s (close the AI programs and delete the folder): %w", dir, err)
	}
	tellBooksStay()
	fmt.Println("matomezu is removed. Restart Claude Code, Claude Desktop, Codex and opencode if they are open.")
	return nil
}
