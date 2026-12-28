package main

// プラグインの置き場所（matomezu plugin-path）: AI のプログラムに matomezu のプラグインを入れるときに渡すフォルダを出す。
// npm で入れた matomezu は、入口が本体のパッケージのフォルダを packageDirEnv で伝える（node の入れ方で場所が変わり、npm root -g が指さないこともある）。
// 開発の常駐の実行ファイル（リポジトリの .dev-home）なら、リポジトリの clients/<AI の名前>

import (
	"fmt"
	"os"
	"path/filepath"

	"github.com/umaxyon/matomezu/internal/home"
)

// packageDirEnv は、matomezu の npm の入口が、本体のパッケージのフォルダを子の実行ファイルに伝える環境変数
const packageDirEnv = "MATOMEZU_PACKAGE_DIR"

type pluginPathCmd struct {
	AI string `arg:"" enum:"claude-code,claude,codex,antigravity,agy,grok,muse" help:"The AI program to add the plugin to: claude-code (or claude), codex, antigravity (or agy), grok or muse."`
}

// Run は、プラグインのフォルダを 1 行で出す
func (c *pluginPathCmd) Run() error {
	dir, err := pluginPath(c.AI, os.Getenv(packageDirEnv), selfExecutable())
	if err != nil {
		return err
	}
	fmt.Println(dir)
	return nil
}

// pluginPath は、AI の名前 ai のプラグインのフォルダ。pkg は入口が伝えた本体のパッケージのフォルダ（無ければ空）、exe はこの実行ファイル
func pluginPath(ai, pkg, exe string) (string, error) {
	c, ok := aiClientNamed(ai)
	if !ok || c.packageFolder == "" {
		return "", fmt.Errorf("unknown AI program %q (%s)", ai, aiClientNames(func(c aiClient) bool { return c.packageFolder != "" }))
	}
	ai = c.name
	// install.ps1 で入れた物は、自分の隣（入口の環境変数は、npm の matomezu から継いだ物のことがある）
	app := home.AppOf(exe)
	if app != "" {
		pkg = app
	}
	if pkg != "" {
		dir := filepath.Join(pkg, c.packageFolder)
		if isDir(dir) {
			return dir, nil
		}
	}
	if app != "" {
		return "", fmt.Errorf("the plugin folder was not found in %s. Run this in PowerShell: %s", app, installAgain)
	}
	if real, err := filepath.EvalSymlinks(exe); err == nil {
		exe = real
	}
	if filepath.Base(filepath.Dir(exe)) == devHomeDir {
		dir := filepath.Join(filepath.Dir(filepath.Dir(exe)), "clients", ai)
		if isDir(dir) {
			return dir, nil
		}
	}
	return "", fmt.Errorf("the plugin folder was not found (it comes with matomezu installed by npm: %s i -g matomezu)", typedName("npm"))
}

// isDir は、dir がフォルダか
func isDir(dir string) bool {
	info, err := os.Stat(dir)
	return err == nil && info.IsDir()
}
