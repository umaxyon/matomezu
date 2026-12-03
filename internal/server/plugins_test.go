package server

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/plugin"
)

// 立つときから足す追加プラグインは、書庫を整えて確かめる前に組むので、その種類のレコードを「機能台帳に無い」としない（足さずに立てばする）
func TestPluginsGivenAtTheStartAreInTheFirstChecks(t *testing.T) {
	t.Parallel()
	const dir = "../../test/added-plugins/ex13"
	store := joinStore(t)
	_, first := newServerOn(t, Options{}, store)
	if _, err := first.LinkPlugin(dir); err != nil {
		t.Fatal(err)
	}
	if out, err := first.Perform(performOne("@matomezu/base:settings-set", json.RawMessage(`{"values":{"`+enabledPluginsSetting+`":["ex13"]}}`), nil)); err != nil || !out.OK {
		t.Fatalf("enable ex13 = %+v, %v", out, err)
	}
	if out, err := first.Perform(performOne("ex13:memo-add", json.RawMessage(`{"board":"b","text":"memo"}`), nil)); err != nil || !out.OK {
		t.Fatalf("memo-add = %+v, %v", out, err)
	}
	start := func(withPlugin bool) *Hub {
		t.Helper()
		eng, err := engine.New()
		if err != nil {
			t.Fatal(err)
		}
		var added []*plugin.Bundle
		if withPlugin {
			b, err := plugin.Build(dir, eng.Modules())
			if err != nil {
				t.Fatal(err)
			}
			b.Installed = true // 立つたびに無効に戻さない物
			added = append(added, b)
		}
		h, err := NewHub(store, eng, added...)
		if err != nil {
			t.Fatal(err)
		}
		return h
	}
	missing := func(h *Hub) []string {
		var out []string
		for _, lines := range h.recordLines {
			for _, line := range lines {
				if strings.HasPrefix(line, "W024") {
					out = append(out, line)
				}
			}
		}
		return out
	}
	if got := missing(start(false)); len(got) != 1 {
		t.Fatalf("started without the plugin: W024 = %v, want one", got)
	}
	h := start(true)
	if got := missing(h); len(got) != 0 {
		t.Fatalf("started with the plugin: W024 = %v", got)
	}
	if files, _ := h.Plugins(); len(files) != 1 || files[0].ID != "ex13" || files[0].Disabled {
		t.Fatalf("plugins = %+v", files)
	}
}
