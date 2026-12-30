package main

// 作業フォルダの git を読む所: MCP が添えるブランチ（gitBranch）と、ターンの終わりのフックが添える、ブランチにだけあるコミット（gitBranchOnly）と、フックが添える worktree を見分ける値（gitWorktree）と、
// 参加の頼みに添える、リポジトリがあるか（gitRepository）

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// gitWait は、git を 1 回呼ぶのを待つ長さ
const gitWait = time.Second

// gitOut は、フォルダ dir で git に args を渡して出た物（前後の空白を除く）。git が無い・失敗した・待ちきれないなら false
func gitOut(dir string, args ...string) (string, bool) {
	ctx, cancel := context.WithTimeout(context.Background(), gitWait)
	defer cancel()
	out, err := exec.CommandContext(ctx, "git", append([]string{"-C", dir}, args...)...).Output()
	if err != nil {
		return "", false
	}
	return strings.TrimSpace(string(out)), true
}

// liveGit は、git のコマンドで読む口
func liveGit() agenthook.GitPorts {
	return agenthook.GitPorts{BranchOnly: gitBranchOnly, Worktree: gitWorktree}
}

// gitBranchOnly は、フォルダ dir の今のブランチと、ほかのローカルのブランチにもリモートの参照にも無いそのブランチのコミットの数。
// git が無い・リポジトリでない・ブランチに居ない（detached）・待ちきれないなら false（0 個とは分ける。分からなければ催促さない）
func gitBranchOnly(dir string) (aiwire.TurnBranch, bool) {
	if dir == "" {
		return aiwire.TurnBranch{}, false
	}
	branch, ok := gitOut(dir, "symbolic-ref", "--quiet", "--short", "HEAD")
	if !ok || branch == "" {
		return aiwire.TurnBranch{}, false
	}
	head, ok := gitOut(dir, "rev-parse", "--verify", "--quiet", "HEAD")
	if !ok || head == "" {
		return aiwire.TurnBranch{}, false
	}
	count, ok := gitOut(dir, "rev-list", "--count", "HEAD", "--not", "--exclude="+branch, "--branches", "--remotes")
	if !ok {
		return aiwire.TurnBranch{}, false
	}
	n, err := strconv.Atoi(count)
	if err != nil {
		return aiwire.TurnBranch{}, false
	}
	return aiwire.TurnBranch{Branch: branch, Head: head, Only: n}, true
}

// gitWorktree は、フォルダ dir の Git の worktree を見分ける値。worktree ごとの git のフォルダ（最初の clone は <repo>/.git、
// 足した worktree は .git/worktrees/<名前>）のパスから作るので、同じ worktree の下のどのフォルダからでも同じ値になる。
// git が無い・リポジトリでない・待ちきれないなら false（分からなければ知らせない）
func gitWorktree(dir string) (aiwire.Worktree, bool) {
	if dir == "" {
		return aiwire.Worktree{}, false
	}
	gitDir, ok := gitOut(dir, "rev-parse", "--absolute-git-dir")
	if !ok || gitDir == "" {
		return aiwire.Worktree{}, false
	}
	if real, err := filepath.EvalSymlinks(gitDir); err == nil {
		gitDir = real
	}
	w := aiwire.Worktree{Local: worktreeDigest("local", gitDir)}
	if p, ok := windowsPathOf(gitDir, runtime.GOOS, drvfsMounts()); ok {
		w.Cross = worktreeDigest("cross", strings.ToLower(p))
	}
	return w, true
}

// gitRepository は、フォルダ dir が Git のリポジトリの中か（aiwire.RepositoryFound・RepositoryNone）。分からなければ空。
// git のコマンドは、入っていない・待ちきれないときと、リポジトリでないときを分けられないので、上へ .git（worktree ではファイル）を探す。
// HEAD の無い .git フォルダは、git と同じく数えずに上へ進む（Codex のサンドボックスなどが、空の .git フォルダを置くことがある）
func gitRepository(dir string) string {
	if !filepath.IsAbs(dir) {
		return ""
	}
	dir, err := filepath.EvalSymlinks(dir) // リポジトリの中を指すリンクで開いていても、指す先の親をたどる
	if err != nil {
		return ""
	}
	for {
		dotGit := filepath.Join(dir, ".git")
		info, err := os.Stat(dotGit)
		if err == nil && info.IsDir() {
			_, err = os.Lstat(filepath.Join(dotGit, "HEAD")) // HEAD は、まだ無いブランチを指すリンクのこともある
		}
		if err == nil {
			return aiwire.RepositoryFound
		}
		if !errors.Is(err, fs.ErrNotExist) {
			return ""
		}
		up := filepath.Dir(dir)
		if up == dir {
			return aiwire.RepositoryNone
		}
		dir = up
	}
}

// worktreeDigest は、種類 kind の値をパス path から短くした物
func worktreeDigest(kind, path string) string {
	sum := sha256.Sum256([]byte(kind + "\x00" + path))
	return hex.EncodeToString(sum[:12])
}

// drvfsMount は、WSL が Windows のドライブを置いた所: Linux の側の mount と、Windows の側の path（C:\ など）
type drvfsMount struct{ mount, path string }

// drvfsMounts は、WSL の上で、Windows のドライブを置いた所（/proc/mounts の drvfs の行）。WSL でなければ無い
func drvfsMounts() []drvfsMount {
	if runtime.GOOS != "linux" {
		return nil
	}
	b, err := os.ReadFile("/proc/mounts")
	if err != nil {
		return nil
	}
	return parseDrvfsMounts(string(b))
}

// parseDrvfsMounts は、/proc/mounts の中身 text から drvfs の行を読む（mount のパスの空白などは \040 のような 8 進で書かれる）
func parseDrvfsMounts(text string) []drvfsMount {
	var out []drvfsMount
	for _, line := range strings.Split(text, "\n") {
		f := strings.Fields(line)
		if len(f) < 4 || f[2] != "9p" {
			continue
		}
		var aname, path string
		for _, opt := range strings.Split(f[3], ",") {
			for _, part := range strings.Split(opt, ";") {
				if v, ok := strings.CutPrefix(part, "aname="); ok {
					aname = v
				} else if v, ok := strings.CutPrefix(part, "path="); ok {
					path = v
				}
			}
		}
		if aname == "drvfs" && path != "" {
			out = append(out, drvfsMount{mount: unescapeMount(f[1]), path: unescapeMount(path)})
		}
	}
	return out
}

// unescapeMount は、/proc/mounts の 8 進のエスケープ（\040 など）を戻す
func unescapeMount(s string) string {
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		if s[i] == '\\' && i+4 <= len(s) {
			if n, err := strconv.ParseUint(s[i+1:i+4], 8, 8); err == nil {
				b.WriteByte(byte(n))
				i += 3
				continue
			}
		}
		b.WriteByte(s[i])
	}
	return b.String()
}

// windowsPathOf は、OS goos の上のパス p を、Windows の書き方（C:\Users\... ）にした物。
// Windows ならドライブの上のときだけ、WSL なら Windows のドライブを置いた所 mounts の下のときだけ答える
func windowsPathOf(p, goos string, mounts []drvfsMount) (string, bool) {
	if goos == "windows" {
		if len(p) >= 3 && p[1] == ':' && (p[2] == '\\' || p[2] == '/') {
			return strings.ReplaceAll(p, "/", `\`), true
		}
		return "", false
	}
	for _, m := range mounts {
		rest, ok := strings.CutPrefix(p, m.mount)
		if !ok || (rest != "" && rest[0] != '/') {
			continue
		}
		return strings.TrimSuffix(m.path, `\`) + strings.ReplaceAll(rest, "/", `\`), true
	}
	return "", false
}
