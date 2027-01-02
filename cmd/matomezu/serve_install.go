package main

// 配る版の常駐の実行ファイル: 入っている版を読み、立てる実行ファイルを決め、古い版を消す。常駐を探す・立てる・止めるのは serve_start.go

import (
	"fmt"
	"os"

	"github.com/umaxyon/matomezu/internal/home"
)

// serveExe は、常駐を立てる実行ファイル: 配る版は、今入っている版の印の物（古い版の会話が立て直しても、新しい版で立つ）。
// 印が無い・その物が無い・開発の版は、自分
func serveExe() (string, error) {
	if exe, _, ok := installed(); ok {
		return exe, nil
	}
	return os.Executable()
}

// installedVersion は、今入っている版: 配る版は印の版（その実行ファイルがあるとき）、無ければ自分
func installedVersion() string {
	if _, v, ok := installed(); ok {
		return v
	}
	return version
}

// installed は、配る版のとき、今入っている実行ファイルと版（その実行ファイルがあるときだけ ok）。install.ps1 で入れた物は自分の隣の印、ほかは npm の入口が書いた印を見る
func installed() (exe, v string, ok bool) {
	if version == devVersion {
		return "", "", false
	}
	dir := home.AppOf(selfExecutable())
	if dir == "" {
		bin, err := home.BinDir()
		if err != nil {
			return "", "", false
		}
		dir = bin
	}
	in, _ := home.ReadInstalled(dir)
	if in == nil {
		return "", "", false
	}
	if _, err := os.Stat(in.Exe); err != nil {
		return "", "", false
	}
	return in.Exe, in.Version, true
}

// olderServer は、立っている常駐の版 running が、今入っている版より古いか（開発の版どうしは比べない）
func olderServer(running string) bool {
	now := installedVersion()
	if now == devVersion || running == devVersion {
		return false
	}
	return versionLess(running, now)
}

// newerServerNote は、この OS の常駐の版 running が、今入っている版より新しいときの、update するようにという知らせ（前の版を入れ直しても、常駐は古くする向きには入れ替えない。同じ・古い・開発の版なら空）
func newerServerNote(running string) string {
	now := installedVersion()
	if now == devVersion || running == "" || running == devVersion || !versionLess(now, running) {
		return ""
	}
	return fmt.Sprintf("The running server is matomezu %s, newer than this one (%s). Run: matomezu update", running, now)
}

// pruneBins は、配る版の常駐が立つときに、写した実行ファイルの古い版を消す（今入っている版・自分の版と、それ以外で一番新しく写した版は残す）
func pruneBins() {
	if version == devVersion {
		return
	}
	// install.ps1 で入れた物は、置き直したときに残った古い実行ファイルを消す（置き直している最中なら、次に立つときに）
	if app := home.AppOf(selfExecutable()); app != "" {
		lock := appLock(app)
		if ok, err := lock.TryLock(); err == nil && ok {
			home.DropOldExes(app)
			_ = lock.Unlock()
		}
		return
	}
	dir, err := home.BinDir()
	if err != nil {
		return
	}
	keep := []string{version}
	if in, _ := home.ReadInstalled(dir); in != nil {
		keep = append(keep, in.Version)
	}
	home.PruneBins(dir, keep...)
}
