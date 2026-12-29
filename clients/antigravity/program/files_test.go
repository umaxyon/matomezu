package program

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/umaxyon/matomezu/clients/agentio"
)

func write(t *testing.T, path, text string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

func bundle(t *testing.T, version string, files ...string) string {
	dir := t.TempDir()
	write(t, filepath.Join(dir, "plugin.json"), `{"name":"matomezu","version":"`+version+`"}`)
	for _, f := range files {
		write(t, filepath.Join(dir, f), version)
	}
	return dir
}

func wantStatus(t *testing.T, f Files, version string, enabled bool) {
	t.Helper()
	v, on, err := f.Status()
	if err != nil || v != version || on != enabled {
		t.Fatalf("got %q %v %v, want %q %v", v, on, err, version, enabled)
	}
}

func TestFilesPlaceSwitchAndRemove(t *testing.T) {
	f := Files{Home: t.TempDir()}
	if f.Placed() || f.AppUsed() {
		t.Fatal("found in an empty home")
	}
	wantStatus(t, f, "", false)
	write(t, f.config(), `{"plugins":{"swarm":{"enabled":true}},"userSettings":{"a":12345678901234567890}}`)

	if err := f.Place(bundle(t, "1.0.0", "hooks.json", "sidecars/notices/sidecar.json", "old.json")); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f, "1.0.0", true)
	if err := f.SetEnabled(false); err != nil {
		t.Fatal(err)
	}
	if err := f.Place(bundle(t, "2.0.0", "hooks.json", "sidecars/notices/sidecar.json")); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f, "2.0.0", false) // 入れ直しても、利用者が無効にしたまま
	if _, err := os.Stat(filepath.Join(f.plugin(), "old.json")); err == nil {
		t.Error("a file of the old version stays")
	}
	if b, _ := os.ReadFile(filepath.Join(f.plugin(), "sidecars", "notices", "sidecar.json")); string(b) != "2.0.0" {
		t.Errorf("the sidecar is %q", b)
	}
	if err := f.SetEnabled(true); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f, "2.0.0", true)

	removed, err := f.Remove()
	if !removed || err != nil {
		t.Fatal(removed, err)
	}
	if _, err := os.Stat(f.plugin()); err == nil {
		t.Error("the folder stays")
	}
	settings, err := agentio.ReadJSONObject(f.config())
	if err != nil {
		t.Fatal(err)
	}
	plugins := settings["plugins"].(map[string]any)
	if plugins[PluginName] != nil || plugins["swarm"] == nil || settings["userSettings"] == nil {
		t.Errorf("settings: %v", settings)
	}
	if removed, err := f.Remove(); removed || err != nil {
		t.Error("removed twice", err)
	}
}

func TestFilesPlaceFollowsALinkedFolder(t *testing.T) {
	f := Files{Home: t.TempDir()}
	link := filepath.Join(t.TempDir(), "link")
	if err := os.Symlink(bundle(t, "1.0.0", "hooks.json"), link); err != nil {
		t.Skip(err)
	}
	if err := f.Place(link); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f, "1.0.0", true)
}

func TestFilesRemoveForgetsOnlyMatomezuInTheImportsOfAgy(t *testing.T) {
	f := Files{Home: t.TempDir()}
	if err := f.Place(bundle(t, "1.0.0")); err != nil {
		t.Fatal(err)
	}
	if f.KnownToAgy() {
		t.Error("known without the imports file")
	}
	write(t, f.imports(), `{"imports":[{"name":"other"},{"name":"matomezu"}]}`)
	if !f.KnownToAgy() {
		t.Error("not known")
	}
	if _, err := f.Remove(); err != nil {
		t.Fatal(err)
	}
	manifest, _ := agentio.ReadJSONObject(f.imports())
	if list := manifest["imports"].([]any); len(list) != 1 || f.KnownToAgy() {
		t.Errorf("imports: %v", list)
	}
}

func TestFilesRemoveCanBeRunAgainAfterAFailure(t *testing.T) {
	f := Files{Home: t.TempDir()}
	if err := f.Place(bundle(t, "1.0.0", "hooks.json")); err != nil {
		t.Fatal(err)
	}
	write(t, f.config(), "not JSON")
	if _, err := f.Remove(); err == nil || !f.Placed() {
		t.Fatal("not left for another try", err)
	}
	write(t, f.config(), "{}")
	if removed, err := f.Remove(); !removed || err != nil || f.Placed() {
		t.Fatal(removed, err)
	}
}
