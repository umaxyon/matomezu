package main

import (
	"bytes"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/alecthomas/kong"

	opencodeprogram "github.com/umaxyon/matomezu/clients/opencode/program"
)

func helpOf(t *testing.T, args ...string) string {
	t.Helper()
	var out bytes.Buffer
	parser, err := kong.New(&cli{}, append(cliOptions(), kong.Writers(&out, &out), kong.Exit(func(int) { panic("exit") }))...)
	if err != nil {
		t.Fatal(err)
	}
	func() {
		defer func() { _ = recover() }()
		_, _ = parser.Parse(append(args, "--help"))
	}()
	return out.String()
}

// matomezu だけを打つと、標準出力に使い方を出して 0 で終わり、保管庫に触らない（常駐を立てない）
func TestNoArgumentsPrintsShortUsage(t *testing.T) {
	if os.Getenv("MATOMEZU_USAGE_CHILD") != "" {
		os.Args = os.Args[:1]
		main()
		os.Exit(0)
	}
	dir := filepath.Join(t.TempDir(), "vault")
	cmd := exec.Command(os.Args[0], "-test.run=^TestNoArgumentsPrintsShortUsage$")
	cmd.Env = append(os.Environ(), "MATOMEZU_USAGE_CHILD=1", "MATOMEZU_HOME="+dir)
	out, err := cmd.Output()
	if err != nil {
		t.Fatal(err)
	}
	if string(out) != shortUsage(typedName) {
		t.Errorf("printed %q", out)
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Errorf("the vault was touched: %v", err)
	}
}

// 手順には表の AI が全部出て、matomezu の行はそのまま打てる
func TestFirstStepsCommandsParse(t *testing.T) {
	t.Parallel()
	steps := firstSteps(func(name string) string { return name })
	for _, c := range aiClients {
		if !strings.Contains(steps, "     "+c.title+" ") {
			t.Errorf("%s is missing:\n%s", c.title, steps)
		}
	}
	commands := 0
	for _, l := range strings.Split(steps, "\n") {
		i := strings.Index(l, " matomezu ")
		if !strings.HasPrefix(l, "     ") || i < 0 {
			continue
		}
		parser, err := kong.New(&cli{}, cliOptions()...)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := parser.Parse(strings.Fields(l[i:])[1:]); err != nil {
			t.Errorf("%q: %v", l, err)
		}
		commands++
	}
	if commands < 2 {
		t.Errorf("%d matomezu commands in:\n%s", commands, steps)
	}
	if !strings.Contains(steps, "opencode plugin add matomezu-opencode\n") {
		t.Errorf("the opencode line:\n%s", steps)
	}
}

// --help の一覧に、部品の組は出ず、見えるコマンドはどれも組に入る
func TestHelpListsGroupedCommands(t *testing.T) {
	t.Parallel()
	parser, err := kong.New(&cli{}, cliOptions()...)
	if err != nil {
		t.Fatal(err)
	}
	help := helpOf(t)
	for _, c := range parser.Model.Children {
		listed := strings.Contains(help, "\n  "+c.Name+" ")
		if c.Tag.Has("part") && listed {
			t.Errorf("%s is listed", c.Name)
		}
		if !c.Hidden && (c.Group == nil || !listed) {
			t.Errorf("%s has no group or is not listed", c.Name)
		}
	}
	if strings.Contains(help, "Commands:") {
		t.Errorf("a heading without a group:\n%s", help)
	}
	if db := helpOf(t, "db"); !strings.Contains(db, "database.json") || !strings.Contains(db, "Commands:") {
		t.Errorf("db --help lost its details:\n%s", db)
	}
}

// --help の一覧の install-plugin は、入れられる物を折り返さずに並べる
func TestHelpTellsWhatInstallPluginTakes(t *testing.T) {
	t.Parallel()
	for _, l := range strings.Split(helpOf(t), "\n") {
		if !strings.HasPrefix(l, "  install-plugin ") {
			continue
		}
		for _, source := range []string{"folder", "zip", "npm", "URL"} {
			if !strings.Contains(l, source) {
				t.Errorf("%s is missing: %q", source, l)
			}
		}
		return
	}
	t.Error("install-plugin is not listed")
}

// plugin remove の --help は、外せる AI のプログラムの全部を、受ける別名も添えて並べる
func TestPluginRemoveHelpNamesEveryAI(t *testing.T) {
	t.Parallel()
	help := strings.Join(strings.Fields(helpOf(t, "plugin", "remove")), " ")
	for _, c := range aiClients {
		for _, name := range append([]string{c.name}, c.aliases...) {
			if !strings.Contains(help, name) {
				t.Errorf("%s is missing:\n%s", name, help)
			}
		}
	}
}

// AI のプログラムの名前を引数で受けるコマンドの --help は、受ける AI のプログラムの全部を、別名と、使える OS が限られるならその名前も添えて並べ、その名前だけを受ける
func TestHelpNamesTheAIProgramsEachCommandTakes(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		args  []string
		takes func(aiClient) bool
	}{
		{[]string{"run"}, withRun},
		{[]string{"plugin", "install"}, withPlugin},
		{[]string{"plugin-path"}, withPackageFolder},
	} {
		help := strings.Join(strings.Fields(helpOf(t, c.args...)), " ")
		for _, ai := range aiClients {
			for _, name := range append([]string{ai.name}, ai.aliases...) {
				parser, err := kong.New(&cli{}, cliOptions()...)
				if err != nil {
					t.Fatal(err)
				}
				_, err = parser.Parse(append(c.args, name))
				if takes := c.takes(ai); (err == nil) != takes || takes && !strings.Contains(help, name) {
					t.Errorf("%v %s: %v\n%s", c.args, name, err, help)
				}
			}
		}
	}
	list := strings.Join(strings.Fields(helpOf(t)), " ")
	for _, help := range []string{list, strings.Join(strings.Fields(helpOf(t, "run")), " ")} {
		if !strings.Contains(help, runnableAIs()) || !strings.Contains(help, "muse (on Windows)") {
			t.Errorf("run does not name every AI program:\n%s", help)
		}
	}
}

// 画面の「AI を参加させる」の Tips は、個人の指示を送る opencode だけが名乗る
func TestOnlyOpencodeTellsAboutPersonalInstructions(t *testing.T) {
	for _, p := range aiInstalls(func(name string) string { return name }) {
		if got, want := slices.Contains(p.tips, opencodeprogram.TipPersonalInstructions), p.name == "opencode"; got != want {
			t.Errorf("%s tells about personal instructions = %v, want %v", p.name, got, want)
		}
	}
}
