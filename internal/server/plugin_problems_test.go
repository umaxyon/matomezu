package server

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/plugin"
)

// 立つときに読めずに外した追加プラグインは、常駐が覚えて、画面の口（名乗った id とフォルダの名前）と AI の warning（W035。訳も）に出す。
// 変換できない物（matomezu.json の版が形に合わない）は外す。入口のコードが失敗する物も、無効の間はコードを動かさないので外さず、無効で組む
func TestDroppedPluginsAreRemembered(t *testing.T) {
	t.Parallel()
	dir := filepath.Join(t.TempDir(), "stamps")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	manifest := `{"id":"@foo/stamps","version":"one","title":"Stamps","pluginApi":"0.1.0","engine":"engine.ts","ui":"ui.tsx"}`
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
	broken := &plugin.Bundle{Dir: "/plugins/broken", Manifest: plugin.Manifest{ID: "@foo/broken", Version: "1.0.0", Title: "Broken"}, Engine: `throw new Error("boom")`}
	h, err := NewHub(joinStore(t), eng, broken)
	if err != nil {
		t.Fatal(err)
	}
	h.NoteDropped(dir, buildErr)

	got := h.PluginProblems()
	want := []DroppedPlugin{{ID: "@foo/stamps", Folder: "stamps"}}
	if !slices.Equal(got.Dropped, want) {
		t.Fatalf("dropped = %+v, want %+v", got.Dropped, want)
	}
	warnings := h.Warnings()
	for _, w := range []struct{ id, reason string }{{"@foo/stamps", "semver"}} {
		if !slices.ContainsFunc(warnings, func(l string) bool {
			return strings.HasPrefix(l, "W035 "+w.id+": added plugin in /") && strings.Contains(l, "could not be read when the host started") && strings.Contains(l, w.reason)
		}) {
			t.Fatalf("warnings = %v, want W035 for %s with %q", warnings, w.id, w.reason)
		}
	}
	if files, _ := h.Plugins(); len(files) != 1 || files[0].ID != "@foo/broken" || !files[0].Disabled || files[0].UI != nil {
		t.Fatalf("plugins = %+v", files)
	}
}

// 同じ id の別の版を 2 つ渡して立つと、あとの物は外す。組み直しても（設定の変更など）外したまま覚えている
func TestDroppedPluginOfTheSameIDStaysDropped(t *testing.T) {
	t.Parallel()
	const dir = "../../test/added-plugins/ex13"
	eng, err := engine.New()
	if err != nil {
		t.Fatal(err)
	}
	b, err := plugin.Build(dir, eng.Modules())
	if err != nil {
		t.Fatal(err)
	}
	old := *b
	old.Dir = "/plugins/ex13-old"
	h, err := NewHub(joinStore(t), eng, b, &old)
	if err != nil {
		t.Fatal(err)
	}
	dropped := func() []DroppedPlugin {
		t.Helper()
		return h.PluginProblems().Dropped
	}
	want := []DroppedPlugin{{ID: "ex13", Folder: "ex13-old"}}
	if got := dropped(); !slices.Equal(got, want) {
		t.Fatalf("dropped = %+v, want %+v", got, want)
	}
	if out, err := h.Perform(performOne("@matomezu/base:settings-set", json.RawMessage(`{"values":{"`+enabledPluginsSetting+`":["ex13"]}}`), nil)); err != nil || !out.OK {
		t.Fatalf("enable ex13 = %+v, %v", out, err)
	}
	if files, _ := h.Plugins(); len(files) != 1 || files[0].Disabled {
		t.Fatalf("plugins = %+v", files)
	}
	if got := dropped(); !slices.Equal(got, want) {
		t.Fatalf("dropped after enabling = %+v, want %+v", got, want)
	}
}

// 同じフォルダを足し直せたら、外した覚えは消える
func TestDroppedPluginIsForgottenWhenItsFolderIsAdded(t *testing.T) {
	t.Parallel()
	_, h := newServerOn(t, Options{}, joinStore(t))
	dir, err := filepath.Abs("../../test/added-plugins/ex13")
	if err != nil {
		t.Fatal(err)
	}
	h.NoteDropped(dir, errors.New("boom"))
	if _, err := h.LinkPlugin(dir); err != nil {
		t.Fatal(err)
	}
	got := h.PluginProblems()
	if len(got.Dropped) != 0 || slices.ContainsFunc(h.Warnings(), func(l string) bool { return strings.HasPrefix(l, "W035") }) {
		t.Fatalf("dropped = %+v, warnings = %v", got.Dropped, h.Warnings())
	}
}

// 利用者が無効にした追加プラグインは、そのタイプのページが読めない物のフォルダにあっても、問題に出さない（外したプラグインのは出す。server_test.go の TestAddsReplacesAndRemovesPluginsWhileRunning）
func TestDisabledPluginHasNoProblems(t *testing.T) {
	t.Parallel()
	_, h := newServerOn(t, Options{}, joinStore(t))
	if _, err := h.LinkPlugin("../../test/added-plugins/ex2"); err != nil {
		t.Fatal(err)
	}
	turnOn(t, h, "ex2")
	do := func(action, args string, on *engine.On) json.RawMessage {
		t.Helper()
		out, err := h.Perform(performOne(action, json.RawMessage(args), on))
		if err != nil || !out.OK {
			t.Fatalf("%s = %+v, %v", action, out, err)
		}
		return out.Result
	}
	var made struct{ Book string }
	_ = json.Unmarshal(do("@matomezu/base:book-create", `{"title":"F"}`, nil), &made)
	do("@matomezu/base:page-add", `{"type":"ex2:flow","title":"P"}`, &engine.On{Book: made.Book})
	do("@matomezu/base:settings-set", `{"values":{"`+enabledPluginsSetting+`":[]}}`, nil)
	if files, _ := h.Plugins(); len(files) != 1 || !files[0].Disabled {
		t.Fatalf("plugins = %+v", files)
	}
	if h.mu.Lock(); len(h.unreadableOwners) != 1 {
		t.Fatalf("owners kept = %v, want the page of ex2", h.unreadableOwners)
	}
	h.mu.Unlock()
	if got := h.PluginProblems().Owners; len(got) != 0 {
		t.Fatalf("owners while disabled = %+v", got)
	}
}

// 窓が見つけた置けなかったウィジェット（W016・W017）のプラグインも、定義の一部が効いていない物。窓が切れたら消える
func TestWindowWarnedPlugins(t *testing.T) {
	t.Parallel()
	_, h := newServerOn(t, Options{}, joinStore(t))
	c := h.Join("")
	w := `[{"code":"W016","plugin":"acme","params":{"widget":"acme:w","target":"acme:x","slot":"top"}},{"code":"W010","plugin":"other","params":{"layout":"l","kind":"widget","id":"other:w"}}]`
	if ok, err := h.SetWindowWarnings(c.id, json.RawMessage(w)); !ok || err != nil {
		t.Fatalf("set = %v %v", ok, err)
	}
	if got := h.PluginProblems().Warned; !slices.Equal(got, []string{"acme"}) {
		t.Fatalf("warned = %v", got)
	}
	h.Leave(c.conn)
	if got := h.PluginProblems().Warned; len(got) != 0 {
		t.Fatalf("warned after the window left = %v", got)
	}
}
