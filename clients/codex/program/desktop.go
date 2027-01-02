package program

// Codex のデスクトップアプリだけを入れた人には PATH に codex が無い。アプリは自分の使う codex を持っていて、それも CODEX_HOME（~/.codex）のプラグインを読み書きするので、matomezu はそれでプラグインを入れる。
// 置き場は OpenAI が公に決めた物ではない（Windows は持っている codex が 0.167.0-alpha.3.2、macOS は ChatGPT.app 26.1218 で置き場だけを確かめた）

import (
	"os"
	"path/filepath"
)

// DesktopTitle は、利用者に見せる、デスクトップアプリの名前
const DesktopTitle = "the Codex app"

// DesktopNotFound は、PATH にもデスクトップアプリの置き場にも codex が無いときの断り
const DesktopNotFound = "Codex was not found. Install the Codex CLI or the Codex app, then run this again"

// RestartDesktop は、デスクトップアプリの codex でプラグインを入れたあとに出す文
const RestartDesktop = "If the Codex app was running, quit it completely and start it again so that it finds matomezu."

// DesktopRoots は、OS goos でデスクトップアプリが codex を置くフォルダの候補（home はホームフォルダ、localAppData は %LOCALAPPDATA%）
func DesktopRoots(goos, home, localAppData string) []string {
	switch {
	case goos == "windows" && localAppData != "":
		return []string{filepath.Join(localAppData, "OpenAI", "Codex", "bin")}
	case goos == "darwin":
		in := filepath.Join("ChatGPT.app", "Contents", "Resources", "codex-cli")
		roots := []string{filepath.Join("/Applications", in)}
		if home != "" {
			roots = append(roots, filepath.Join(home, "Applications", in))
		}
		return roots
	}
	return nil
}

// FindDesktop は、置き場 roots の codex のうち、一番あとに置かれた物（Windows は中身の印のフォルダごとに置き、版は名前から分からない。無ければ空）
func FindDesktop(goos string, roots []string) string {
	inRoot := filepath.Join("*", "codex.exe")
	if goos == "darwin" {
		inRoot = filepath.Join("CodexCLI.app", "Contents", "MacOS", "codex")
	}
	var newest string
	var at int64
	for _, root := range roots {
		found, _ := filepath.Glob(filepath.Join(root, inRoot))
		for _, p := range found {
			info, err := os.Stat(p)
			if err != nil || !info.Mode().IsRegular() {
				continue
			}
			if t := info.ModTime().UnixNano(); newest == "" || t > at {
				newest, at = p, t
			}
		}
	}
	return newest
}
