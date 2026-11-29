package launch

import (
	"os"
	"path/filepath"
	"strconv"
	"testing"
)

func TestCompareStamps(t *testing.T) {
	t.Parallel()
	in := Stamps{Reload: "r2", Restart: "m1"}
	cases := []struct {
		name       string
		loaded     Stamps
		installed  Stamps
		reloadable bool
		want       PluginUpdate
	}{
		{"same", in, in, true, UpdateNone},
		{"installed without stamps", in, Stamps{}, true, UpdateUnknown},
		{"loaded before stamps", Stamps{}, in, true, UpdateRestart},
		{"monitor changed", Stamps{Reload: "r2", Restart: "m0"}, in, true, UpdateRestart},
		{"reload part changed, mod reloads", Stamps{Reload: "r1", Restart: "m1"}, in, true, UpdateReload},
		{"reload part changed, old mod", Stamps{Reload: "r1", Restart: "m1"}, in, false, UpdateRestart},
	}
	for _, c := range cases {
		if got := CompareStamps(c.loaded, c.installed, c.reloadable); got != c.want {
			t.Errorf("%s: got %s, want %s", c.name, got, c.want)
		}
	}
}

// 今入っている場所は installed_plugins.json から引き、無ければ会話が読み込んだ場所の hooks.json を読む
func TestInstalledStamps(t *testing.T) {
	t.Parallel()
	hooks := func(dir, line string) {
		if err := os.MkdirAll(filepath.Join(dir, "hooks"), 0o755); err != nil {
			t.Fatal(err)
		}
		body := `{"hooks":{"UserPromptSubmit":[{"hooks":[{"type":"command","command":"` + line + `"}]}]}}`
		if err := os.WriteFile(filepath.Join(dir, "hooks", "hooks.json"), []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	config := t.TempDir()
	installed := filepath.Join(t.TempDir(), "0.3.0")
	loaded := filepath.Join(t.TempDir(), "0.2.0")
	hooks(installed, "matomezu claude-code hook prompt --reload-stamp r2 --restart-stamp m1")
	hooks(loaded, "matomezu claude-code hook prompt --reload-stamp r1 --restart-stamp m1")

	if got, ok := InstalledStamps(config, loaded); !ok || got != (Stamps{"r1", "m1"}) {
		t.Fatalf("without installed_plugins.json = %v %v", got, ok)
	}
	list := `{"plugins":{"` + PluginID + `":[{"scope":"user","installPath":` + strconv.Quote(installed) + `}]}}`
	if err := os.MkdirAll(filepath.Join(config, "plugins"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(config, "plugins", "installed_plugins.json"), []byte(list), 0o644); err != nil {
		t.Fatal(err)
	}
	if got, ok := InstalledStamps(config, loaded); !ok || got != (Stamps{"r2", "m1"}) {
		t.Fatalf("with installed_plugins.json = %v %v", got, ok)
	}
	hooks(installed, "matomezu claude-code hook prompt")
	if _, ok := InstalledStamps(config, loaded); ok {
		t.Fatal("an installed hooks.json without stamps was read")
	}
}
