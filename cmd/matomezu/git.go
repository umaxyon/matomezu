package main

// 作業フォルダの git を読む所: MCP が添えるブランチ（gitBranch）と、ターンの終わりのフックが添える、ブランチにだけあるコミット（gitBranchOnly）

import (
	"context"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"os/exec"
	"strconv"
	"strings"
	"time"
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
