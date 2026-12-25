package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/home"
)

// 開発の常駐: .git のフォルダでも、作業ツリーの .git のファイル（gitdir と commondir）でも、共通のフォルダの隣の .dev-home を見つける。
// .dev-home の実行ファイルが無いリポジトリ・リポジトリの外は空
func TestDevRoot(t *testing.T) {
	repo := t.TempDir()
	write := func(path, text string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.MkdirAll(filepath.Join(repo, ".git", "worktrees", "w1"), 0o755); err != nil {
		t.Fatal(err)
	}
	sub := filepath.Join(repo, "web", "src")
	if err := os.MkdirAll(sub, 0o755); err != nil {
		t.Fatal(err)
	}
	tree := filepath.Join(t.TempDir(), "w1")
	write(filepath.Join(tree, ".git"), "gitdir: "+filepath.Join(repo, ".git", "worktrees", "w1")+"\n")
	write(filepath.Join(repo, ".git", "worktrees", "w1", "commondir"), "../..\n")
	relTree := filepath.Join(repo, "rel")
	write(filepath.Join(relTree, ".git"), "gitdir: ../.git/worktrees/w1\n")

	for _, dir := range []string{repo, sub, tree, relTree, ""} {
		if got := devRoot(dir); got != "" {
			t.Errorf("without .dev-home: devRoot(%q) = %q", dir, got)
		}
	}
	write(devBinary(repo), "")
	for _, dir := range []string{repo, sub, tree, relTree} {
		if got := devRoot(dir); got != repo {
			t.Errorf("devRoot(%q) = %q, want %q", dir, got, repo)
		}
	}
	if got := devRoot(t.TempDir()); got != "" {
		t.Errorf("outside a repository = %q", got)
	}
}

// Claude Code の monitor には CLAUDE_PROJECT_DIR が渡らないので、今いるフォルダで見る
func TestClaudeProjectDir(t *testing.T) {
	t.Setenv("CLAUDE_PROJECT_DIR", "/p")
	if got := claudeProjectDir(); got != "/p" {
		t.Errorf("with the env %q", got)
	}
	t.Setenv("CLAUDE_PROJECT_DIR", "")
	wd, _ := os.Getwd()
	if got := claudeProjectDir(); got != wd {
		t.Errorf("without the env %q, want %q", got, wd)
	}
}

// npm で配る版（version に版の番号が入った物）は、開いたフォルダに .dev-home の実行ファイルがあっても開発の常駐を使わない（よそのリポジトリの物を起動しない）
func TestDevRootOnlyInTheDevelopmentBuild(t *testing.T) {
	repo := t.TempDir()
	if err := os.MkdirAll(filepath.Join(repo, ".git"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(repo, devHomeDir), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(devBinary(repo), nil, 0o755); err != nil {
		t.Fatal(err)
	}
	if got := devRoot(repo); got != repo {
		t.Fatalf("development build: %q, want %q", got, repo)
	}
	saved := version
	t.Cleanup(func() { version = saved })
	version = "1.2.3"
	if got := devRoot(repo); got != "" {
		t.Errorf("released build: %q, want none", got)
	}
}

// 配る版が、開発の常駐のあるリポジトリの中で呼ばれたら知らせる（開発の版・リポジトリの外・MATOMEZU_HOME があるときは知らせない）
func TestDevNotUsedNote(t *testing.T) {
	repo := t.TempDir()
	if err := os.MkdirAll(filepath.Join(repo, ".git"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(repo, devHomeDir), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(devBinary(repo), nil, 0o755); err != nil {
		t.Fatal(err)
	}
	if got := devNotUsedNote(repo); got != "" {
		t.Fatalf("development build: %q", got)
	}
	saved := version
	t.Cleanup(func() { version = saved })
	version = "1.2.3"
	t.Setenv(home.EnvHome, "")
	if got := devNotUsedNote(repo); !strings.Contains(got, repo) || !strings.Contains(got, "1.2.3") {
		t.Errorf("released build in the repository: %q", got)
	}
	// MATOMEZU_HOME があれば、それが保管庫を決める（開発の常駐を指していることもある）ので知らせない
	t.Setenv(home.EnvHome, filepath.Join(repo, devHomeDir))
	if got := devNotUsedNote(repo); got != "" {
		t.Errorf("with MATOMEZU_HOME: %q", got)
	}
	t.Setenv(home.EnvHome, "")
	if got := devNotUsedNote(t.TempDir()); got != "" {
		t.Errorf("outside a repository: %q", got)
	}
}

// 開発の常駐のエンジンが、リポジトリの今の engine.js より前に作った物なら知らせる（pull のあとの作り直し忘れ）。
// 同じ印・常駐が印を書いていない・engine.js が無い・根が無い（配る版・リポジトリの外）ときは知らせない
func TestDevStaleNote(t *testing.T) {
	repo := t.TempDir()
	js := filepath.Join(repo, "internal", "engine", "engine.js")
	if err := os.MkdirAll(filepath.Dir(js), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(js, []byte("new engine"), 0o644); err != nil {
		t.Fatal(err)
	}
	now := engine.PrintOf([]byte("new engine"))
	old := engine.PrintOf([]byte("old engine"))
	for _, c := range []struct {
		name  string
		root  string
		s     *home.Server
		stale bool
	}{
		{"same engine", repo, &home.Server{Engine: now}, false},
		{"older engine", repo, &home.Server{Engine: old}, true},
		{"server that writes no print", repo, &home.Server{}, false},
		{"no engine.js", t.TempDir(), &home.Server{Engine: old}, false},
		{"no root", "", &home.Server{Engine: old}, false},
	} {
		got := devStaleNote(c.root, c.s)
		if c.stale != (got != "") {
			t.Errorf("%s: %q", c.name, got)
		}
		if c.stale && !strings.Contains(got, repo) {
			t.Errorf("%s: the note does not name the repository: %q", c.name, got)
		}
	}
}

// 開いているフォルダがリポジトリの外でも、開発の常駐の実行ファイル（リンク越しでも）から呼ばれたら開発の常駐を使う。
// 配る版・ほかの場所の実行ファイル・MATOMEZU_HOME があるときは使わない
func TestAgyDevRootFromExecutable(t *testing.T) {
	t.Setenv(home.EnvHome, "")
	repo, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	outside := t.TempDir()
	exe, other := devBinary(repo), filepath.Join(outside, "matomezu")
	if err := os.MkdirAll(filepath.Dir(exe), 0o755); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{exe, other} {
		if err := os.WriteFile(path, nil, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if got := agyDevRoot(outside, exe); got != repo {
		t.Errorf("the development binary: %q, want %q", got, repo)
	}
	link := filepath.Join(t.TempDir(), "matomezu")
	if err := os.Symlink(exe, link); err != nil {
		t.Logf("no symlinks here: %v", err)
	} else if got := agyDevRoot(outside, link); got != repo {
		t.Errorf("a link to the development binary: %q, want %q", got, repo)
	}
	if got := agyDevRoot(outside, other); got != "" {
		t.Errorf("another binary: %q, want none", got)
	}
	t.Setenv(home.EnvHome, outside)
	if got := agyDevRoot(outside, exe); got != "" {
		t.Errorf("with %s: %q, want none", home.EnvHome, got)
	}
	t.Setenv(home.EnvHome, "")
	saved := version
	t.Cleanup(func() { version = saved })
	version = "1.2.3"
	if got := agyDevRoot(outside, exe); got != "" {
		t.Errorf("released build: %q, want none", got)
	}
}

// Grok Build のアプリの入口は、開いているフォルダを見ずに、実行ファイルだけで開発の常駐を選ぶ。利用者が渡した MATOMEZU_HOME は変えない
func TestGrokDesktopDev(t *testing.T) {
	t.Setenv(home.EnvHome, "")
	t.Setenv(reexecEnv, "1")
	repo, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	exe, other := devBinary(repo), filepath.Join(t.TempDir(), "matomezu")
	if err := os.MkdirAll(filepath.Dir(exe), 0o755); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{exe, other} {
		if err := os.WriteFile(path, nil, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	dev, own := filepath.Join(repo, devHomeDir), t.TempDir()
	for _, c := range []struct{ name, exe, home, root, want string }{
		{"the development binary", exe, "", repo, dev},
		{"another binary", other, "", "", ""},
		{"a home the user gave", exe, own, "", own},
	} {
		t.Setenv(home.EnvHome, c.home)
		if got := grokDesktopDev(c.exe); got != c.root || os.Getenv(home.EnvHome) != c.want {
			t.Errorf("%s: root %q, home %q", c.name, got, os.Getenv(home.EnvHome))
		}
	}
}
