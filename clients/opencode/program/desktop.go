package program

// opencode のデスクトップアプリだけを入れた人には PATH に opencode が無い。アプリは自分の使う opencode-cli を持っていて、それも利用者の設定を読み書きするので、matomezu はそれでプラグインを入れる。
// 置き場は opencode が公に決めた物ではない（アプリ 2.6.7 で確かめた）

import (
	"os"
	"path/filepath"
)

// DesktopTitle は、利用者に見せる、デスクトップアプリの名前
const DesktopTitle = "the opencode app"

// DesktopNotFound は、PATH にもデスクトップアプリの置き場にも opencode が無いときの断り
const DesktopNotFound = "opencode was not found. Install the opencode CLI or the opencode app, then run this again"

// RestartDesktop は、デスクトップアプリの opencode-cli でプラグインを入れたあとに出す文
const RestartDesktop = "If the opencode app was running, quit it completely and start it again so that it finds matomezu."

// DesktopRoots は、OS goos でデスクトップアプリが opencode-cli を置くフォルダの候補（home はホームフォルダ、localAppData は %LOCALAPPDATA%）
func DesktopRoots(goos, home, localAppData string) []string {
	switch {
	case goos == "windows" && localAppData != "":
		return []string{filepath.Join(localAppData, "Programs", "ai.opencode.desktop")}
	case goos == "darwin":
		in := filepath.Join("OpenCode.app", "Contents", "Resources")
		roots := []string{filepath.Join("/Applications", in)}
		if home != "" {
			roots = append(roots, filepath.Join(home, "Applications", in))
		}
		return roots
	}
	return nil
}

// FindDesktop は、置き場 roots の opencode-cli（無ければ空）
func FindDesktop(goos string, roots []string) string {
	name := "opencode-cli"
	if goos == "windows" {
		name += ".exe"
	}
	for _, root := range roots {
		p := filepath.Join(root, name)
		if info, err := os.Stat(p); err == nil && info.Mode().IsRegular() {
			return p
		}
	}
	return ""
}
