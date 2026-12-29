package main

import (
	"bytes"
	"errors"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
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
		forgetPaneKeys: func() { ran = append(ran, "forget the pane keys") },
	}
	return u, &ran, out
}

func TestUpdateRunsTheInstallerThenThePluginsThenTheServer(t *testing.T) {
	u, ran, out := fakeUpdater(
		map[string]bool{"matomezu": true, "claude": true, "codex": true, "opencode": true},
		map[string]bool{"claude": true},
		true,
	)
	if err := u.update(npmInstaller, true, "1.0.0"); err != nil {
		t.Fatal(err)
	}
	want := []string{
		"forget the pane keys",
		"npm install -g matomezu@latest",
		"/bin/matomezu version",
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
	if err := u.update(installer{name: "npm", cmd: []string{"npm"}}, true, "1.0.0"); err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(*ran, "/bin/matomezu plugin install agy") {
		t.Errorf("ran %q", *ran)
	}
}

func TestUpdateStopsWhenItCannotTellTheInstaller(t *testing.T) {
	u, ran, out := fakeUpdater(map[string]bool{"matomezu": true}, nil, false)
	if err := u.update(installer{}, false, "1.0.0"); err == nil {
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
	if err := u.update(npmInstaller, true, "1.0.0"); err == nil {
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
