package program

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"testing"
)

// フックが matomezu を見つけられないときの文は、hooks.json の 16 か所（sh と PowerShell）とも NotFoundMessage と同じ
func TestHooksShowTheNotFoundMessage(t *testing.T) {
	b, err := os.ReadFile("../hooks/hooks.json")
	if err != nil {
		t.Fatal(err)
	}
	var f struct {
		Hooks map[string][]struct {
			Hooks []struct {
				Command        string `json:"command"`
				CommandWindows string `json:"commandWindows"`
			} `json:"hooks"`
		} `json:"hooks"`
	}
	if err := json.Unmarshal(b, &f); err != nil {
		t.Fatal(err)
	}
	re := regexp.MustCompile(`\{"systemMessage":"([^"]*)"\}`)
	n := 0
	for event, groups := range f.Hooks {
		for _, g := range groups {
			for _, h := range g.Hooks {
				for _, c := range []string{h.Command, h.CommandWindows} {
					m := re.FindStringSubmatch(c)
					if m == nil || m[1] != NotFoundMessage {
						t.Errorf("%s: %q does not show NotFoundMessage", event, c)
					}
					n++
				}
			}
		}
	}
	if n != 16 {
		t.Errorf("checked %d commands, want 16", n)
	}
}

// Windows のフックは、npm が置く matomezu.ps1（PowerShell の既定の実行ポリシーで止まる）を通らず、実行ファイルの matomezu（.cmd・.exe）を呼ぶ
func TestWindowsHooksSkipThePowerShellScript(t *testing.T) {
	b, err := os.ReadFile("../hooks/hooks.json")
	if err != nil {
		t.Fatal(err)
	}
	var f struct {
		Hooks map[string][]struct {
			Hooks []struct {
				CommandWindows string `json:"commandWindows"`
			} `json:"hooks"`
		} `json:"hooks"`
	}
	if err := json.Unmarshal(b, &f); err != nil {
		t.Fatal(err)
	}
	for event, groups := range f.Hooks {
		for _, g := range groups {
			for _, h := range g.Hooks {
				if !strings.HasPrefix(h.CommandWindows, "$m = Get-Command matomezu -CommandType Application ") || !strings.Contains(h.CommandWindows, "& $m.Source codex hook ") {
					t.Errorf("%s: %q may run matomezu.ps1", event, h.CommandWindows)
				}
			}
		}
	}
}

// シェルが PATH の先頭に別の版を足しても、run から渡された場所だけを使う。
func TestCodexRunHookExecutable(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX hooks")
	}
	dir := t.TempDir()
	t.Setenv("CODEX_HOME", dir)
	t.Setenv("MATOMEZU_CODEX_EXE", "old")
	if err := PrepareRun(); err != nil {
		t.Fatal(err)
	}
	exe, err := os.Executable()
	if err != nil || os.Getenv("MATOMEZU_CODEX_EXE") != exe {
		t.Fatalf("launcher: %q, %v", os.Getenv("MATOMEZU_CODEX_EXE"), err)
	}

	blocked := filepath.Join(dir, "blocked")
	if err := os.WriteFile(blocked, []byte("#!/bin/sh\n"), 0600); err != nil {
		t.Fatal(err)
	}
	source := filepath.Join(dir, "my matomezu")
	for path, label := range map[string]string{source: "source", filepath.Join(dir, "matomezu"): "other"} {
		if err := os.WriteFile(path, []byte("#!/bin/sh\necho "+label+" \"$@\"\n"), 0700); err != nil {
			t.Fatal(err)
		}
	}
	b, err := os.ReadFile("../hooks/hooks.json")
	if err != nil {
		t.Fatal(err)
	}
	var f struct {
		Hooks map[string][]struct{ Hooks []struct{ Command string } }
	}
	if err := json.Unmarshal(b, &f); err != nil {
		t.Fatal(err)
	}
	for event, arg := range map[string]string{
		"UserPromptSubmit": "prompt", "SessionStart": "model",
		"PreToolUse": "pane", "PostToolUse": "context-use", "PermissionRequest": "context-use", "PostCompact": "context-use",
		"Stop": "stop", "Interrupt": "stop",
	} {
		command := f.Hooks[event][0].Hooks[0].Command
		for _, tc := range []struct{ name, path, want string }{
			{"run", source, "source codex hook " + arg},
			{"direct", "", "other codex hook " + arg},
			{"missing", source + ".gone", ""},
			{"empty", "", ""},
			{"relative", "matomezu", ""},
			{"directory", dir, ""},
			{"not executable", blocked, ""},
		} {
			cmd := exec.Command("/bin/sh", "-c", command)
			cmd.Env = []string{"PATH=" + dir}
			if tc.name != "direct" {
				cmd.Env = append(cmd.Env, "MATOMEZU_CODEX_EXE="+tc.path)
			}
			out, err := cmd.CombinedOutput()
			if err != nil {
				t.Fatalf("%s %s: %v %s", event, tc.name, err, out)
			}
			if tc.want != "" {
				if strings.TrimSpace(string(out)) != tc.want {
					t.Errorf("%s %s: %s", event, tc.name, out)
				}
				continue
			}
			var reply struct{ SystemMessage string }
			if json.Unmarshal(out, &reply) != nil || !strings.Contains(reply.SystemMessage, "/path/to/matomezu run codex resume") {
				t.Errorf("%s %s: %s", event, tc.name, out)
			}
		}
	}
}
