package main

import (
	"bufio"
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/alecthomas/kong"
	"github.com/umaxyon/matomezu/clients/agenthook"
	codexprogram "github.com/umaxyon/matomezu/clients/codex/program"
	opencodeprogram "github.com/umaxyon/matomezu/clients/opencode/program"
)

// partLines は、testdata/part-lines.txt の、AI ごとの部品が呼んだ事のある行（matomezu の後ろを語に分けた物）
func partLines(t *testing.T) [][]string {
	t.Helper()
	f, err := os.Open(filepath.Join("testdata", "part-lines.txt"))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	var lines [][]string
	s := bufio.NewScanner(f)
	for s.Scan() {
		if line := strings.TrimSpace(s.Text()); line != "" && !strings.HasPrefix(line, "#") {
			lines = append(lines, strings.Fields(line))
		}
	}
	return lines
}

// parsePart は、コマンドの引数 args を、matomezu の入口と同じに読む（部品の呼ぶコマンドなら知らない引数を読み飛ばす）
func parsePart(t *testing.T, args []string) (partCall, error) {
	t.Helper()
	parser, err := kong.New(&cli{}, cliOptions()...)
	if err != nil {
		t.Fatal(err)
	}
	kept, call := partArgs(parser.Model, args)
	_, err = parser.Parse(kept)
	return call, err
}

// 出した部品の行は、今の matomezu でも、部品がこの先に足す引数が付いても読める（足した引数は読み飛ばす）
func TestPartLinesParse(t *testing.T) {
	for _, line := range partLines(t) {
		if call, err := parsePart(t, line); err != nil || len(call.skipped) != 0 || call.program == "" {
			t.Errorf("%q: %v, skipped %q", line, err, call.skipped)
		}
		future := append(slices.Clone(line), "--x-future=1", "--x-switch")
		if call, err := parsePart(t, future); err != nil || !slices.Equal(call.skipped, []string{"--x-future", "--x-switch"}) {
			t.Errorf("%q: %v, skipped %q", future, err, call.skipped)
		}
	}
}

// 今の部品の行は、出した部品の行の表に載っている（表は消さずに足すので、載っていれば後の版でも見張られる）
func TestPartLinesHaveTheCurrentLines(t *testing.T) {
	known := map[string]bool{}
	for _, l := range partLines(t) {
		known[strings.Join(l, " ")] = true
	}
	root := filepath.Join("..", "..", "clients")
	var current []string
	commands := func(file string, pick func([]byte) []string) {
		data, err := os.ReadFile(filepath.Join(root, file))
		if err != nil {
			t.Fatal(err)
		}
		current = append(current, pick(data)...)
	}
	hookCommands := func(data []byte) []string {
		var f struct {
			Hooks map[string][]struct {
				Hooks []struct {
					Command        string `json:"command"`
					CommandWindows string `json:"commandWindows"`
				} `json:"hooks"`
			} `json:"hooks"`
		}
		if err := json.Unmarshal(data, &f); err != nil {
			t.Fatal(err)
		}
		var out []string
		for _, groups := range f.Hooks {
			for _, g := range groups {
				for _, h := range g.Hooks {
					out = append(out, h.Command)
					if h.CommandWindows != "" {
						out = append(out, h.CommandWindows)
					}
				}
			}
		}
		return out
	}
	mcpArgs := func(data []byte) []string {
		var f struct {
			MCPServers map[string]struct {
				Command string   `json:"command"`
				Args    []string `json:"args"`
			} `json:"mcpServers"`
		}
		if err := json.Unmarshal(data, &f); err != nil {
			t.Fatal(err)
		}
		return []string{f.MCPServers["matomezu"].Command + " " + strings.Join(f.MCPServers["matomezu"].Args, " ")}
	}
	commands("claude-code/hooks/hooks.json", hookCommands)
	commands("claude-code/mcp-claude-code.json", mcpArgs)
	commands("codex/hooks/hooks.json", hookCommands)
	commands("codex/.mcp.json", mcpArgs)
	commands("grok/hooks/hooks.json", hookCommands)
	commands("grok/.mcp.json", mcpArgs)
	commands("muse/hooks/hooks.json", hookCommands)
	commands("muse/.mcp.json", mcpArgs)
	// Antigravity の hooks.json は、プラグインの名前の下にイベントごとの行を並べる（ツールのフックだけは matcher の組の下）
	commands("antigravity/hooks.json", func(data []byte) []string {
		type handler struct {
			Command string `json:"command"`
			Hooks   []struct {
				Command string `json:"command"`
			} `json:"hooks"`
		}
		var f map[string]map[string][]handler
		if err := json.Unmarshal(data, &f); err != nil {
			t.Fatal(err)
		}
		var out []string
		for _, events := range f {
			for _, handlers := range events {
				for _, h := range handlers {
					if h.Command != "" {
						out = append(out, h.Command)
					}
					for _, g := range h.Hooks {
						out = append(out, g.Command)
					}
				}
			}
		}
		return out
	})
	commands("antigravity/mcp_config.json", mcpArgs)
	// Antigravity のサイドカーは、sidecars/<id>/sidecar.json の command と args
	sidecars, err := filepath.Glob(filepath.Join(root, "antigravity", "sidecars", "*", "sidecar.json"))
	if err != nil || len(sidecars) == 0 {
		t.Fatalf("no Antigravity sidecar: %v", err)
	}
	for _, f := range sidecars {
		rel, _ := filepath.Rel(root, f)
		commands(rel, func(data []byte) []string {
			var s struct {
				Command string   `json:"command"`
				Args    []string `json:"args"`
			}
			if err := json.Unmarshal(data, &s); err != nil {
				t.Fatal(err)
			}
			return []string{s.Command + " " + strings.Join(s.Args, " ")}
		})
	}
	commands("claude-code/monitors/monitors.json", func(data []byte) []string {
		var f []struct {
			Command string `json:"command"`
		}
		if err := json.Unmarshal(data, &f); err != nil {
			t.Fatal(err)
		}
		var out []string
		for _, m := range f {
			out = append(out, m.Command)
		}
		return out
	})
	// mod が呼ぶ行（register.ts と open-choice.tsx の const X = ["matomezu", ...]。--session の後ろには会話の id を、watch-ack の後ろには知らせの値を入れる）
	modLines := func(data []byte) []string {
		var out []string
		for _, m := range regexp.MustCompile(`(?m)^const \w+ = \[("matomezu".*)\]$`).FindAllStringSubmatch(string(data), -1) {
			var argv []string
			if err := json.Unmarshal([]byte("["+m[1]+"]"), &argv); err != nil {
				t.Fatal(err)
			}
			if argv[len(argv)-1] == "--session" {
				argv = append(argv, "<id>")
			}
			if slices.Contains(argv, "open-choice") || slices.Contains(argv, "refresh-failed") {
				argv = append(argv, "--session=<id>")
			}
			if argv[len(argv)-2] == "--done" {
				argv = append(argv, "--tools=1")
			}
			if argv[len(argv)-1] == "watch-ack" {
				argv = append(argv, "--line=1", "--id=1", "--result=delivered")
			}
			out = append(out, strings.Join(argv, " "))
		}
		return out
	}
	commands("claude-code/hooks/register.ts", modLines)
	commands("claude-code/hooks/open-choice.tsx", modLines)
	// 部品の行から、matomezu の後ろを抜く（Codex のフックはシェルで包む: exec matomezu ...; と & $m.Source ...）
	call := regexp.MustCompile(`(?:^matomezu |exec matomezu |& \$m\.Source )([^;}]*)`)
	if len(current) < 10 {
		t.Fatalf("found only %d lines", len(current))
	}
	for _, c := range current {
		m := call.FindStringSubmatch(c)
		if m == nil {
			t.Errorf("%q does not call matomezu", c)
			continue
		}
		if line := strings.Join(strings.Fields(m[1]), " "); !known[line] {
			t.Errorf("%q is not in testdata/part-lines.txt", line)
		}
	}
}

// 人が打つコマンドは、知らない引数を断る
func TestPartArgsLeaveOtherCommands(t *testing.T) {
	if _, err := parsePart(t, []string{"version", "--x-future=1"}); err == nil {
		t.Fatal("version took an unknown flag")
	}
}

// 知っている引数の、空白で区切った値は残し、--の後ろは触らない
func TestPartArgsKeepValuesAndPassthrough(t *testing.T) {
	parser, err := kong.New(&cli{}, cliOptions()...)
	if err != nil {
		t.Fatal(err)
	}
	got, call := partArgs(parser.Model, []string{"claude-code", "refresh-due", "--session", "--x", "--y=1", "--", "--z"})
	if want := []string{"claude-code", "refresh-due", "--session", "--x", "--", "--z"}; !slices.Equal(got, want) || !slices.Equal(call.skipped, []string{"--y"}) {
		t.Fatalf("got %q skipped %q", got, call.skipped)
	}
}

// 部品の行を読めないとき: フックは話しかけと会話の始まりでだけ AI に原因と直し方を渡して 0、ほかのイベントは何も出さず 0。フックでない物は標準エラーに出して 1
func TestPartFailed(t *testing.T) {
	cases := []struct {
		name  string
		call  partCall
		event string
		code  int
		out   bool
		err   bool
	}{
		{"prompt", partCall{program: "claude-code", hook: true}, "UserPromptSubmit", 0, true, false},
		{"session start", partCall{program: "codex", hook: true}, "SessionStart", 0, true, false},
		{"stop", partCall{program: "claude-code", hook: true}, "Stop", 0, false, false},
		{"mcp", partCall{program: "claude-code"}, "", 1, false, true},
		{"opencode prompt", partCall{program: "opencode", hook: true}, "", 0, true, false},
	}
	for _, c := range cases {
		var out, errOut strings.Builder
		code := partFailed(c.call, []string{c.call.program, "hook", "x-future"}, os.ErrInvalid, func() agenthook.Input { return agenthook.Input{HookEventName: c.event} }, &out, &errOut)
		if code != c.code || (out.Len() > 0) != c.out || (errOut.Len() > 0) != c.err {
			t.Errorf("%s: code %d, out %q, err %q", c.name, code, out.String(), errOut.String())
		}
		if c.out && (!strings.Contains(out.String(), "x-future") || !strings.Contains(out.String(), "plugin uninstall") && !strings.Contains(out.String(), "plugin remove")) {
			t.Errorf("%s: out %q", c.name, out.String())
		}
		var split agenthook.TalkedSplit
		if c.call.program == "opencode" && (json.Unmarshal([]byte(out.String()), &split) != nil || !strings.Contains(split.ForAI, "x-future")) {
			t.Errorf("%s: not a split answer: %q", c.name, out.String())
		}
	}
}

// opencode の部品は、自分のフォルダを環境変数で渡し、その package.json の版がこの matomezu より新しければ知らせる（同じ版・開発の版は知らせない）
func TestNewerOpencodePart(t *testing.T) {
	was := version
	t.Cleanup(func() { version = was })
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "package.json"), []byte(`{"name":"matomezu-opencode","version":"1.2.0"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	t.Setenv(opencodeprogram.PluginRootEnv, root)
	t.Setenv("XDG_CONFIG_HOME", root)
	if err := os.MkdirAll(filepath.Join(root, "opencode"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "opencode", "opencode.json"), []byte(`{"plugins":["matomezu-opencode@1.2.0","matomezu-opencode"]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	call := partCall{program: "opencode", hook: true}
	for _, c := range []struct {
		self  string
		newer bool
	}{{"1.1.0", true}, {"1.2.0", false}, {devVersion, false}} {
		version = c.self
		m := call.newerPart()
		if (m != nil) != c.newer || m != nil && (m.PartVersion != "1.2.0" || !strings.Contains(m.Text(), "(`opencode plugin remove matomezu-opencode@1.2.0` and `opencode plugin remove matomezu-opencode`)")) {
			t.Errorf("matomezu %s: %+v", c.self, m)
		}
	}
}

// Codex の部品の版は中身から決まるので、matomezu の版より数が大きくても、部品のほうが新しいとしない。知らない引数があれば知らせる
func TestCodexPartVersionIsNotCompared(t *testing.T) {
	was := version
	t.Cleanup(func() { version = was })
	root := t.TempDir()
	manifest := filepath.Join(root, codexprogram.ManifestDir, "plugin.json")
	if err := os.MkdirAll(filepath.Dir(manifest), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(manifest, []byte(`{"name":"matomezu","version":"0.2.1+0123456789ab"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	t.Setenv(codexprogram.PluginRootEnvs[0], root)
	for _, self := range []string{"0.1.0", "0.0.0-lab.20261223", "0.3.0"} {
		version = self
		if m := (partCall{program: "codex", hook: true}).newerPart(); m != nil {
			t.Errorf("matomezu %s: %+v, want nothing to tell", self, m)
		}
		if m := (partCall{program: "codex", hook: true, skipped: []string{"--x-future"}}).newerPart(); m == nil || m.PartVersion != "0.2.1+0123456789ab" {
			t.Errorf("matomezu %s with an unknown flag: %+v, want the newer part", self, m)
		}
	}
}

// Grok Build のアプリは Claude Code に入れたプラグインも読む。そこに matomezu が見えると AI が選び間違えるので、アプリが先に読む説明ファイルで何も見せない。
// .mcp.json と mcp.json は、説明ファイルに関係なくアプリが読む
func TestClaudeCodePluginShowsNothingInTheGrokApp(t *testing.T) {
	const part = "../../clients/claude-code"
	for _, name := range []string{".mcp.json", "mcp.json"} {
		if _, err := os.Stat(filepath.Join(part, name)); err == nil {
			t.Errorf("the app reads %s of the Claude Code plugin", name)
		}
	}
	data, err := os.ReadFile(filepath.Join(part, ".cursor-plugin", "plugin.json"))
	if err != nil {
		t.Fatal(err)
	}
	var shown map[string]json.RawMessage
	if err := json.Unmarshal(data, &shown); err != nil {
		t.Fatal(err)
	}
	if _, ok := shown["mcpServers"]; ok || string(shown["skills"]) != "[]" || string(shown["hooks"]) != "{}" {
		t.Errorf("the app is shown something of the Claude Code plugin: %s", data)
	}
}
