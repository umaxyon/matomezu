package server

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/umaxyon/matomezu/internal/plugin"
)

// bundledZip は、ex2 を版 version にして pack でまとめた zip
func bundledZip(t *testing.T, h *Hub, version string) []byte {
	t.Helper()
	src := copyDir(t, ex2Dir, func(name, text string) string {
		if name == plugin.ManifestFile {
			return strings.Replace(text, `"version": "1.0.0"`, `"version": "`+version+`"`, 1)
		}
		return text
	})
	out, err := plugin.Pack(src, filepath.Join(t.TempDir(), "ex2.zip"), h.engine.Modules())
	if err != nil {
		t.Fatal(err)
	}
	body, err := os.ReadFile(out)
	if err != nil {
		t.Fatal(err)
	}
	return body
}

// 同梱プラグイン: 画面から名指すと無効で入り、同梱から入れた物どうしは同じ所から来たと見て、有効のまま新しい版に入れ替わる。
// 画面に渡す様子は、入っていない・新しい版がある・入っている・ほかの所から入れた、の 4 つ。同じ id の zip が 2 つあれば読まない
func TestBundledPluginsAreInstalledFromTheScreen(t *testing.T) {
	t.Parallel()
	h, err := NewHub(joinStore(t), testEngine(t))
	if err != nil {
		t.Fatal(err)
	}
	h.SetPluginsDir(filepath.Join(t.TempDir(), "plugins"))
	old, newer := bundledZip(t, h, "1.0.0"), bundledZip(t, h, "1.1.0")
	if err := h.SetBundled(fstest.MapFS{"a.zip": {Data: old}, "b.zip": {Data: newer}}); err == nil {
		t.Fatal("two bundled zips of one id were read")
	}
	state := func() BundledState {
		t.Helper()
		files, _ := h.Plugins()
		list := h.BundledPlugins(files)
		if len(list) != 1 || list[0].ID != "ex2" || list[0].Title != "Example 2" {
			t.Fatalf("bundled plugins = %+v", list)
		}
		return list[0].State
	}
	if err := h.SetBundled(fstest.MapFS{"ex2-1.0.0.zip": {Data: old}, ".keep": {Data: []byte("x")}}); err != nil {
		t.Fatal(err)
	}
	if s := state(); s != BundledAbsent {
		t.Fatalf("before installing: %s", s)
	}
	if _, err := h.StageSource(plugin.Source{Kind: plugin.OriginBundled, ID: "ex3"}); !errors.Is(err, errNoBundled) {
		t.Fatalf("stage a bundled plugin that is not there = %v", err)
	}
	install := func() StagedPlugin {
		t.Helper()
		s, err := h.StageSource(plugin.Source{Kind: plugin.OriginBundled, ID: "ex2"})
		if err != nil {
			t.Fatal(err)
		}
		if s.Origin.Kind != plugin.OriginBundled {
			t.Fatalf("staged origin = %+v", s.Origin)
		}
		if err := h.InstallStaged(s.Staged, "ex2"); err != nil {
			t.Fatal(err)
		}
		return *s
	}
	install()
	if on := pluginStates(h); on["ex2"] {
		t.Fatalf("a bundled plugin was installed on: %v", on)
	}
	if s := state(); s != BundledInstalled {
		t.Fatalf("after installing: %s", s)
	}
	enablePlugins(t, h, `["ex2"]`)
	if err := h.SetBundled(fstest.MapFS{"ex2-1.1.0.zip": {Data: newer}}); err != nil {
		t.Fatal(err)
	}
	if s := state(); s != BundledNewer {
		t.Fatalf("with a newer bundled version: %s", s)
	}
	if s := install(); !s.SameOrigin || !s.KeepsOn || s.Change != plugin.VersionNewer {
		t.Fatalf("stage the newer bundled version = %+v", s)
	}
	if on := pluginStates(h); !on["ex2"] {
		t.Fatalf("the newer bundled version was installed off: %v", on)
	}
	if s := state(); s != BundledInstalled {
		t.Fatalf("after updating: %s", s)
	}
	if err := h.SetBundled(fstest.MapFS{"ex2-1.0.0.zip": {Data: old}}); err != nil {
		t.Fatal(err)
	}
	if s := state(); s != BundledInstalled {
		t.Fatalf("with an older bundled version: %s", s)
	}
	if _, err := h.InstallPlugin(pathSource(copyDir(t, ex2Dir, func(_, text string) string { return text })), true); err != nil {
		t.Fatal(err)
	}
	if s := state(); s != BundledElsewhere {
		t.Fatalf("installed from a folder: %s", s)
	}
}
