package main

import (
	"bytes"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/alecthomas/kong"
)

func TestInstallerFor(t *testing.T) {
	for _, c := range []struct {
		dir  string
		name string
		ok   bool
	}{
		{`C:\Users\a\AppData\Local\Volta\tools\image\packages\matomezu\node_modules\matomezu`, "Volta", true},
		{"/home/a/.volta/tools/image/packages/matomezu/lib/node_modules/matomezu", "Volta", true},
		{"/home/a/.local/share/pnpm/global/5/node_modules/matomezu", "pnpm", true},
		{"/home/a/.bun/install/global/node_modules/matomezu", "bun", true},
		{"/usr/local/lib/node_modules/matomezu", "npm", true},
		{`C:\Users\a\AppData\Roaming\npm\node_modules\matomezu`, "npm", true},
		{"/home/a/somewhere/matomezu", "", false},
		{"", "", false},
	} {
		in, ok := installerFor(c.dir)
		if ok != c.ok || in.name != c.name {
			t.Errorf("installerFor(%q) = %q, %v; want %q, %v", c.dir, in.name, ok, c.name, c.ok)
		}
	}
}

var npmInstaller, _ = installerFor("/usr/local/lib/node_modules/matomezu")

// fakeUpdater は、呼んだコマンドを並べて覚える updater。PATH には /bin/matomezu だけがあり、版を聞かれた物は 2.0.0 と答える
func fakeUpdater(found map[string]bool, plugins map[string]bool, opencode bool) (*updater, *[]string, *bytes.Buffer) {
	var ran []string
	out := &bytes.Buffer{}
	u := &updater{
		out: out,
		findProgram: func(name string) (string, error) {
			if found[name] {
				return "/bin/" + name, nil
			}
			return "", errors.New("not found")
		},
		findAll: func(string) []string { return []string{"/bin/matomezu"} },
		run: func(name string, args ...string) error {
			ran = append(ran, strings.Join(append([]string{name}, args...), " "))
			return nil
		},
		runNoInput: func(name string, args ...string) error {
			ran = append(ran, "no input: "+strings.Join(append([]string{name}, args...), " "))
			return nil
		},
		output: func(name string, args ...string) (string, error) {
			ran = append(ran, strings.Join(append([]string{name}, args...), " "))
			return "2.0.0", nil
		},
		pluginInstalled:         func(ai, _ string) bool { return plugins[ai] },
		installedWithoutProgram: func(aiClient) bool { return false },
		partsInstalled:          func(aiClient) bool { return opencode },
		restartServer: func() error {
			ran = append(ran, "restart the server")
			return nil
		},
		tellHooks:      func(aiClient, string) {},
		forgetPaneKeys: func() { ran = append(ran, "forget the pane keys") },
		newest:         func() (string, error) { return "2.0.0", nil },
	}
	return u, &ran, out
}

func TestUpdateHandsTheRestToTheNewVersion(t *testing.T) {
	for _, c := range []struct {
		fromScreen bool
		call       string
	}{
		{false, "/bin/matomezu update --placed --from=1.0.0"},
		{true, "/bin/matomezu update --placed --from=1.0.0 --from-screen"},
	} {
		u, ran, _ := fakeUpdater(map[string]bool{"matomezu": true, "claude": true}, map[string]bool{"claude": true}, true)
		if err := u.update(npmInstaller, true, "1.0.0", c.fromScreen); err != nil {
			t.Fatal(err)
		}
		if want := []string{"forget the pane keys", "npm install -g matomezu@latest", c.call}; !reflect.DeepEqual(*ran, want) {
			t.Fatalf("ran %q; want %q", *ran, want)
		}
	}
}

func TestUpdateFailsWhenTheNewVersionCouldNotDoTheRest(t *testing.T) {
	u, _, _ := fakeUpdater(map[string]bool{"matomezu": true}, nil, false)
	failed := errors.New("exit status 1")
	u.run = func(name string, _ ...string) error {
		if name == "/bin/matomezu" {
			return failed
		}
		return nil
	}
	if err := u.update(npmInstaller, true, "1.0.0", false); !errors.Is(err, failed) {
		t.Fatalf("err = %v", err)
	}
}

func TestUpdateDoesNotCallTheRestWhenTheInstallerFails(t *testing.T) {
	u, ran, _ := fakeUpdater(map[string]bool{"matomezu": true}, nil, false)
	u.run = func(name string, _ ...string) error {
		*ran = append(*ran, name)
		return errors.New("no network")
	}
	if err := u.update(npmInstaller, true, "1.0.0", false); err == nil {
		t.Fatal("updated")
	}
	if want := []string{"forget the pane keys", "npm"}; !reflect.DeepEqual(*ran, want) {
		t.Fatalf("ran %q; want %q", *ran, want)
	}
}

// リリースした matomezu と install.ps1 が呼ぶ形。直せない版が呼ぶので、ここの文字を変えて通さない
func TestTheCallsOfReleasedVersionsAreStillTaken(t *testing.T) {
	for _, c := range []struct {
		line string
		want updateCmd
	}{
		{"update --placed --from=1.0.0", updateCmd{Placed: true, From: "1.0.0"}},
		{"update --placed --from=1.0.0 --from-screen", updateCmd{Placed: true, From: "1.0.0", FromScreen: true}},
		{"update --placed", updateCmd{Placed: true}},
		{"update --from-screen", updateCmd{FromScreen: true}},
	} {
		var got cli
		parser, err := kong.New(&got, cliOptions()...)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := parser.Parse(strings.Fields(c.line)); err != nil {
			t.Fatalf("%s: %v", c.line, err)
		}
		if got.Update != c.want {
			t.Errorf("%s = %+v; want %+v", c.line, got.Update, c.want)
		}
	}
}

// install.ps1 からは前の版を聞かない。入れた道具を見分けられなくても進む
func TestTheRestGoesOnWithoutTheVersionBeforeAndTheInstaller(t *testing.T) {
	u, ran, out := fakeUpdater(map[string]bool{"matomezu": true}, nil, false)
	if err := u.finish(installer{}, "", "2.0.0"); err != nil {
		t.Fatal(err)
	}
	if (*ran)[len(*ran)-1] != "restart the server" || !strings.Contains(out.String(), "matomezu 2.0.0 is the newest.") {
		t.Fatalf("ran %q, out %s", *ran, out)
	}
}

func TestTheRestUpdatesThePluginsThenTheServer(t *testing.T) {
	u, ran, out := fakeUpdater(
		map[string]bool{"matomezu": true, "claude": true, "codex": true, "opencode": true},
		map[string]bool{"claude": true},
		true,
	)
	if err := u.finish(npmInstaller, "1.0.0", "2.0.0"); err != nil {
		t.Fatal(err)
	}
	want := []string{
		"forget the pane keys",
		"/bin/matomezu version",
		"/bin/matomezu plugin install claude",
		"opencode plugin add matomezu-opencode@2.0.0",
		"restart the server",
	}
	if !reflect.DeepEqual(*ran, want) {
		t.Fatalf("ran %q; want %q", *ran, want)
	}
	if !strings.Contains(out.String(), "from 1.0.0 to 2.0.0") {
		t.Fatalf("out = %s", out)
	}
}

func TestUpdateInstallsAPluginLeftWithoutItsProgram(t *testing.T) {
	u, ran, _ := fakeUpdater(map[string]bool{"matomezu": true}, nil, false)
	u.installedWithoutProgram = func(c aiClient) bool { return c.name == "antigravity" }
	if err := u.finish(npmInstaller, "1.0.0", "2.0.0"); err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(*ran, "/bin/matomezu plugin install agy") {
		t.Errorf("ran %q", *ran)
	}
}

func TestUpdateStopsWhenItCannotTellTheInstaller(t *testing.T) {
	u, ran, out := fakeUpdater(map[string]bool{"matomezu": true}, nil, false)
	if err := u.update(installer{}, false, "1.0.0", false); err == nil {
		t.Fatal("updated")
	}
	if len(*ran) != 0 || !strings.Contains(out.String(), "npm install -g matomezu@latest") {
		t.Fatalf("ran %q, out %s", *ran, out)
	}
}

func TestWithoutVoltaImages(t *testing.T) {
	sep := string(os.PathListSeparator)
	in := strings.Join([]string{"/home/a/.volta/tools/image/node/20.17.0/bin", "/home/a/.volta/bin", "/usr/bin"}, sep)
	if got, want := withoutVoltaImages(in), strings.Join([]string{"/home/a/.volta/bin", "/usr/bin"}, sep); got != want {
		t.Fatalf("got %q; want %q", got, want)
	}
}

func TestUpdateDoesNotInstallThePluginsWhileMatomezuOfOtherVersionsAreOnPath(t *testing.T) {
	u, ran, out := fakeUpdater(map[string]bool{"matomezu": true, "claude": true}, map[string]bool{"claude": true}, false)
	u.findAll = func(string) []string { return []string{"/old/bin/matomezu", "/bin/matomezu", "/broken/matomezu"} }
	output := u.output
	u.output = func(name string, args ...string) (string, error) {
		switch name {
		case "/old/bin/matomezu":
			return "1.0.0", nil
		case "/broken/matomezu":
			return "", errors.New("broken")
		}
		return output(name, args...)
	}
	if err := u.finish(npmInstaller, "1.0.0", "2.0.0"); err == nil {
		t.Fatal("updated")
	}
	for _, r := range *ran {
		if strings.Contains(r, "plugin install") {
			t.Fatalf("installed a plugin: %q", *ran)
		}
	}
	if (*ran)[len(*ran)-1] != "restart the server" {
		t.Fatalf("ran %q", *ran)
	}
	want := "matomezu of different versions are found on this machine. Update all of them:\n  /old/bin/matomezu update   (1.0.0)\n  /bin/matomezu update   (2.0.0)\n"
	if !strings.Contains(out.String(), want) {
		t.Fatalf("out = %s", out)
	}
}

// フックを止めているかは、部品を入れ直した AI のプログラムだけ、立て直したあとの常駐に知らせる
func TestUpdateTellsTheHooksAfterTheRestart(t *testing.T) {
	u, ran, _ := fakeUpdater(map[string]bool{"matomezu": true, "claude": true, "codex": true}, map[string]bool{"codex": true}, false)
	u.tellHooks = func(ai aiClient, executable string) { *ran = append(*ran, "tell "+ai.name+" "+executable) }
	if err := u.finish(npmInstaller, "1.0.0", "2.0.0"); err != nil {
		t.Fatal(err)
	}
	if got := (*ran)[len(*ran)-2:]; !slices.Equal(got, []string{"restart the server", "tell codex /bin/codex"}) {
		t.Fatalf("ran %q", *ran)
	}
}

// 止まった npm の残りがあると、入れ直しを断る npm がある。残りは消さずに、消すフォルダと打つコマンドを見せる
func TestUpdateTellsTheFolderAStoppedNpmLeft(t *testing.T) {
	pnpm, _ := installerFor("/home/me/.local/share/pnpm/global/5/node_modules/matomezu")
	for _, c := range []struct {
		name string
		in   installer
		left bool
		fail error
		told bool
	}{
		{"left", npmInstaller, true, errors.New("exit status 1"), true},
		{"nothing left", npmInstaller, false, errors.New("exit status 1"), false},
		{"npm did not fail", npmInstaller, true, nil, false},
		{"another tool", pnpm, true, errors.New("exit status 1"), false},
	} {
		t.Run(c.name, func(t *testing.T) {
			u, _, _ := fakeUpdater(map[string]bool{"matomezu": true}, nil, false)
			u.modules = t.TempDir()
			left := filepath.Join(u.modules, ".matomezu-AbCd1234")
			if c.left {
				if err := os.MkdirAll(left, 0o755); err != nil {
					t.Fatal(err)
				}
			}
			u.run = func(string, ...string) error { return c.fail }
			err := u.update(c.in, true, "1.0.0", false)
			if !errors.Is(err, c.fail) {
				t.Fatalf("err = %v", err)
			}
			want := "a stopped npm install left a folder that blocks the next one. To repair it:\n  1. Delete this folder: " + left + "\n  2. Run: npm install -g matomezu@latest"
			if told := err != nil && strings.HasSuffix(err.Error(), want); told != c.told {
				t.Fatalf("err = %v", err)
			}
			if _, err := os.Stat(left); c.left && err != nil {
				t.Fatal("the folder was removed")
			}
		})
	}
}

// pnpm での更新は、利用者の pnpm の設定に書かせず、利用者が決めた待ち時間も破らない: 待ちを外すのは、利用者が決めていないと分かったときだけ。
// ほかは待ちの中の版を断らせ、端末で「設定に書き足して入れるか」も聞かせない
func TestUpdateWithPnpmKeepsTheUsersSettings(t *testing.T) {
	pnpm, _ := installerFor("/home/me/.local/share/pnpm/global/5/node_modules/matomezu")
	const noWait = "no input: pnpm add -g --config.minimum-release-age=0 matomezu@"
	const refuse = "no input: pnpm add -g --config.minimum-release-age-strict=true matomezu@"
	const rootAsked, ageAsked, strictAsked = "root -g", "-C /pnpm/global config get minimumReleaseAge", "-C /pnpm/global config get minimumReleaseAgeStrict"
	for _, c := range []struct {
		name   string
		answer map[string]string // 既定の答えから変える物。空の答えもある
		fail   string            // 失敗する問い
		newest error
		want   string
	}{
		{"the user set no wait", nil, "", nil, noWait + "2.0.0"},
		{"pnpm 10 answers node_modules", map[string]string{rootAsked: "/pnpm/global/node_modules"}, "", nil, noWait + "2.0.0"},
		{"the user set a wait", map[string]string{ageAsked: "2880"}, "", nil, refuse + "2.0.0"},
		{"the user set a wait that is not strict", map[string]string{ageAsked: "2880", strictAsked: "false"}, "", nil, refuse + "2.0.0"},
		{"the user set only the strict wait", map[string]string{strictAsked: "true"}, "", nil, refuse + "2.0.0"},
		{"the user set no wait and only that it is not strict", map[string]string{strictAsked: "false"}, "", nil, noWait + "2.0.0"},
		{"pnpm answers nothing", map[string]string{ageAsked: ""}, "", nil, refuse + "2.0.0"},
		{"pnpm answers no global folder", map[string]string{rootAsked: ""}, "", nil, refuse + "2.0.0"},
		{"pnpm cannot tell the global folder", nil, rootAsked, nil, refuse + "2.0.0"},
		{"pnpm cannot tell the wait", nil, ageAsked, nil, refuse + "2.0.0"},
		{"pnpm cannot tell the strict wait", nil, strictAsked, nil, refuse + "2.0.0"},
		{"the registry does not answer", nil, "", errors.New("no network"), noWait + "latest"},
		{"the registry does not answer and the user set a wait", map[string]string{ageAsked: "2880"}, "", errors.New("no network"), refuse + "latest"},
	} {
		t.Run(c.name, func(t *testing.T) {
			u, ran, out := fakeUpdater(map[string]bool{"matomezu": true}, nil, false)
			u.newest = func() (string, error) { return "2.0.0", c.newest }
			answers := map[string]string{rootAsked: "/pnpm/global", ageAsked: "undefined", strictAsked: "undefined"}
			maps.Copy(answers, c.answer)
			u.output = func(name string, args ...string) (string, error) {
				asked := filepath.ToSlash(strings.Join(args, " "))
				answer, known := answers[asked]
				if name != "pnpm" || !known {
					t.Errorf("asked %s %s", name, asked)
				}
				if asked == c.fail {
					// 失敗しても出した字は読まない
					return answer, errors.New("exit status 1")
				}
				return answer, nil
			}
			if err := u.update(pnpm, true, "1.0.0", false); err != nil {
				t.Fatal(err)
			}
			if (*ran)[1] != c.want || !strings.Contains(out.String(), strings.TrimPrefix(c.want, "no input: ")) {
				t.Fatalf("ran %q, out %s; want %q", *ran, out, c.want)
			}
		})
	}
}

func TestTheRestFailsWhenTheInstallerLeftAnOlderVersion(t *testing.T) {
	const left = "matomezu 2.0.0 is out, but npm installed "
	for _, c := range []struct {
		name     string
		in       installer
		from, to string
		err      error
		want     string
		out      string
	}{
		{"not updated", npmInstaller, "1.0.0", "1.0.0", nil, left + "1.0.0.", ""},
		{"updated partway", npmInstaller, "1.0.0", "1.5.0", nil, left + "1.5.0.", "from 1.0.0 to 1.5.0"},
		{"newest", npmInstaller, "2.0.0", "2.0.0", nil, "", "matomezu 2.0.0 is the newest."},
		{"the registry does not answer", npmInstaller, "1.0.0", "1.0.0", errors.New("no network"), "", "matomezu 1.0.0 is the newest."},
		{"install.ps1", installer{name: "install.ps1", app: "/app/matomezu"}, "1.0.0", "1.0.0", nil, "", "matomezu 1.0.0 is the newest."},
		{"unknown installer", installer{}, "", "1.0.0", nil, "", "matomezu 1.0.0 is the newest."},
	} {
		t.Run(c.name, func(t *testing.T) {
			u, ran, out := fakeUpdater(map[string]bool{"matomezu": true}, nil, false)
			u.newest = func() (string, error) { return "2.0.0", c.err }
			got := ""
			if err := u.finish(c.in, c.from, c.to); err != nil {
				got = err.Error()
			}
			if got != c.want {
				t.Errorf("err = %q; want %q", got, c.want)
			}
			if !strings.Contains(out.String(), c.out) || (c.want != "" && strings.Contains(out.String(), "is the newest")) {
				t.Errorf("out = %s", out)
			}
			if (*ran)[len(*ran)-1] != "restart the server" {
				t.Errorf("ran %q", *ran)
			}
		})
	}
}
