package main

import (
	"bytes"
	"context"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"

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
		// 道具に最新を聞けば 2.0.0、入っている本体に版を聞けば 1.0.0 と答え、試しに入れるのは通る
		ask: func(_, _ string, args ...string) (string, error) {
			switch args[len(args)-1] {
			case "dist-tags.latest":
				return "2.0.0", nil
			case "version":
				return "1.0.0", nil
			}
			return "", nil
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
		// UTC ではもう 1 月 2 日
		now: func() time.Time { return time.Date(2027, 1, 1, 17, 0, 0, 0, time.FixedZone("", -8*60*60)) },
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
		if err := u.update(npmInstaller, true, "1.0.0", c.fromScreen, false); err != nil {
			t.Fatal(err)
		}
		if want := []string{"forget the pane keys", "npm install -g matomezu@2.0.0", c.call}; !reflect.DeepEqual(*ran, want) {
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
	if err := u.update(npmInstaller, true, "1.0.0", false, false); !errors.Is(err, failed) {
		t.Fatalf("err = %v", err)
	}
}

func TestUpdateDoesNotCallTheRestWhenTheInstallerFails(t *testing.T) {
	u, ran, _ := fakeUpdater(map[string]bool{"matomezu": true}, nil, false)
	u.run = func(name string, _ ...string) error {
		*ran = append(*ran, name)
		return errors.New("no network")
	}
	if err := u.update(npmInstaller, true, "1.0.0", false, false); err == nil {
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
	if err := u.update(installer{}, false, "1.0.0", false, false); err == nil {
		t.Fatal("updated")
	}
	if len(*ran) != 0 || !strings.Contains(out.String(), "npm install -g matomezu@2.0.0") {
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
			err := u.update(c.in, true, "1.0.0", false, false)
			if !errors.Is(err, c.fail) {
				t.Fatalf("err = %v", err)
			}
			want := "a stopped npm install left a folder that blocks the next one. To repair it:\n  1. Delete this folder: " + left + "\n  2. Run: npm install -g matomezu@2.0.0"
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
	const globalAgeAsked, globalStrictAsked = "-C /pnpm/global config get globalPackagesConfig.minimumReleaseAge", "-C /pnpm/global config get globalPackagesConfig.minimumReleaseAgeStrict"
	for _, c := range []struct {
		name   string
		answer map[string]string // 既定の答えから変える物。空の答えもある
		fail   string            // 失敗する問い
		want   string
	}{
		{"the user set no wait", nil, "", noWait + "2.0.0"},
		{"pnpm 10 answers node_modules", map[string]string{rootAsked: "/pnpm/global/node_modules"}, "", noWait + "2.0.0"},
		{"the user set a wait", map[string]string{ageAsked: "2880"}, "", refuse + "2.0.0"},
		{"the user set a wait that is not strict", map[string]string{ageAsked: "2880", strictAsked: "false"}, "", refuse + "2.0.0"},
		{"the user set only the strict wait", map[string]string{strictAsked: "true"}, "", refuse + "2.0.0"},
		{"the user set no wait and only that it is not strict", map[string]string{strictAsked: "false"}, "", noWait + "2.0.0"},
		{"the user set a wait only for global packages", map[string]string{globalAgeAsked: "10080"}, "", refuse + "2.0.0"},
		{"the user set only the strict wait for global packages", map[string]string{globalStrictAsked: "true"}, "", refuse + "2.0.0"},
		{"the user set for global packages only that it is not strict", map[string]string{globalStrictAsked: "false"}, "", noWait + "2.0.0"},
		{"pnpm cannot tell the wait for global packages", nil, globalAgeAsked, refuse + "2.0.0"},
		{"pnpm cannot tell the strict wait for global packages", nil, globalStrictAsked, refuse + "2.0.0"},
		{"pnpm answers nothing", map[string]string{ageAsked: ""}, "", refuse + "2.0.0"},
		{"pnpm answers no global folder", map[string]string{rootAsked: ""}, "", refuse + "2.0.0"},
		{"pnpm cannot tell the global folder", nil, rootAsked, refuse + "2.0.0"},
		{"pnpm cannot tell the wait", nil, ageAsked, refuse + "2.0.0"},
		{"pnpm cannot tell the strict wait", nil, strictAsked, refuse + "2.0.0"},
	} {
		t.Run(c.name, func(t *testing.T) {
			u, ran, out := fakeUpdater(map[string]bool{"matomezu": true}, nil, false)
			answers := map[string]string{rootAsked: "/pnpm/global", ageAsked: "undefined", strictAsked: "undefined", globalAgeAsked: "undefined", globalStrictAsked: "undefined"}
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
			if err := u.update(pnpm, true, "1.0.0", false, false); err != nil {
				t.Fatal(err)
			}
			if (*ran)[1] != c.want || !strings.Contains(out.String(), strings.TrimPrefix(c.want, "no input: ")) {
				t.Fatalf("ran %q, out %s; want %q", *ran, out, c.want)
			}
		})
	}
}

// 道具ごとに、最新を名指しして入れる。最新が分からなければ何も入れず、今の版より新しくなければ道具を流さない（どちらも、流すと古い版に戻ることがある）
func TestUpdateNeverInstallsAnOlderVersion(t *testing.T) {
	const forget, rest = "forget the pane keys", "/bin/matomezu update --placed --from=1.0.0"
	noNetwork := errors.New("no network")
	type updateCase struct {
		name     string
		told     string // 道具の答える最新
		toldErr  error
		asked    string // 自分で聞いた最新
		askedErr error
		noWait   bool
		want     []string
		err      string
	}
	installs := map[string][2]string{ // 入っているフォルダ → 入れるコマンドと、待たずに入れるコマンド（版の前まで）
		"/usr/lib/node_modules/matomezu":                                          {"npm install -g ", "npm install -g --before=2027-01-03 "},
		"/home/me/.volta/tools/image/packages/matomezu/lib/node_modules/matomezu": {"npm install -g ", "npm install -g --before=2027-01-03 "},
		"/home/me/.bun/install/global/node_modules/matomezu":                      {"bun add -g ", "bun add -g --minimum-release-age=0 "},
		"/home/me/.local/share/pnpm/global/5/node_modules/matomezu":               {"no input: pnpm add -g --config.minimum-release-age-strict=true ", "no input: pnpm add -g --config.minimum-release-age=0 "},
	}
	for dir, install := range installs {
		in, _ := installerFor(dir)
		cases := []updateCase{
			{"the tool tells it", "2.0.0", nil, "3.0.0", nil, false, []string{forget, install[0] + "matomezu@2.0.0", rest}, ""},
			{"without the wait", "2.0.0", nil, "3.0.0", nil, true, []string{forget, install[1] + "matomezu@2.0.0", rest}, ""},
		}
		// 残りは、道具によらない
		if dir == "/usr/lib/node_modules/matomezu" {
			cases = append(cases, []updateCase{
				{"the tool does not answer", "", noNetwork, "3.0.0", nil, false, []string{forget, install[0] + "matomezu@3.0.0", rest}, ""},
				{"the tool answers no version", "a notice\n2.0.0", nil, "3.0.0", nil, false, []string{forget, install[0] + "matomezu@3.0.0", rest}, ""},
				{"nobody tells it", "", noNetwork, "", noNetwork, false, nil, "matomezu could not find out the newest version, so nothing was changed."},
				{"nobody tells a version", "latest", nil, "latest", nil, false, nil, "matomezu could not find out the newest version, so nothing was changed."},
				{"the same version", "1.0.0", nil, "3.0.0", nil, false, []string{rest}, ""},
				{"the newest is older", "0.9.0", nil, "3.0.0", nil, false, []string{rest}, ""},
			}...)
		}
		for _, c := range cases {
			t.Run(in.name+": "+c.name, func(t *testing.T) {
				u, ran, _ := fakeUpdater(map[string]bool{"matomezu": true}, nil, false)
				u.output = func(string, ...string) (string, error) { return "/global", nil }
				u.ask = func(_, _ string, args ...string) (string, error) {
					if slices.Contains(args, "dist-tags.latest") {
						return c.told, c.toldErr
					}
					return "", nil
				}
				u.newest = func() (string, error) { return c.asked, c.askedErr }
				err := u.update(in, true, "1.0.0", false, c.noWait)
				if (err == nil) != (c.err == "") || err != nil && !strings.HasPrefix(err.Error(), c.err) {
					t.Fatalf("err = %v; want %q", err, c.err)
				}
				if got := *ran; !slices.Equal(got, c.want) {
					t.Fatalf("ran %q; want %q", got, c.want)
				}
			})
		}
	}
}

// 道具が断ったら、今の版が残っていると確かめてから、待ち時間の事と待たずに上げる打ち方を伝える
func TestUpdateTellsTheWaitWhenTheToolRefuses(t *testing.T) {
	pnpm, _ := installerFor("/home/me/.local/share/pnpm/global/5/node_modules/matomezu")
	bun, _ := installerFor("/home/me/.bun/install/global/node_modules/matomezu")
	refused := errors.New("exit status 1")
	told := func(tool string) string {
		return "\nmatomezu is still 1.0.0. If " + tool + " refused 2.0.0 because it is too new, the waiting time in your " + tool +
			" settings is the reason: run matomezu update again after it has passed, or run matomezu update --no-wait to update now."
	}
	for _, c := range []struct {
		name      string
		in        installer
		installed string // 道具が終わったあとの版
		dryRun    error  // 実行ファイルのパッケージを試しに入れた結果
		noWait    bool
		runs      bool
		want      string
	}{
		{"npm", npmInstaller, "1.0.0", nil, false, true, told("npm")},
		{"bun", bun, "1.0.0", nil, false, true, told("bun")},
		{"pnpm", pnpm, "1.0.0", nil, false, true, told("pnpm")},
		{"npm would leave the executable out", npmInstaller, "1.0.0", refused, false, false, told("npm")},
		{"bun would leave the executable out", bun, "1.0.0", refused, false, false, told("bun")},
		{"without the wait", npmInstaller, "1.0.0", refused, true, true, ""},
		{"the version is not the one before", npmInstaller, "", nil, false, true, ""},
	} {
		t.Run(c.name, func(t *testing.T) {
			u, ran, _ := fakeUpdater(map[string]bool{"matomezu": true}, nil, false)
			u.output = func(string, ...string) (string, error) { return "/global", nil }
			ask := u.ask
			u.ask = func(dir, name string, args ...string) (string, error) {
				switch {
				case slices.Contains(args, "--dry-run"):
					if want := executablePackage(runtime.GOOS, runtime.GOARCH) + "@2.0.0"; args[len(args)-1] != want {
						t.Errorf("tried %q; want %s", args, want)
					}
					// npm の試しに -g を付けると、Volta が本当に入れる
					prefix := slices.Index(args, "--prefix")
					if name == "pnpm" || name == "npm" && (slices.Contains(args, "-g") || prefix < 0 || !strings.HasPrefix(args[prefix+1], os.TempDir())) {
						t.Errorf("tried %s %q", name, args)
					}
					return "", c.dryRun
				case args[0] == "version":
					return c.installed, nil
				}
				return ask(dir, name, args...)
			}
			fail := func(name string, args ...string) error {
				*ran = append(*ran, name)
				return refused
			}
			u.run, u.runNoInput = fail, fail
			err := u.update(c.in, true, "1.0.0", false, c.noWait)
			if !errors.Is(err, refused) {
				t.Fatalf("err = %v", err)
			}
			if got := strings.Contains(err.Error(), "is still"); got != (c.want != "") || !strings.HasSuffix(err.Error(), c.want) {
				t.Fatalf("err = %v; want the end %q", err, c.want)
			}
			if runs := len(*ran) > 0; runs != c.runs {
				t.Fatalf("ran %q", *ran)
			}
		})
	}
}

func TestAskTellsATimeout(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("sleep が無い")
	}
	_, err := askWithin(50*time.Millisecond, "", "sleep", "10")
	if !errors.Is(err, context.DeadlineExceeded) || !strings.Contains(err.Error(), "sleep 10: no answer in 50ms") {
		t.Fatalf("err = %v", err)
	}
}

func TestExecutablePackage(t *testing.T) {
	for want, c := range map[string][2]string{
		"@matomezu/cli-win32-x64":    {"windows", "amd64"},
		"@matomezu/cli-darwin-arm64": {"darwin", "arm64"},
		"@matomezu/cli-linux-x64":    {"linux", "amd64"},
	} {
		if got := executablePackage(c[0], c[1]); got != want {
			t.Errorf("executablePackage(%q) = %s; want %s", c, got, want)
		}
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
			u.ask = func(string, string, ...string) (string, error) { return "", errors.New("the tool does not answer") }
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
