package main

// 作業フォルダの git を読む所: MCP が添えるブランチ（gitBranch）と、ターンの終わりのフックが添える、ブランチにだけあるコミット（gitBranchOnly）

import (
	"context"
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

// branchOnly は、ターンの終わりのフックが常駐へ添える、フォルダ dir の git のブランチ（POST /api/ai/context-use の branch）
type branchOnly struct {
	Branch string `json:"branch"` // ブランチの名前
	Head   string `json:"head"`   // ブランチの先頭のコミット
	Only   int    `json:"only"`   // ほかのローカルのブランチにもリモートの参照にも無い、そのブランチのコミットの数
}

// gitBranchOnly は、フォルダ dir の今のブランチと、ほかのローカルのブランチにもリモートの参照にも無いそのブランチのコミットの数。
// git が無い・リポジトリでない・ブランチに居ない（detached）・待ちきれないなら false（0 個とは分ける。分からなければ催促さない）
func gitBranchOnly(dir string) (branchOnly, bool) {
	if dir == "" {
		return branchOnly{}, false
	}
	branch, ok := gitOut(dir, "symbolic-ref", "--quiet", "--short", "HEAD")
	if !ok || branch == "" {
		return branchOnly{}, false
	}
	head, ok := gitOut(dir, "rev-parse", "--verify", "--quiet", "HEAD")
	if !ok || head == "" {
		return branchOnly{}, false
	}
	count, ok := gitOut(dir, "rev-list", "--count", "HEAD", "--not", "--exclude="+branch, "--branches", "--remotes")
	if !ok {
		return branchOnly{}, false
	}
	n, err := strconv.Atoi(count)
	if err != nil {
		return branchOnly{}, false
	}
	return branchOnly{Branch: branch, Head: head, Only: n}, true
}
