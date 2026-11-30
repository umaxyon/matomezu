package server

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/plugin"
)

// 立つときに読めずに外した追加プラグインは、常駐が覚えて、画面の口（名乗った id とフォルダの名前）と AI の warning（W035。訳も）に出す。
// 変換できない物（matomezu.json の版が形に合わない）と、組むと失敗する物の両方
func TestDroppedPluginsAreRemembered(t *testing.T) {
	t.Parallel()
	dir := filepath.Join(t.TempDir(), "stamps")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	manifest := `{"id":"@foo/stamps","version":"one","engine":"engine.ts","ui":"ui.tsx"}`
	if err := os.WriteFile(filepath.Join(dir, plugin.ManifestFile), []byte(manifest), 0o644); err != nil {
		t.Fatal(err)
	}
	eng, err := engine.New()
	if err != nil {
		t.Fatal(err)
	}
	_, buildErr := plugin.Build(dir, eng.Modules())
	if buildErr == nil {
		t.Fatal("a manifest with a bad version was built")
	}
	broken := &plugin.Bundle{Dir: "/plugins/broken", Manifest: plugin.Manifest{ID: "@foo/broken", Version: "1.0.0"}, Engine: `throw new Error("boom")`}
	h, err := NewHub(joinStore(t), eng, broken)
	if err != nil {
		t.Fatal(err)
	}
	h.NoteDropped(dir, buildErr)

	got, err := h.PluginProblems()
	if err != nil {
		t.Fatal(err)
	}
	want := []DroppedPlugin{{ID: "@foo/broken", Folder: "broken"}, {ID: "@foo/stamps", Folder: "stamps"}}
	if !slices.Equal(got.Dropped, want) {
		t.Fatalf("dropped = %+v, want %+v", got.Dropped, want)
	}
	warnings := h.Warnings()
	for _, w := range []struct{ id, reason string }{{"@foo/broken", "boom"}, {"@foo/stamps", "semver"}} {
		if !slices.ContainsFunc(warnings, func(l string) bool {
			return strings.HasPrefix(l, "W035 "+w.id+":") && strings.Contains(l, w.reason)
		}) {
			t.Fatalf("warnings = %v, want W035 for %s with %q", warnings, w.id, w.reason)
		}
	}
	if files, _ := h.Plugins(); len(files) != 0 {
		t.Fatalf("plugins = %+v", files)
	}
}
