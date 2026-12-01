package server

import (
	"encoding/json"
	"path/filepath"
	"testing"

	"github.com/umaxyon/matomezu/internal/plugin"
)

// matomezu new-plugin が書く雛形は、そのままホストに足せて、例のアクションを行える
func TestScaffoldedPluginIsAddedAndPerforms(t *testing.T) {
	t.Parallel()
	dir := filepath.Join(t.TempDir(), "hello")
	if _, err := plugin.Scaffold(dir, "@someone/hello"); err != nil {
		t.Fatal(err)
	}
	_, h := newServerOn(t, Options{}, joinStore(t))
	if _, err := h.LinkPlugin(dir); err != nil {
		t.Fatal(err)
	}
	if out, err := h.Perform(performOne("@matomezu/base:settings-set", json.RawMessage(`{"values":{"`+enabledPluginsSetting+`":["@someone/hello"]}}`), nil)); err != nil || !out.OK {
		t.Fatalf("enable = %+v, %v", out, err)
	}
	if out, err := h.Perform(performOne("@someone/hello:note-add", json.RawMessage(`{"text":"hello"}`), nil)); err != nil || !out.OK {
		t.Fatalf("note-add = %+v, %v", out, err)
	}
}
