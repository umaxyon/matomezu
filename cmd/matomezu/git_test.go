package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	claudeprogram "github.com/umaxyon/matomezu/clients/claude-code/program"
	"github.com/umaxyon/matomezu/internal/aiwire"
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

// gitWorktree は、同じ worktree の下のどのフォルダからでも同じ値を答え、別の worktree と別の clone には別の値を答え、リポジトリでないなら答えない
func TestGitWorktreeTellsWorktreesApart(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	root := t.TempDir()
	repo := filepath.Join(root, "repo")
	git := func(dir string, args ...string) {
		t.Helper()
		cmd := exec.Command("git", append([]string{"-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com"}, args...)...)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v %s", args, err, out)
		}
	}
	if _, ok := gitWorktree(root); ok {
		t.Fatal("not a repository: answered")
	}
	if err := os.MkdirAll(filepath.Join(repo, "web", "src"), 0o755); err != nil {
		t.Fatal(err)
	}
	git(repo, "init", "-q", "-b", "main")
	if w, ok := gitWorktree(repo); !ok || w.Local == "" {
		t.Fatal("a repository without a commit: not answered")
	}
	git(repo, "commit", "--allow-empty", "-q", "-m", "1")
	git(repo, "worktree", "add", "-q", filepath.Join(root, "wt"), "-b", "feat")
	git(root, "clone", "-q", repo, filepath.Join(root, "clone"))
	value := func(dir string) aiwire.Worktree {
		t.Helper()
		w, ok := gitWorktree(dir)
		if !ok || w.Local == "" {
			t.Fatalf("%s: not answered", dir)
		}
		return w
	}
	top := value(repo)
	if got := value(filepath.Join(repo, "web", "src")); got != top {
		t.Fatalf("a folder below the worktree: %+v, want %+v", got, top)
	}
	wt, clone := value(filepath.Join(root, "wt")), value(filepath.Join(root, "clone"))
	if wt.Local == top.Local || clone.Local == top.Local || wt.Local == clone.Local {
		t.Fatalf("other worktrees got the same value: %s %s %s", top.Local, wt.Local, clone.Local)
	}
}

// windowsPathOf は、WSL では Windows のドライブを置いた所の下だけを、Windows ではドライブの上だけを、Windows の書き方にする
// （WSL の /mnt/c/x と Windows の C:\x が、小文字にして同じになる）
func TestWindowsPathOfMatchesWSLAndWindows(t *testing.T) {
	mounts := parseDrvfsMounts("C:\\134 /mnt/c 9p rw,noatime,aname=drvfs;path=C:\\;uid=1000 0 0\n" +
		"none /mnt/wsl tmpfs rw 0 0\n" +
		"D:\\134 /mnt/my\\040disk 9p rw,aname=drvfs;path=D:\\;uid=1000 0 0\n" +
		"x /mnt/p 9p rw,aname=other;path=E:\\ 0 0\n")
	if len(mounts) != 2 || mounts[1].mount != "/mnt/my disk" {
		t.Fatalf("mounts: %+v", mounts)
	}
	cases := []struct {
		p, goos, want string
		ok            bool
	}{
		{"/mnt/c/Users/masa/wk/.git", "linux", `C:\Users\masa\wk\.git`, true},
		{"/mnt/my disk/r/.git", "linux", `D:\r\.git`, true},
		{"/mnt/cx/r/.git", "linux", "", false},
		{"/home/u/r/.git", "linux", "", false},
		{`C:\Users\Masa\wk\.git`, "windows", `C:\Users\Masa\wk\.git`, true},
		{"C:/Users/masa/wk/.git", "windows", `C:\Users\masa\wk\.git`, true},
		{`\\wsl.localhost\Ubuntu\home\u\.git`, "windows", "", false},
	}
	for _, c := range cases {
		got, ok := windowsPathOf(c.p, c.goos, mounts)
		if got != c.want || ok != c.ok {
			t.Errorf("windowsPathOf(%q, %s) = %q %v, want %q %v", c.p, c.goos, got, ok, c.want, c.ok)
		}
	}
	wsl, _ := windowsPathOf("/mnt/c/Users/masa/wk/.git", "linux", mounts)
	win, _ := windowsPathOf(`C:\Users\Masa\wk\.git`, "windows", nil)
	if worktreeDigest("cross", strings.ToLower(wsl)) != worktreeDigest("cross", strings.ToLower(win)) {
		t.Fatal("WSL and Windows got different values for the same folder")
	}
}

// gitRepository は、上のフォルダまで .git（worktree ではファイル）を探し、HEAD の無い .git フォルダは数えず、フォルダが読めなければ分からないと答える
func TestGitRepositoryLooksUpForDotGit(t *testing.T) {
	root := t.TempDir()
	mk := func(parts ...string) string {
		dir := filepath.Join(append([]string{root}, parts...)...)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		return dir
	}
	write := func(text string, parts ...string) {
		if err := os.WriteFile(filepath.Join(append([]string{root}, parts...)...), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	mk("repo", ".git")
	write("ref: refs/heads/main\n", "repo", ".git", "HEAD")
	mk("tree")
	write("gitdir: x", "tree", ".git")
	mk("empty", ".git")
	mk("repo", "empty", ".git")
	link := filepath.Join(root, "link")
	if err := os.Symlink(mk("repo", "a"), link); err != nil {
		link = mk("repo", "a") // Windows の、リンクを作る権限の無い利用者
	}
	for dir, want := range map[string]string{
		link:                        aiwire.RepositoryFound,
		mk("repo"):                  aiwire.RepositoryFound,
		mk("repo", "a", "b"):        aiwire.RepositoryFound,
		mk("tree", "a"):             aiwire.RepositoryFound,
		mk("plain", "a"):            aiwire.RepositoryNone,
		mk("empty", "a"):            aiwire.RepositoryNone,
		mk("repo", "empty", "a"):    aiwire.RepositoryFound, // 空の .git の上に、本物のリポジトリがある
		root:                        aiwire.RepositoryNone,  // 下にリポジトリがあるだけ
		filepath.Join(root, "gone"): "",
		"":                          "",
		"repo":                      "",
	} {
		if got := gitRepository(dir); got != want {
			t.Errorf("gitRepository(%q) = %q, want %q", dir, got, want)
		}
	}
}

// 作業フォルダを確かに教える AI のプログラムだけが、リポジトリがあるかを添える（ほかは分からないのまま）
func TestOnlyProgramsWithAKnownWorkFolderTellTheRepository(t *testing.T) {
	t.Setenv(claudeprogram.ProjectDirEnv, "")
	claude := claudeMCP("")
	if got := claude.repository()("S"); got != "" {
		t.Errorf("Claude Code without its project folder = %q", got)
	}
	t.Setenv(claudeprogram.ProjectDirEnv, t.TempDir())
	if got := claude.repository()("S"); got != aiwire.RepositoryNone {
		t.Errorf("Claude Code in a plain folder = %q", got)
	}
	antigravity, opencode := antigravityMCP("", "/work"), opencodeMCP(serverFlags{})
	if antigravity.repository() != nil || opencode.repository() != nil {
		t.Error("a program whose MCP may start elsewhere tells the repository")
	}
}
