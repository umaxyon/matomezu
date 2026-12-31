//go:build windows

package ptyrun

import (
	"encoding/json"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// npm の cmd-shim が書く .cmd（中のプログラムは pkg\ai.js か pkg\ai.exe）
const (
	headCRLF = "@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n"
	shimNode = headCRLF + "\r\nIF EXIST \"%dp0%\\node.exe\" (\r\n  SET \"_prog=%dp0%\\node.exe\"\r\n) ELSE (\r\n  SET \"_prog=node\"\r\n  SET PATHEXT=%PATHEXT:;.JS;=;%\r\n)\r\n\r\n" +
		"endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & \"%_prog%\"  \"%dp0%\\pkg\\ai.js\" %*\r\n"
	shimNodeExt = headCRLF + "\r\nIF EXIST \"%dp0%\\node.exe\" (\r\n  SET \"_prog=%dp0%\\node.exe\"\r\n) ELSE (\r\n  SET \"_prog=node\"\r\n)\r\n\r\n" +
		"endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & set PATHEXT=%PATHEXT:;.JS;=;% & \"%_prog%\"  \"%dp0%\\pkg\\ai.js\" %*\r\n"
	shimExe = headCRLF + "\"%dp0%\\pkg\\ai.exe\"   %*\r\n"
)

// shimFolder は、名前 name のフォルダに .cmd（中身 text）とファイル files を置き、.cmd の場所を返す
func shimFolder(t *testing.T, name, text string, files ...string) string {
	t.Helper()
	dir := filepath.Join(t.TempDir(), name)
	if err := os.MkdirAll(filepath.Join(dir, "pkg"), 0o700); err != nil {
		t.Fatal(err)
	}
	for _, file := range files {
		if err := os.MkdirAll(filepath.Dir(filepath.Join(dir, file)), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, file), nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	wrapper := filepath.Join(dir, "ai.cmd")
	if err := os.WriteFile(wrapper, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
	return wrapper
}

// 改行を含む引数も、npm の包みの中のプログラムに書いたとおりに届き、中の記号で別のコマンドが動かない
func TestStartNpmShimWithLineBreaks(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("needs node")
	}
	for name, text := range map[string]string{"node": shimNode, "node, PATHEXT": shimNodeExt} {
		wrapper := shimFolder(t, "a&b (100%)", text)
		dir := filepath.Dir(wrapper)
		js := `require("fs").writeFileSync(process.env.` + argsFile + `, JSON.stringify(process.argv.slice(2)))`
		if err := os.WriteFile(filepath.Join(dir, "pkg", "ai.js"), []byte(js), 0o600); err != nil {
			t.Fatal(err)
		}
		marker := filepath.Join(dir, "marker")
		args := []string{"one\ntwo", "a\r\nb", "c\rd", "\n", "", "\"\necho>" + marker, "x\" & echo>" + marker + "\n& echo>" + marker, "%PATH%\n!PATH! ^", "tail\\\n\\", "--eval\n1", "end"}
		got := filepath.Join(dir, "args.json")
		t.Setenv(argsFile, got)
		c, err := startChild(append([]string{wrapper}, args...), 80, 24)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		go func() { _, _ = io.Copy(io.Discard, c) }()
		code, err := c.wait()
		c.close()
		if err != nil || code != 0 {
			t.Errorf("%s: wait = %d, %v", name, code, err)
		}
		var told []string
		if b, err := os.ReadFile(got); err != nil {
			t.Errorf("%s: did not start: %v", name, err)
		} else if err := json.Unmarshal(b, &told); err != nil || !slices.Equal(told, args) {
			t.Errorf("%s: args = %q, want %q", name, told, args)
		}
		if _, err := os.Stat(marker); err == nil {
			t.Errorf("%s: a sign in an argument started another command", name)
		}
	}
}

// 改行を含む引数があるときに起こす物: npm の包みは中のプログラム、ほかの包みと、中のプログラムが決まらない包みは断る
func TestCommandLineWithLineBreaks(t *testing.T) {
	path := t.TempDir()
	node := filepath.Join(path, "node.exe")
	if err := os.WriteFile(node, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	real := filepath.Join(path, "real", "node.exe") // 中継の node が動かす node
	cases := []struct {
		name, text string
		files      []string
		path       string
		want       []string // 起こす物（包みのフォルダからの場所か、絶対の場所）。空なら断る
	}{
		{name: "node on PATH", text: shimNode, files: []string{`pkg\ai.js`}, path: path, want: []string{node, `pkg\ai.js`}},
		{name: "node on PATH, PATHEXT", text: shimNodeExt, files: []string{`pkg\ai.js`}, path: path, want: []string{node, `pkg\ai.js`}},
		{name: "node beside", text: shimNode, files: []string{`pkg\ai.js`, "node.exe"}, path: path, want: []string{"node.exe", `pkg\ai.js`}},
		{name: "exe", text: shimExe, files: []string{`pkg\ai.exe`}, path: path, want: []string{`pkg\ai.exe`}},
		{name: "LF only", text: strings.ReplaceAll(shimExe, "\r\n", "\n"), files: []string{`pkg\ai.exe`}, path: path, want: []string{`pkg\ai.exe`}},
		{name: "no node", text: shimNode, files: []string{`pkg\ai.js`}, path: t.TempDir()},
		{name: "no program", text: shimNode, path: path},
		{name: "not an exe", text: strings.ReplaceAll(shimExe, "ai.exe", "ai.cmd"), files: []string{`pkg\ai.cmd`}, path: path},
		{name: "variable in the place", text: strings.ReplaceAll(shimExe, "ai.exe", "%X%.exe"), files: []string{`pkg\%X%.exe`}, path: path},
		{name: "place not in ASCII", text: strings.ReplaceAll(shimExe, "ai.exe", "あ.exe"), files: []string{`pkg\あ.exe`}, path: path},
		{name: "node.exe beside is a folder", text: strings.ReplaceAll(shimNode, `pkg\ai.js`, `node.exe\ai.js`), files: []string{`node.exe\ai.js`}, path: path},
		{name: "added line", text: shimNode + "echo done\r\n", files: []string{`pkg\ai.js`}, path: path},
		{name: "option for node", text: strings.Replace(shimNode, `"%_prog%"  `, `"%_prog%" --no-warnings `, 1), files: []string{`pkg\ai.js`}, path: path},
		{name: "pnpm", text: "@SETLOCAL\r\n@IF EXIST \"%~dp0\\node.exe\" (\r\n  \"%~dp0\\node.exe\"  \"%~dp0\\pkg\\ai.js\" %*\r\n) ELSE (\r\n  @SET PATHEXT=%PATHEXT:;.JS;=;%\r\n  node  \"%~dp0\\pkg\\ai.js\" %*\r\n)\r\n", files: []string{`pkg\ai.js`}, path: path},
		{name: "plain", text: "@echo off\r\nnode \"%~dp0pkg\\ai.js\" %*\r\n", files: []string{`pkg\ai.js`}, path: path},
	}
	for _, c := range cases {
		wrapper := shimFolder(t, "with space", c.text, c.files...)
		t.Setenv("PATH", c.path)
		if c.want == nil {
			for _, arg := range []string{"one\ntwo", "one\rtwo"} {
				if got, err := commandLine([]string{wrapper, arg, "end"}); err == nil {
					t.Errorf("%s: started %q, want an error", c.name, got)
				} else if strings.Contains(err.Error(), "two") {
					t.Errorf("%s: the error tells the argument: %v", c.name, err)
				}
			}
		} else {
			want := slices.Clone(c.want)
			for i, word := range want {
				if !filepath.IsAbs(word) {
					want[i] = filepath.Join(filepath.Dir(wrapper), word)
				}
			}
			asked := ""
			got, err := npmShimCommand(wrapper, func(node string) (string, error) { asked = node; return real, nil })
			if len(want) == 2 {
				if asked != want[0] {
					t.Errorf("%s: asked %q where node is, want %q", c.name, asked, want[0])
				}
				want[0] = real
			}
			if err != nil || !slices.Equal(got, want) {
				t.Errorf("%s: starts %q, %v, want %q", c.name, got, err, want)
			}
		}
		if got, err := commandLine([]string{wrapper, "one", "two"}); err != nil || !strings.Contains(got, `\cmd.exe /d `) {
			t.Errorf("%s: without a line break: %q, %v", c.name, got, err)
		}
	}
}
