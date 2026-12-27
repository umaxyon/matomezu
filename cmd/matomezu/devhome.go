package main

// 開発の常駐: matomezu のリポジトリ（git の共通のフォルダの隣に開発の常駐 .dev-home がある）から使うときは、その常駐（.dev-home の実行ファイルと保管庫フォルダ）を使う。
// AI のプラグインは PATH の matomezu を呼ぶので、それが .dev-home の実行ファイルでなければ、.dev-home の実行ファイルを同じ引数で起動し直す

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/home"
)

// devHomeDir は、リポジトリの根の下の、開発の常駐の保管庫フォルダ
const devHomeDir = ".dev-home"

// reexecEnv は、開発の実行ファイルを起動し直した印（起動し直した先で、もう一度起動し直さない）
const reexecEnv = "MATOMEZU_DEV_REEXEC"

// devBinary は、リポジトリの根 root の開発の常駐の実行ファイル
func devBinary(root string) string {
	name := "matomezu"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	return filepath.Join(root, devHomeDir, name)
}

// devVersion は、手元で作った開発の版の version（npm で配る版は、作るときに版の番号を埋め込む）
const devVersion = "dev"

// devRoot は、フォルダ dir が matomezu のリポジトリ（作業ツリーを含む）の中なら、開発の常駐のあるリポジトリの根（無ければ空）。
// 開発の版（version が devVersion）のときだけ見る。配る版が開いたフォルダの .dev-home の実行ファイルを起動すると、よそのリポジトリに置かれた物が利用者の権限で動くため。
// git を呼ばずに .git を読む（.git がファイルなら gitdir と commondir をたどる。git の無い Windows でも同じ）
func devRoot(dir string) string {
	if version != devVersion {
		return ""
	}
	return repoDevRoot(dir)
}

// exeDevRoot は、実行ファイル exe（リンクならたどった先）が開発の常駐の実行ファイルなら、そのリポジトリの根（無ければ空）。開いているフォルダから開発の常駐が分からないときに使う。
// 開発の版のときだけ見る（devRoot）。MATOMEZU_HOME があれば、つなぐ保管庫はそれで決まるので空
func exeDevRoot(exe string) string {
	if version != devVersion || os.Getenv(home.EnvHome) != "" {
		return ""
	}
	real, err := filepath.EvalSymlinks(exe)
	if err != nil {
		return ""
	}
	root := filepath.Dir(filepath.Dir(real))
	if real != devBinary(root) {
		return ""
	}
	return root
}

// repoDevRoot は、フォルダ dir が、開発の常駐のある matomezu のリポジトリの中なら、その根（無ければ空。版を問わない）
func repoDevRoot(dir string) string {
	if dir == "" {
		return ""
	}
	dir, err := filepath.Abs(dir)
	if err != nil {
		return ""
	}
	for {
		if common := gitCommonDir(filepath.Join(dir, ".git")); common != "" {
			root := filepath.Dir(common)
			if info, err := os.Stat(devBinary(root)); err == nil && !info.IsDir() {
				return root
			}
			return ""
		}
		up := filepath.Dir(dir)
		if up == dir {
			return ""
		}
		dir = up
	}
}

// gitCommonDir は、.git（フォルダかファイル）の場所 dotGit から、git の共通のフォルダ（無ければ空）
func gitCommonDir(dotGit string) string {
	info, err := os.Stat(dotGit)
	if err != nil {
		return ""
	}
	if info.IsDir() {
		return dotGit
	}
	b, err := os.ReadFile(dotGit)
	if err != nil {
		return ""
	}
	gitdir, ok := strings.CutPrefix(strings.TrimSpace(string(b)), "gitdir:")
	if !ok {
		return ""
	}
	gitdir = strings.TrimSpace(gitdir)
	if !filepath.IsAbs(gitdir) {
		gitdir = filepath.Join(filepath.Dir(dotGit), gitdir)
	}
	common, err := os.ReadFile(filepath.Join(gitdir, "commondir"))
	if err != nil {
		return filepath.Clean(gitdir)
	}
	c := strings.TrimSpace(string(common))
	if !filepath.IsAbs(c) {
		c = filepath.Join(gitdir, c)
	}
	return filepath.Clean(c)
}

// devNotUsedNote は、配る版の matomezu が、開発の常駐のあるリポジトリの中（dir）で呼ばれたときの知らせ（開発の常駐でなく、利用者の保管庫を使っている）。当たらなければ空。
// MATOMEZU_HOME があれば、つなぐ保管庫はそれで決まる（開発の常駐のこともある）ので知らせない
func devNotUsedNote(dir string) string {
	if version == devVersion || os.Getenv(home.EnvHome) != "" {
		return ""
	}
	root := repoDevRoot(dir)
	if root == "" {
		return ""
	}
	return fmt.Sprintf("This matomezu (version %s) is not the development build, so it uses the user's vault, not the development server of %s. To use that, put %s first on PATH.", version, root, filepath.Join(root, devHomeDir))
}

// devStaleNote は、MCP が AI に見せる、開発の常駐 s のエンジンが、リポジトリの根 root の今の engine.js より前に作った物だという知らせ（pull のあとの作り直し忘れ）。
// 当たらなければ空: 根が無い（開発の版でない・リポジトリの外）、常駐が印を書いていない、engine.js が読めない、印が同じ。
// 根は main の作業ツリー（git の共通のフォルダの隣）なので、engine を変えている平行作業の worktree の engine.js とは比べない
func devStaleNote(root string, s *home.Server) string {
	if root == "" || s == nil || s.Engine == "" {
		return ""
	}
	b, err := os.ReadFile(filepath.Join(root, "internal", "engine", "engine.js"))
	if err != nil || engine.PrintOf(b) == s.Engine {
		return ""
	}
	return fmt.Sprintf("The development server of %s runs an engine built before the current internal/engine/engine.js (rebuild after pull was missed?). Stop it with %s stop, then start it again with bun run dev.", root, filepath.Join(devHomeDir, "matomezu"))
}

// useDevHere は、利用者が手で打つコマンド（serve・start・stop・open）の保管庫を決める: MATOMEZU_HOME が無く、今いるフォルダが matomezu のリポジトリなら、
// その開発の常駐を使い（useDev）、根を返す（ほかは空）。配る版がリポジトリの中で呼ばれたら、そのことを標準エラーに出す
func useDevHere() string {
	if os.Getenv(home.EnvHome) != "" {
		return ""
	}
	wd, _ := os.Getwd()
	if note := devNotUsedNote(wd); note != "" {
		fmt.Fprintln(os.Stderr, note)
	}
	root := devRoot(wd)
	if root != "" {
		useDev(root)
	}
	return root
}

// devHere は、手で打つ serve・start・open の常駐の立て方 f: 今いるフォルダが matomezu のリポジトリなら（useDevHere）、--web が無ければ開発の画面を配る
func devHere(f serverFlags) serverFlags {
	if root := useDevHere(); root != "" && f.Web == "" {
		f.Web = devServerFlags(root).Web
	}
	return f
}

// useDev は、リポジトリの根 root の開発の常駐を使う: 保管庫フォルダを合わせ、自分が開発の実行ファイルでなければ、それを同じ引数で起動し直す（戻らない）。
// 起動し直せなければ、自分のまま続ける
func useDev(root string) {
	_ = os.Setenv(home.EnvHome, filepath.Join(root, devHomeDir))
	if os.Getenv(reexecEnv) != "" {
		return
	}
	target, err := filepath.EvalSymlinks(devBinary(root))
	if err != nil {
		return
	}
	if self, err := os.Executable(); err == nil {
		if self, err = filepath.EvalSymlinks(self); err == nil && sameFile(self, target) {
			return
		}
	}
	_ = os.Setenv(reexecEnv, "1")
	reexec(target)
}

// sameFile は、a と b が同じファイルか
func sameFile(a, b string) bool {
	ia, err := os.Stat(a)
	if err != nil {
		return false
	}
	ib, err := os.Stat(b)
	return err == nil && os.SameFile(ia, ib)
}

// devPort は、利用者がポートを選んでいない開発の保管庫（.dev-home）の常駐が待つポート
const devPort = 5300

// devServerFlags は、開発の常駐を使うとき（リポジトリの根 root）の常駐の立て方: 開発の画面を配る web/dist（あれば）
func devServerFlags(root string) serverFlags {
	var f serverFlags
	if info, err := os.Stat(filepath.Join(root, "web", "dist")); err == nil && info.IsDir() {
		f.Web = filepath.Join(root, "web", "dist")
	}
	return f
}
