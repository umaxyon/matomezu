package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestGrokRefusesJoinOutsideRun(t *testing.T) {
	for _, c := range []struct {
		name    string
		args    []string
		outside bool
		refused bool
	}{
		{"in matomezu run", []string{"grok", "--no-leader"}, false, false},
		{"outside", []string{"grok"}, true, true},
		{"one turn in matomezu run", []string{"grok", "-p", "hi"}, false, true},
	} {
		if got := grokRefuseJoin(c.args, c.outside)("S1"); (got != nil) != c.refused {
			t.Errorf("%s: %v", c.name, got)
		}
	}
}

func TestGrokPluginStatus(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "installed-plugins", "grok-1")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "plugin.json"), []byte(`{"name":"matomezu","version":"1.2.3"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	list, _ := json.Marshal(map[string]any{"plugins": []any{map[string]any{"name": "matomezu", "path": dir, "enabled": true}}})
	if v, enabled, err := grokPluginStatus(list); v != "1.2.3" || !enabled || err != nil {
		t.Errorf("installed: %q %v %v", v, enabled, err)
	}
	if v, _, err := grokPluginStatus([]byte(`{"plugins":[]}`)); v != "" || err != nil {
		t.Errorf("none: %q %v", v, err)
	}
}
