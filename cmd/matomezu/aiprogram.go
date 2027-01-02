package main

// AI のプログラムを探す。PATH に無ければ、その AI のプログラムのデスクトップアプリが置いた CLI を使う（aiClients の desktop）

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/umaxyon/matomezu/internal/browser"
)

// findProgram は、AI のプログラム name の実行ファイルを探す（PATH に無ければ、その AI のプログラムのデスクトップアプリが置いた CLI。aiClients の desktop）
func findProgram(name string) (string, error) {
	return programFinder{lookPath: lookOwnPath, desktop: desktopFinders()}.find(name)
}

// lookOwnPath は、PATH から、この OS のプログラム name を探す。WSL の PATH には Windows のフォルダも並ぶが、そこの物は Windows の側の設定を読み書きするので使わない
func lookOwnPath(name string) (string, error) {
	path, err := exec.LookPath(name)
	if err != nil || !browser.OnWSL() {
		return path, err
	}
	if own := findAllOnPath(name); len(own) > 0 {
		return own[0], nil
	}
	return "", &exec.Error{Name: name, Err: exec.ErrNotFound}
}

// appCLI は、利用者に見せる名前 title のデスクトップアプリが持つ CLI。roots は置き場（ホームフォルダと %LOCALAPPDATA% から）、find は置き場の CLI（無ければ空）、missing は無いときの断り、restart は入れたあとに伝える文
func appCLI(title string, roots func(goos, home, localAppData string) []string, find func(goos string, roots []string) string, missing, restart string) *desktopCLI {
	return &desktopCLI{
		appTitle: title,
		roots: func() []string {
			home, _ := os.UserHomeDir()
			return roots(runtime.GOOS, home, os.Getenv("LOCALAPPDATA"))
		},
		find: func(in []string) (string, error) {
			if p := find(runtime.GOOS, in); p != "" {
				return p, nil
			}
			return "", errors.New(missing)
		},
		restart: restart,
	}
}

// fromDesktop は、実行ファイル path が、AI のプログラム program のデスクトップアプリの置き場の CLI か
func fromDesktop(program, path string) bool {
	c, ok := aiClientOfProgram(program)
	if !ok || c.desktop == nil {
		return false
	}
	for _, root := range c.desktop.roots() {
		if rel, err := filepath.Rel(root, path); err == nil && !strings.HasPrefix(rel, "..") {
			return true
		}
	}
	return false
}

// desktopFinders は、AI のプログラムのコマンドの名前 → そのデスクトップアプリの置き場の CLI を探す物（aiClients の desktop を持つ物）
func desktopFinders() map[string]func() (string, error) {
	out := map[string]func() (string, error){}
	for _, c := range aiClients {
		if c.desktop != nil {
			d := c.desktop
			out[c.command()] = func() (string, error) { return d.find(d.roots()) }
		}
	}
	return out
}

// programFinder は、探すのに使う OS への口（テストで差し替える）
type programFinder struct {
	lookPath func(string) (string, error)
	// desktop は、コマンドの名前 → PATH に無いときに、デスクトップアプリの置き場の CLI を探す物（無い名前は探さない）
	desktop map[string]func() (string, error)
}

func (f programFinder) find(name string) (string, error) {
	p, err := f.lookPath(name)
	if err == nil {
		return p, nil
	}
	if desktop, ok := f.desktop[name]; ok {
		return desktop()
	}
	return p, err
}
