package desktop

import (
	"os"
	"path/filepath"
	"testing"
)

func TestAppInstallAndRemove(t *testing.T) {
	a := App{t.TempDir()}
	if a.Exists() || a.Installed() {
		t.Fatal("an empty home has the app")
	}
	stale := filepath.Join(a.pluginDir(), "old.txt")
	if err := os.MkdirAll(a.pluginDir(), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(stale, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := a.Install(); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{".cursor-plugin/plugin.json", "mcp.json", "skills/matomezu-join/SKILL.md"} {
		if _, err := os.Stat(filepath.Join(a.pluginDir(), name)); err != nil {
			t.Error(err)
		}
	}
	if _, err := os.Stat(stale); err == nil {
		t.Error("a file of the old version stays")
	}
	if !a.Installed() || !a.hooks().Installed() {
		t.Error("not installed after Install")
	}
	if removed, err := a.Remove(); err != nil || !removed || a.Installed() {
		t.Errorf("Remove = %v, %v", removed, err)
	}
	if removed, err := a.Remove(); err != nil || removed {
		t.Errorf("second Remove = %v, %v", removed, err)
	}
}

func TestAppInstallLeavesUnreadableHooks(t *testing.T) {
	a := App{t.TempDir()}
	if err := os.MkdirAll(filepath.Dir(a.HooksPath()), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(a.HooksPath(), []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	if a.Install() == nil {
		t.Error("Install accepted hooks it cannot read")
	}
	if _, err := os.Stat(a.pluginDir()); err == nil {
		t.Error("the plugin was put although the hooks were not")
	}
}
