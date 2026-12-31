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
	"time"
)

// openToOthers は、フォルダ dir を、ほかの利用者（Everyone）も読めるようにする
func openToOthers(t *testing.T, dir string) {
	t.Helper()
	if out, err := exec.Command("icacls", dir, "/grant", "*S-1-1-0:(R)").CombinedOutput(); err != nil {
		t.Fatalf("icacls: %v %s", err, out)
	}
}

// 疑似端末の中で起動したプロセスの出力と終わりの値が取れ、大きさを変えられる
func TestStartChild(t *testing.T) {
	c, err := startChild([]string{"cmd.exe", "/d", "/c", "echo hello-conpty& exit 7"}, 80, 24)
	if err != nil {
		t.Fatal(err)
	}
	defer c.close()
	c.resize(100, 30)
	out := make(chan string)
	go func() {
		b, _ := io.ReadAll(c)
		out <- string(b)
	}()
	code, err := c.wait()
	if err != nil || code != 7 {
		t.Errorf("wait = %d, %v, want 7", code, err)
	}
	c.ended()
	select {
	case got := <-out:
		if !strings.Contains(got, "hello-conpty") || ownResize.MatchString(got) {
			t.Errorf("output = %q", got)
		}
	case <-time.After(10 * time.Second):
		t.Error("the output did not end")
	}
}

// argsFile は、TestTellArgs が受け取った引数を書くファイルを渡す環境変数
const argsFile = "MATOMEZU_TEST_ARGS_FILE"

// 包みから起動される側: -- のあとの引数を、頼まれたファイルに書く
func TestTellArgs(t *testing.T) {
	file := os.Getenv(argsFile)
	if file == "" {
		t.Skip("started by TestStartWrapper")
	}
	b, err := json.Marshal(os.Args[slices.Index(os.Args, "--")+1:])
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, b, 0o600); err != nil {
		t.Fatal(err)
	}
}

// npm の包み（.cmd）を通しても、引数は書いたとおりに届き、中の記号で別のコマンドが動かない
func TestStartWrapper(t *testing.T) {
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("MATOMEZU_TEST_WORD", "expanded")
	starts := map[string]string{"go": `"` + self + `" -test.run=^^TestTellArgs$ -- %*`}
	if node, err := exec.LookPath("node"); err == nil {
		starts["node"] = `"` + node + `" "%~dp0ai.js" %*`
	}
	for _, name := range []string{"plain", "with space", "a&b (100%)"} {
		for program, start := range starts {
			dir := filepath.Join(t.TempDir(), name)
			if err := os.MkdirAll(dir, 0o700); err != nil {
				t.Fatal(err)
			}
			wrapper := filepath.Join(dir, "ai.cmd")
			if err := os.WriteFile(wrapper, []byte("@ECHO off\r\n"+start+"\r\n"), 0o600); err != nil {
				t.Fatal(err)
			}
			js := `require("fs").writeFileSync(process.env.` + argsFile + `, JSON.stringify(process.argv.slice(2)))`
			if err := os.WriteFile(filepath.Join(dir, "ai.js"), []byte(js), 0o600); err != nil {
				t.Fatal(err)
			}
			marker := filepath.Join(dir, "marker")
			for _, args := range [][]string{
				{"--model", "gpt-5"},
				{"AとB&Cを直す"},
				{"a&echo>" + marker},
				{"a|b", "c<d", "e>f", "g^h", "(i)", "j;k,l=m"},
				{"two words & more", "", "end"},
				{"%MATOMEZU_TEST_WORD%", "100%", "!MATOMEZU_TEST_WORD!"},
				{`say "a b" c`, `one"two`, `tail\`, `with space\\`, `x\"y`, `"%MATOMEZU_TEST_WORD%"`},
				{`say "a & b" | c`, `"&x`, `one"&two`, `x\"&y`, "z & z"},
				{`one"two`, "a&echo>" + marker},
			} {
				line := name + strings.Join(args, "")
				if program == "go" && strings.Contains(line, `"`) && strings.ContainsAny(line, "&|") {
					continue // Go のプログラムは "" を " と読まない
				}
				got := filepath.Join(dir, "args.json")
				_ = os.Remove(got)
				t.Setenv(argsFile, got)
				c, err := startChild(append([]string{wrapper}, args...), 80, 24)
				if err != nil {
					t.Fatal(err)
				}
				go func() { _, _ = io.Copy(io.Discard, c) }()
				code, err := c.wait()
				c.close()
				if err != nil || code != 0 {
					t.Errorf("%s %s %q: wait = %d, %v", program, name, args, code, err)
				}
				var told []string
				if b, err := os.ReadFile(got); err != nil {
					t.Errorf("%s %s %q: did not start: %v", program, name, args, err)
				} else if err := json.Unmarshal(b, &told); err != nil || !slices.Equal(told, args) {
					t.Errorf("%s %s: args = %q, want %q", program, name, told, args)
				}
				if _, err := os.Stat(marker); err == nil {
					t.Fatalf("%s %s %q: a sign in an argument started another command", program, name, args)
				}
			}
		}
	}
}

// npm の包み（.cmd）は、今のフォルダ（利用者のプロジェクト）に cmd.exe が置いてあっても、Windows の cmd.exe で動く
func TestStartWrapperIgnoresAPlantedCmd(t *testing.T) {
	planted, wrapper := t.TempDir(), filepath.Join(t.TempDir(), "ai.cmd")
	other, err := os.ReadFile(filepath.Join(os.Getenv("SystemRoot"), "System32", "whoami.exe"))
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(planted, "cmd.exe"), other, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(wrapper, []byte("@echo off\r\necho the-wrapper-ran\r\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	// 在ると、Windows が今のフォルダを探さない（ふだんは無い）
	t.Setenv(noCurrentDir, "")
	os.Unsetenv(noCurrentDir)
	t.Chdir(planted)
	c, err := startChild([]string{wrapper, "x"}, 80, 24)
	if err != nil {
		t.Fatal(err)
	}
	defer c.close()
	out := make(chan string, 1)
	go func() {
		b, _ := io.ReadAll(c)
		out <- string(b)
	}()
	if _, err := c.wait(); err != nil {
		t.Fatal(err)
	}
	c.ended()
	select {
	case got := <-out:
		if !strings.Contains(got, "the-wrapper-ran") {
			t.Errorf("another cmd.exe ran: %q", got)
		}
	case <-time.After(10 * time.Second):
		t.Error("the output did not end")
	}
}

// npm の包みが名前だけで起動する node は、今のフォルダ（利用者のプロジェクト）に node.exe が置いてあっても、PATH の物が動く
func TestStartWrapperIgnoresAPlantedNode(t *testing.T) {
	planted, onPath, wrapper := t.TempDir(), t.TempDir(), filepath.Join(t.TempDir(), "ai.cmd")
	other, err := os.ReadFile(filepath.Join(os.Getenv("SystemRoot"), "System32", "whoami.exe"))
	if err != nil {
		t.Fatal(err)
	}
	for place, body := range map[string][]byte{
		filepath.Join(planted, "node.exe"): other,
		filepath.Join(onPath, "node.cmd"):  []byte("@echo the-node-on-path-ran\r\n"),
		wrapper:                            []byte("@echo off\r\nnode x\r\n"),
	} {
		if err := os.WriteFile(place, body, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("PATH", onPath+string(os.PathListSeparator)+os.Getenv("PATH"))
	t.Setenv(noCurrentDir, "")
	os.Unsetenv(noCurrentDir)
	t.Chdir(planted)
	c, err := startChild([]string{wrapper, "x"}, 80, 24)
	if err != nil {
		t.Fatal(err)
	}
	defer c.close()
	out := make(chan string, 1)
	go func() {
		b, _ := io.ReadAll(c)
		out <- string(b)
	}()
	if _, err := c.wait(); err != nil {
		t.Fatal(err)
	}
	c.ended()
	select {
	case got := <-out:
		if !strings.Contains(got, "the-node-on-path-ran") {
			t.Errorf("another node ran: %q", got)
		}
	case <-time.After(10 * time.Second):
		t.Error("the output did not end")
	}
}
