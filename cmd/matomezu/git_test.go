package main

import (
	"github.com/umaxyon/matomezu/internal/aiwire"
	"os/exec"
	"strings"
	"testing"
)

// gitBranchOnly は、ほかのローカルのブランチにもリモートの参照にも無いコミットを数え、ブランチに居ない・リポジトリでないなら分からないと答える
func TestGitBranchOnlyCountsCommitsNoOtherRefHas(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	dir := t.TempDir()
	git := func(args ...string) string {
		t.Helper()
		cmd := exec.Command("git", append([]string{"-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com"}, args...)...)
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("git %v: %v %s", args, err, out)
		}
		return strings.TrimSpace(string(out))
	}
	commit := func(msg string) { git("commit", "--allow-empty", "-q", "-m", msg) }
	check := func(name string, want aiwire.TurnBranch, wantOK bool) {
		t.Helper()
		got, ok := gitBranchOnly(dir)
		if ok != wantOK || got != want {
			t.Fatalf("%s: got %+v %v, want %+v %v", name, got, ok, want, wantOK)
		}
	}
	if _, ok := gitBranchOnly(dir); ok {
		t.Fatal("not a repository: answered")
	}
	git("init", "-q", "-b", "main")
	commit("1")
	head := func() string { return git("rev-parse", "HEAD") }
	check("only branch", aiwire.TurnBranch{Branch: "main", Head: head(), Only: 1}, true)
	git("switch", "-q", "-c", "feat/x")
	check("on main too", aiwire.TurnBranch{Branch: "feat/x", Head: head(), Only: 0}, true)
	commit("2")
	commit("3")
	check("two only here", aiwire.TurnBranch{Branch: "feat/x", Head: head(), Only: 2}, true)
	git("update-ref", "refs/remotes/origin/feat/x", "HEAD~1")
	check("one pushed", aiwire.TurnBranch{Branch: "feat/x", Head: head(), Only: 1}, true)
	git("branch", "integration", "HEAD")
	check("merged into another branch", aiwire.TurnBranch{Branch: "feat/x", Head: head(), Only: 0}, true)
	git("switch", "-q", "--detach", "HEAD")
	if _, ok := gitBranchOnly(dir); ok {
		t.Fatal("detached: answered")
	}
}
