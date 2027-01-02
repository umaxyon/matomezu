package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"

	"github.com/alecthomas/kong"
)

const directTestEnv = "MATOMEZU_TEST_RUN_DIRECT"

// 疑似端末で包まない AI のプログラムは、引数・標準入出力・終わりの値がそのままで、入口の環境変数は継がれず、matomezu run のソケットは出来ない
func TestRunDirect(t *testing.T) {
	if name := os.Getenv(directTestEnv); name != "" {
		t.Fatal((runCmd{Program: name, Args: []string{"--resume", "a b", "--help"}}).Run())
	}
	t.Parallel()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"claude", "opencode"} {
		dir := t.TempDir()
		file, script := name, "#!/bin/sh\nread -r line\necho \"$line|$1|$2|$3|$#|$MATOMEZU_ENTRY_PID$MATOMEZU_PACKAGE_DIR|\"\nexit 7\n"
		if runtime.GOOS == "windows" {
			file, script = name+".cmd", "@echo off\r\nset /p line=\r\necho %line%^|%~1^|%~2^|%~3^|3^|%MATOMEZU_ENTRY_PID%%MATOMEZU_PACKAGE_DIR%^|\r\nexit /b 7\r\n"
		}
		if err := os.WriteFile(filepath.Join(dir, file), []byte(script), 0o700); err != nil {
			t.Fatal(err)
		}
		home := t.TempDir()
		cmd := exec.Command(self, "-test.run=^TestRunDirect$")
		cmd.Env = append(os.Environ(), directTestEnv+"="+name, "PATH="+dir, "HOME="+home, "USERPROFILE="+home, entryPIDEnv+"=1", packageDirEnv+"=x")
		cmd.Stdin = strings.NewReader("typed\n")
		out, err := cmd.CombinedOutput()
		var exit *exec.ExitError
		if !errors.As(err, &exit) || exit.ExitCode() != 7 || strings.TrimSpace(string(out)) != "typed|--resume|a b|--help|3||" {
			t.Errorf("%s: %v\n%s", name, err, out)
		}
		if left, _ := filepath.Glob(filepath.Join(home, ".matomezu", "run", "*")); len(left) > 0 {
			t.Errorf("%s: left %v", name, left)
		}
	}
}

// matomezu run の AI の名前のあとの引数は、matomezu にもある --help・--version も、利用者が書いた -- も、そのまま AI のプログラムに渡る。名前の前の物は matomezu の物
func TestRunPassesArguments(t *testing.T) {
	t.Parallel()
	for _, want := range [][]string{{"--help"}, {"--version"}, {"-h"}, {"-p", "x", "--model", "y"}, {"--", "--help"}, {"plugin", "list", "--help"}, nil} {
		got := cli{}
		parser, err := kong.New(&got, cliOptions()...)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := parser.Parse(endRunFlags(append([]string{"run", "claude"}, want...))); err != nil || !slices.Equal(got.Run.Args, want) {
			t.Errorf("%q: got %q, %v", want, got.Run.Args, err)
		}
	}
	if got := endRunFlags([]string{"run", "--help", "x"}); len(got) != 3 {
		t.Errorf("before the name: %q", got)
	}
}

// 端末のコマンドが無ければ、起動せず、端末版を入れるかアプリで開くよう伝える
func TestRunWithoutTheCommand(t *testing.T) {
	t.Setenv("PATH", t.TempDir())
	for _, name := range []string{"claude", "opencode", "antigravity"} {
		if err := (runCmd{Program: name}).Run(); err == nil || !strings.Contains(err.Error(), "desktop app") {
			t.Errorf("%s: %v", name, err)
		}
	}
}
