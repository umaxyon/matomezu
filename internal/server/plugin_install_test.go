package server

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/plugin"
	"github.com/umaxyon/matomezu/internal/storage"
)

const ex2Dir = "../../test/added-plugins/ex2"

// pluginStates は、足した追加プラグインの id → 有効か
func pluginStates(h *Hub) map[string]bool {
	files, _ := h.Plugins()
	on := map[string]bool{}
	for _, f := range files {
		on[f.ID] = !f.Disabled
	}
	return on
}

// enabledIDs は、利用者の設定の、有効にした追加プラグイン
func enabledIDs(t *testing.T, h *Hub) []string {
	t.Helper()
	h.mu.Lock()
	defer h.mu.Unlock()
	var s map[string]json.RawMessage
	var ids []string
	if len(h.settings) > 0 && string(h.settings) != "null" {
		if err := json.Unmarshal(h.settings, &s); err != nil {
			t.Fatal(err)
		}
	}
	if v, ok := s[enabledPluginsSetting]; ok {
		if err := json.Unmarshal(v, &ids); err != nil {
			t.Fatal(err)
		}
	}
	return ids
}

// settingOf は利用者の設定の項目 id の値（JSON。無ければ空）
func settingOf(t *testing.T, h *Hub, id string) string {
	t.Helper()
	h.mu.Lock()
	defer h.mu.Unlock()
	var s map[string]json.RawMessage
	if len(h.settings) > 0 && string(h.settings) != "null" {
		if err := json.Unmarshal(h.settings, &s); err != nil {
			t.Fatal(err)
		}
	}
	return string(s[id])
}

func enablePlugins(t *testing.T, h *Hub, ids string) {
	t.Helper()
	if out, err := h.Perform(performOne("@matomezu/base:settings-set", json.RawMessage(`{"values":{"`+enabledPluginsSetting+`":`+ids+`}}`), nil)); err != nil || !out.OK {
		t.Fatalf("enable %s = %+v, %v", ids, out, err)
	}
}

// 有効の追加プラグインを足し直す（入れ替える）と、無効に戻す。新しいコードは、利用者が有効にし直すまで動かさない
func TestAddingAPluginTurnsItOff(t *testing.T) {
	t.Parallel()
	eng := testEngine(t)
	h, err := NewHub(joinStore(t), eng)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := h.addFromDir(ex2Dir); err != nil {
		t.Fatal(err)
	}
	enablePlugins(t, h, `["ex2"]`)
	if on := pluginStates(h); !on["ex2"] {
		t.Fatalf("after enabling: %v", on)
	}
	// 入口のコードが動けば組めない物に替えても、動かさないので組めない訳は出ない
	throws := copyDir(t, ex2Dir, func(name, text string) string {
		if name == "index.ts" {
			return `throw new Error("the new code ran")` + "\n" + text
		}
		return text
	})
	if _, err := h.addFromDir(throws); err != nil {
		t.Fatal(err)
	}
	if on, ids, failed := pluginStates(h), enabledIDs(t, h), h.PluginProblems().Failed; on["ex2"] || len(ids) != 0 || len(failed) != 0 {
		t.Fatalf("after adding again: on = %v, enabled = %v, failed = %v", on, ids, failed)
	}
}

// 立つときに、--plugin の中身で入れ直した物は無効に戻し、ほかの入れた物は有効のまま組む
func TestReinstalledPluginsAreTurnedOffAtTheStart(t *testing.T) {
	t.Parallel()
	eng := testEngine(t)
	build := func(name string) *plugin.Bundle {
		b, err := plugin.Build("../../test/added-plugins/"+name, eng.Modules())
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	store := joinStore(t)
	if err := store.Apply(storage.Batch{Settings: &storage.UserBody{User: user, Body: json.RawMessage(`{"` + enabledPluginsSetting + `":["ex2","ex13"]}`)}}); err != nil {
		t.Fatal(err)
	}
	h, err := NewHubReinstalled(store, eng, []string{"ex2"}, build("ex2"), build("ex13"))
	if err != nil {
		t.Fatal(err)
	}
	if on, ids := pluginStates(h), enabledIDs(t, h); on["ex2"] || !on["ex13"] || !slices.Equal(ids, []string{"ex13"}) {
		t.Fatalf("on = %v, enabled = %v", on, ids)
	}
	saved, err := store.Settings(user)
	if err != nil || strings.Contains(string(saved), `"ex2"`) {
		t.Fatalf("saved settings = %s, %v", saved, err)
	}
}

// 立つときに、足せない追加プラグイン（同じ id の物）が混ざっていても、足せる物は足し、足せない物だけを外して理由を残す
func TestOnePluginThatCannotBeAddedDoesNotStopTheOthersAtTheStart(t *testing.T) {
	t.Parallel()
	eng := testEngine(t)
	build := func(dir string) *plugin.Bundle {
		b, err := plugin.Build(dir, eng.Modules())
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	store := joinStore(t)
	if err := store.Apply(storage.Batch{Settings: &storage.UserBody{User: user, Body: json.RawMessage(`{"` + enabledPluginsSetting + `":["ex2","ex13"]}`)}}); err != nil {
		t.Fatal(err)
	}
	same := copyDir(t, ex2Dir, func(_, text string) string { return text })
	h, err := NewHub(store, eng, build(ex2Dir), build(same), build("../../test/added-plugins/ex13"))
	if err != nil {
		t.Fatal(err)
	}
	ids := enabledIDs(t, h)
	slices.Sort(ids)
	if on := pluginStates(h); !on["ex2"] || !on["ex13"] || !slices.Equal(ids, []string{"ex13", "ex2"}) {
		t.Fatalf("on = %v, enabled = %v", on, ids)
	}
	dropped := h.PluginProblems().Dropped
	if len(dropped) != 1 || dropped[0].Folder != filepath.Base(same) {
		t.Fatalf("dropped = %+v; want only %s", dropped, same)
	}
}

// 入れると保管庫フォルダの plugins/<id> に写し（依存のパッケージと . で始まる物とシンボリックリンクは写さない）、無効で足す。入れ直すと無効に戻す。
// 外すと、有効の設定と、そのプラグインの種類のアノテーションを消し、写した物を消す
func TestInstallAndUninstallAPlugin(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	putBook(t, store, boxed)
	notes := `[{"id":"c1","annotation":"ex2:sticky","anchors":["a"],"props":{}},{"id":"c2","annotation":"@ex/notesx:sticky","anchors":["a"],"props":{}}]`
	if err := store.Apply(storage.Batch{Annotations: []storage.PageBody{{Page: "p1", Body: json.RawMessage(notes)}}}); err != nil {
		t.Fatal(err)
	}
	eng := testEngine(t)
	h, err := NewHub(store, eng)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := h.InstallPlugin(pathSource(ex2Dir), false); !errors.Is(err, errCannotInstall) {
		t.Fatalf("install without a vault = %v", err)
	}
	root := filepath.Join(t.TempDir(), "plugins")
	h.SetPluginsDir(root)
	src := copyDir(t, ex2Dir, func(_, text string) string { return text })
	for _, d := range []string{"node_modules/x", ".git"} {
		if err := os.MkdirAll(filepath.Join(src, d), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink(os.TempDir(), filepath.Join(src, "outside")); err != nil {
		t.Fatal(err)
	}
	id, err := h.InstallPlugin(pathSource(src), false)
	if err != nil || id != "ex2" {
		t.Fatalf("install = %q, %v", id, err)
	}
	dir := filepath.Join(root, "ex2")
	for _, name := range []string{"node_modules", ".git", "outside"} {
		if _, err := os.Lstat(filepath.Join(dir, name)); !os.IsNotExist(err) {
			t.Fatalf("%s was copied: %v", name, err)
		}
	}
	if _, err := os.Stat(filepath.Join(dir, plugin.ManifestFile)); err != nil {
		t.Fatal(err)
	}
	if on := pluginStates(h); len(on) != 1 || on["ex2"] {
		t.Fatalf("after installing: %v", on)
	}
	enablePlugins(t, h, `["ex2"]`)
	if _, err := h.InstallPlugin(pathSource(src), false); err != nil {
		t.Fatal(err)
	}
	if on, ids := pluginStates(h), enabledIDs(t, h); on["ex2"] || len(ids) != 0 {
		t.Fatalf("after installing again: on = %v, enabled = %v", on, ids)
	}
	// 写した物を読み、立つときに読む物と同じに足す
	if dirs, err := plugin.InstalledDirs(root); err != nil || !slices.Equal(dirs, []string{dir}) {
		t.Fatalf("installed dirs = %v, %v", dirs, err)
	}

	enablePlugins(t, h, `["ex2"]`)
	// UI マッピングの差分からも、そのプラグインのスロットと置いた物を消す
	mapping := `{"@matomezu/base:stage-bottom":{"order":["ex2:w","@matomezu/base:book-name"],"hidden":["ex2:w"]},"ex2:bar":{"order":["ex2:a"]}}`
	if out, err := h.Perform(performOne("@matomezu/base:settings-set", json.RawMessage(`{"values":{"@matomezu/base:ui-mapping-changes":`+mapping+`}}`), nil)); err != nil || !out.OK {
		t.Fatalf("set the mapping changes: %v %v", out, err)
	}
	if err := h.UninstallPlugin("ex2"); err != nil {
		t.Fatal(err)
	}
	if got := settingOf(t, h, "@matomezu/base:ui-mapping-changes"); got != `{"@matomezu/base:stage-bottom":{"order":["@matomezu/base:book-name"],"hidden":[]}}` {
		t.Fatalf("mapping changes after uninstalling = %s", got)
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatalf("the copy is left: %v", err)
	}
	if on, ids := pluginStates(h), enabledIDs(t, h); len(on) != 0 || len(ids) != 0 {
		t.Fatalf("after uninstalling: on = %v, enabled = %v", on, ids)
	}
	kept, err := store.Annotations()
	if err != nil || string(kept["p1"]) != `[{"id":"c2","annotation":"@ex/notesx:sticky","anchors":["a"],"props":{}}]` {
		t.Fatalf("annotations = %s, %v", kept["p1"], err)
	}
	if err := h.UninstallPlugin("ex2"); !errors.Is(err, errNoPlugin) {
		t.Fatalf("uninstall again = %v", err)
	}
	for _, bad := range []string{"../x", "@matomezu/base", "A"} {
		if err := h.UninstallPlugin(bad); err == nil || errors.Is(err, errNoPlugin) {
			t.Fatalf("uninstall %q = %v", bad, err)
		}
	}
}

// 有効の設定とアノテーションの書き込みを断られたら、エンジン・設定・アノテーション・写した物のどれも変えない（入れたまま動き続け、窓にも知らせない）
func TestUninstallChangesNothingWhenTheWriteIsRefused(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	putBook(t, store, boxed)
	notes := `[{"id":"c1","annotation":"ex2:sticky","anchors":["a"],"props":{}}]`
	if err := store.Apply(storage.Batch{Annotations: []storage.PageBody{{Page: "p1", Body: json.RawMessage(notes)}}}); err != nil {
		t.Fatal(err)
	}
	r := &refusing{Storage: store}
	eng := testEngine(t)
	h, err := NewHub(r, eng)
	if err != nil {
		t.Fatal(err)
	}
	root := filepath.Join(t.TempDir(), "plugins")
	h.SetPluginsDir(root)
	if _, err := h.InstallPlugin(pathSource(ex2Dir), false); err != nil {
		t.Fatal(err)
	}
	enablePlugins(t, h, `["ex2"]`)
	cleanup(t, h.CloseAll)
	c := h.Join("")
	cleanup(t, func() { h.Leave(c.conn) })
	<-c.ch // hello
	r.fail = true
	if err := h.UninstallPlugin("ex2"); err == nil {
		t.Fatal("uninstalled while the write is refused")
	}
	if on, ids := pluginStates(h), enabledIDs(t, h); !on["ex2"] || !slices.Equal(ids, []string{"ex2"}) {
		t.Fatalf("after a refused uninstall: on = %v, enabled = %v", on, ids)
	}
	if kept, err := store.Annotations(); err != nil || string(kept["p1"]) != notes {
		t.Fatalf("annotations = %s, %v", kept["p1"], err)
	}
	if dirs, err := plugin.InstalledDirs(root); err != nil || !slices.Equal(dirs, []string{filepath.Join(root, "ex2")}) {
		t.Fatalf("installed dirs = %v, %v", dirs, err)
	}
	if got := drained(c); len(got) != 0 {
		t.Fatalf("told the windows: %v", got)
	}
	// 書けるようになれば外せる（作業用のフォルダは残らない）
	r.fail = false
	if err := h.UninstallPlugin("ex2"); err != nil {
		t.Fatal(err)
	}
	if entries, err := os.ReadDir(root); err != nil || len(entries) != 0 {
		t.Fatalf("left in the vault: %v, %v", entries, err)
	}
}

// 合わない物は写さずに断り、前に入れた物はそのまま
func TestInstallRefusesAPluginThatDoesNotFit(t *testing.T) {
	t.Parallel()
	eng := testEngine(t)
	h, err := NewHub(joinStore(t), eng)
	if err != nil {
		t.Fatal(err)
	}
	root := filepath.Join(t.TempDir(), "plugins")
	h.SetPluginsDir(root)
	if _, err := h.InstallPlugin(pathSource(ex2Dir), false); err != nil {
		t.Fatal(err)
	}
	newer := copyDir(t, ex2Dir, func(name, text string) string {
		if name == plugin.ManifestFile {
			return strings.Replace(text, `"pluginApi": "0.1.0"`, `"pluginApi": "9.0.0"`, 1)
		}
		return text
	})
	if _, err := h.InstallPlugin(pathSource(newer), false); err == nil || !strings.Contains(err.Error(), "does not fit the plugin API") {
		t.Fatalf("install a plugin that does not fit = %v", err)
	}
	entries, err := os.ReadDir(root)
	if err != nil || len(entries) != 1 || entries[0].Name() != "ex2" {
		t.Fatalf("plugins folder = %v, %v", entries, err)
	}
	if b, err := plugin.Build(filepath.Join(root, "ex2"), eng.Modules()); err != nil || b.Manifest.PluginAPI != "0.1.0" {
		t.Fatalf("the installed plugin = %+v, %v", b, err)
	}
}

// 利用者が有効にしたのに組めない物は、立つときも有効の設定から外し（無効のまま）、訳を行の問題と W037 に出す。利用者が有効にし直せば、組み直して確かめる
func TestAPluginThatCannotBeAssembledIsTurnedOffWithItsReason(t *testing.T) {
	t.Parallel()
	eng := testEngine(t)
	build := func(name string) *plugin.Bundle {
		b, err := plugin.Build("../../test/added-plugins/"+name, eng.Modules())
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	undeclared := build("ex14") // ex9 の種類を書くが、依存先に書いていない（E326）
	undeclared.Manifest.Dependencies = nil
	store := joinStore(t)
	if err := store.Apply(storage.Batch{Settings: &storage.UserBody{User: user, Body: json.RawMessage(`{"` + enabledPluginsSetting + `":["ex9","ex14"]}`)}}); err != nil {
		t.Fatal(err)
	}
	h, err := NewHub(store, eng, build("ex9"), undeclared)
	if err != nil {
		t.Fatal(err)
	}
	check := func(when string) {
		t.Helper()
		on, ids, failed := pluginStates(h), enabledIDs(t, h), h.PluginProblems().Failed
		if !on["ex9"] || on["ex14"] || !slices.Equal(ids, []string{"ex9"}) || !strings.Contains(failed["ex14"], "E326") ||
			!slices.ContainsFunc(warningTexts(h), func(l string) bool { return strings.HasPrefix(l, "W037 ex14") }) {
			t.Fatalf("%s: on = %v, enabled = %v, failed = %v", when, on, ids, failed)
		}
	}
	check("at the start")
	if saved, err := store.Settings(user); err != nil || strings.Contains(string(saved), `"ex14"`) {
		t.Fatalf("saved settings = %s, %v", saved, err)
	}
	// ほかの設定が変わっても訳は残る
	if out, err := h.Perform(performOne("@matomezu/base:settings-set", json.RawMessage(`{"values":{"@matomezu/base:skin":"@matomezu/base:dark"}}`), nil)); err != nil || !out.OK {
		t.Fatalf("settings-set = %+v, %v", out, err)
	}
	check("after another setting")
	enablePlugins(t, h, `["ex9","ex14"]`)
	check("after turning it on again")
}

// 窓が組み込めなかった物は無効に戻す（アノテーションと写した物は残す）
func TestTheScreenDisablesAnInstalledPlugin(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	putBook(t, store, boxed)
	notes := `[{"id":"c1","annotation":"ex2:sticky","anchors":["a"],"props":{}}]`
	if err := store.Apply(storage.Batch{Annotations: []storage.PageBody{{Page: "p1", Body: json.RawMessage(notes)}}}); err != nil {
		t.Fatal(err)
	}
	eng := testEngine(t)
	h, err := NewHub(store, eng)
	if err != nil {
		t.Fatal(err)
	}
	root := filepath.Join(t.TempDir(), "plugins")
	h.SetPluginsDir(root)
	if _, err := h.InstallPlugin(pathSource(ex2Dir), false); err != nil {
		t.Fatal(err)
	}
	enablePlugins(t, h, `["ex2"]`)
	if _, err := h.DisablePlugin("ex2"); err != nil {
		t.Fatal(err)
	}
	if on, ids := pluginStates(h), enabledIDs(t, h); len(on) != 1 || on["ex2"] || len(ids) != 0 {
		t.Fatalf("after setting it aside: on = %v, enabled = %v", on, ids)
	}
	if kept, err := store.Annotations(); err != nil || string(kept["p1"]) != notes {
		t.Fatalf("annotations = %s, %v", kept["p1"], err)
	}
	if _, err := os.Stat(filepath.Join(root, "ex2")); err != nil {
		t.Fatalf("the copy is gone: %v", err)
	}
}

// 画面は、入れた追加プラグインを画面の口でアンインストールする（画面 cookie の無い頼みは断る）
func TestTheScreenUninstallsAnInstalledPlugin(t *testing.T) {
	t.Parallel()
	path := filepath.Join(t.TempDir(), "data.db")
	s, h := serveStore(t, path)
	h.SetPluginsDir(filepath.Join(t.TempDir(), "plugins"))
	if _, err := h.InstallPlugin(pathSource(ex2Dir), false); err != nil {
		t.Fatal(err)
	}
	if files, _ := h.Plugins(); len(files) != 1 {
		t.Fatalf("plugins = %+v", files)
	}
	if code, _ := send(t, "POST", s.URL+"/api/screen-plugins/uninstall", `{"id":"ex2"}`, map[string]string{"Cookie": ""}); code < 400 {
		t.Fatalf("uninstall without the screen cookie = %d", code)
	}
	if _, got := send(t, "POST", s.URL+"/api/screen-plugins/uninstall", `{"id":"ex2"}`, nil); got != `{"ok":true}` {
		t.Fatalf("uninstall = %s", got)
	}
	if files, _ := h.Plugins(); len(files) != 0 {
		t.Fatalf("plugins after uninstalling = %+v", files)
	}
}

// アンインストールの確かめ: 画面の口は、そのプラグインが足した種類のアノテーションの数と、移る物・止まる物を書かずに答える。
// 入れていない id は断る
func TestTheScreenAsksWhatUninstallingChanges(t *testing.T) {
	t.Parallel()
	path := filepath.Join(t.TempDir(), "data.db")
	store, err := storage.OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	putBook(t, store, boxed)
	notes := `[{"id":"c1","annotation":"ex2:sticky","anchors":["a"],"props":{}},{"id":"c2","annotation":"ex2:sticky","anchors":["a"],"props":{}}]`
	if err := store.Apply(storage.Batch{Annotations: []storage.PageBody{{Page: "p1", Body: json.RawMessage(notes)}}}); err != nil {
		t.Fatal(err)
	}
	store.Close()
	s, h := serveStore(t, path)
	root := filepath.Join(t.TempDir(), "plugins")
	h.SetPluginsDir(root)
	if _, err := h.InstallPlugin(pathSource(ex2Dir), false); err != nil {
		t.Fatal(err)
	}
	enablePlugins(t, h, `["ex2"]`)
	if code, _ := send(t, "POST", s.URL+"/api/screen-plugins/if-uninstalled", `{"id":"ex2"}`, map[string]string{"Cookie": ""}); code < 400 {
		t.Fatalf("if-uninstalled without the screen cookie = %d", code)
	}
	if _, got := send(t, "POST", s.URL+"/api/screen-plugins/if-uninstalled", `{"id":"ex2"}`, nil); got != `{"annotations":2,"moved":[],"ok":true,"stops":[]}` {
		t.Fatalf("if-uninstalled = %s", got)
	}
	if on := pluginStates(h); !on["ex2"] {
		t.Fatalf("asking changed the plugins: %v", on)
	}
	// 入れていない id は、アンインストールと同じく断る
	if _, _, _, _, err := h.IfUninstalled("ex9"); !errors.Is(err, errNoPlugin) {
		t.Fatalf("a plugin that is not installed: %v", err)
	}
}

// 立つときに読めずに外した、保管庫フォルダに入れた物は、アンインストールに渡す id（保管庫の中の名前）を画面に見せ、アンインストールすると行から消える。--plugin の物（変換できずに写さなかった物）には付けない
func TestADroppedInstalledPluginCanBeUninstalled(t *testing.T) {
	t.Parallel()
	_, h := newServerOn(t, Options{}, joinStore(t))
	root := filepath.Join(t.TempDir(), "plugins")
	h.SetPluginsDir(root)
	dir := filepath.Join(root, "ex2")
	if err := plugin.CopyProject(ex2Dir, dir); err != nil {
		t.Fatal(err)
	}
	h.NoteDropped(dir, errors.New("boom"))
	flagged, err := filepath.Abs("../../test/added-plugins/ex13")
	if err != nil {
		t.Fatal(err)
	}
	h.NoteDropped(flagged, errors.New("boom"))
	got := h.PluginProblems().Dropped
	if len(got) != 2 || got[0].Uninstall != "ex2" || got[1].Uninstall != "" {
		t.Fatalf("dropped = %+v", got)
	}
	if err := h.UninstallPlugin("ex2"); err != nil {
		t.Fatal(err)
	}
	if got := h.PluginProblems().Dropped; len(got) != 1 || got[0].Folder != "ex13" {
		t.Fatalf("dropped after uninstalling = %+v", got)
	}
}

// アンインストールは、そのプラグインが足した種類のアノテーションを、ページ・レコード・ブックから 1 つの書き込みで消す（ほかの種類は残す）。
// 確かめの口は、消える数をどれからも数える
func TestUninstallRemovesTheAnnotationsOnPagesRecordsAndBooks(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	putBook(t, store, boxed)
	sticky := func(id, anchor string) string {
		return `{"id":"` + id + `","annotation":"ex2:sticky","anchors":["` + anchor + `"],"props":{}}`
	}
	other := `{"id":"o1","annotation":"@ex/notesx:sticky","anchors":["a"],"props":{}}`
	ticket := storage.RecordKey{Subject: "@matomezu/taskboard:ticket", Record: "t1"}
	if err := store.Apply(storage.Batch{
		Annotations:       []storage.PageBody{{Page: "p1", Body: json.RawMessage(`[` + sticky("c1", "a") + `,` + other + `]`)}},
		RecordAnnotations: []storage.RecordBody{{Subject: ticket.Subject, Record: ticket.Record, Body: json.RawMessage(`[` + sticky("c2", "t1") + `]`)}},
		BookAnnotations:   []storage.PageBody{{Page: "b1", Body: json.RawMessage(`[` + sticky("c3", "b1") + `]`)}},
	}); err != nil {
		t.Fatal(err)
	}
	h, err := NewHub(store, testEngine(t))
	if err != nil {
		t.Fatal(err)
	}
	h.SetPluginsDir(filepath.Join(t.TempDir(), "plugins"))
	if _, err := h.InstallPlugin(pathSource(ex2Dir), false); err != nil {
		t.Fatal(err)
	}
	if _, _, _, annotations, err := h.IfUninstalled("ex2"); err != nil || annotations != 3 {
		t.Fatalf("if uninstalled: %d, %v", annotations, err)
	}
	if err := h.UninstallPlugin("ex2"); err != nil {
		t.Fatal(err)
	}
	if pages, err := store.Annotations(); err != nil || string(pages["p1"]) != `[`+other+`]` {
		t.Fatalf("page annotations = %s, %v", pages["p1"], err)
	}
	if records, err := store.RecordAnnotations(); err != nil || len(records[ticket]) != 0 && string(records[ticket]) != `[]` {
		t.Fatalf("record annotations = %s, %v", records[ticket], err)
	}
	if books, err := store.BookAnnotations(); err != nil || len(books["b1"]) != 0 && string(books["b1"]) != `[]` {
		t.Fatalf("book annotations = %s, %v", books["b1"], err)
	}
	if len(h.recordAnnotations[ticket]) != 0 && string(h.recordAnnotations[ticket]) != `[]` || len(h.bookAnnotations["b1"]) != 0 && string(h.bookAnnotations["b1"]) != `[]` {
		t.Fatalf("held = %s %s", h.recordAnnotations[ticket], h.bookAnnotations["b1"])
	}
}

// 画面で確かめて入れ直すと: 動いている物を同じ場所から来た物に入れ替えるときは有効のまま。新しい物が組めなければ前の物に戻して断る。
// 読んでから中身が変われば断る。コマンドの入れ直しと、確かめで無効に戻ると見せた物の入れ直しは無効のまま
func TestTheScreenKeepsAPluginOnWhenItComesFromTheSamePlace(t *testing.T) {
	t.Parallel()
	h, err := NewHub(joinStore(t), testEngine(t))
	if err != nil {
		t.Fatal(err)
	}
	h.SetPluginsDir(filepath.Join(t.TempDir(), "plugins"))
	src := copyDir(t, ex2Dir, func(_, text string) string { return text })
	if _, err := h.InstallPlugin(pathSource(src), false); err != nil {
		t.Fatal(err)
	}
	stage := func(src plugin.Source) StagedPlugin {
		t.Helper()
		s, err := h.StageSource(src)
		if err != nil {
			t.Fatal(err)
		}
		return *s
	}
	off := stage(pathSource(src))
	if off.KeepsOn || !off.SameOrigin {
		t.Fatalf("stage while off = %+v", off)
	}
	// 確かめで無効に戻ると見せた物は、そのあと有効にされても、入れると無効に戻る
	enablePlugins(t, h, `["ex2"]`)
	if err := h.InstallStaged(off.Staged, "ex2"); err != nil {
		t.Fatal(err)
	}
	if on := pluginStates(h); on["ex2"] {
		t.Fatalf("after installing what was shown to turn off: %v", on)
	}
	enablePlugins(t, h, `["ex2"]`)
	other := copyDir(t, ex2Dir, func(_, text string) string { return text })
	if s := stage(pathSource(other)); s.KeepsOn || s.SameOrigin {
		t.Fatalf("stage from another place = %+v", s)
	}
	h.Unstage(stage(pathSource(other)).Staged)

	s := stage(pathSource(src))
	if !s.KeepsOn || len(s.Moved) != 0 || len(s.Stops) != 0 {
		t.Fatalf("stage from the same place = %+v", s)
	}
	if err := h.InstallStaged(s.Staged, "ex2"); err != nil {
		t.Fatal(err)
	}
	if on := pluginStates(h); !on["ex2"] {
		t.Fatalf("after installing it again from the screen: %v", on)
	}

	s = stage(pathSource(src))
	index := filepath.Join(src, "index.ts")
	text, err := os.ReadFile(index)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(index, append([]byte(`throw new Error("the new code ran")`+"\n"), text...), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := h.InstallStaged(s.Staged, "ex2"); !errors.Is(err, errStagedChanged) {
		t.Fatalf("install what changed after reading = %v", err)
	}
	s = stage(pathSource(src))
	if err := h.InstallStaged(s.Staged, "ex2"); err == nil {
		t.Fatal("installed what cannot be assembled")
	}
	if on, failed := pluginStates(h), h.PluginProblems().Failed; !on["ex2"] || len(failed) != 0 {
		t.Fatalf("after refusing what cannot be assembled: on = %v, failed = %v", on, failed)
	}
	if err := os.WriteFile(index, text, 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := h.InstallPlugin(pathSource(src), false); err != nil {
		t.Fatal(err)
	}
	if on := pluginStates(h); on["ex2"] {
		t.Fatalf("after installing it again with the command: %v", on)
	}
}

// atWrite は、書き込みの直前に at を呼ぶ保管庫
type atWrite struct {
	storage.Storage
	at func()
}

func (s *atWrite) Apply(b storage.Batch) error {
	if s.at != nil {
		s.at()
	}
	return s.Storage.Apply(b)
}

// 入れ替えと取り外しの書き込みの前に常駐が落ちても、次に立つときに前の物が戻る
func TestAPluginComesBackWhenTheServerStopsBeforeTheWrite(t *testing.T) {
	t.Parallel()
	store := &atWrite{Storage: joinStore(t)}
	h, err := NewHub(store, testEngine(t))
	if err != nil {
		t.Fatal(err)
	}
	root := filepath.Join(t.TempDir(), "plugins")
	h.SetPluginsDir(root)
	if _, err := h.InstallPlugin(pathSource(ex2Dir), false); err != nil {
		t.Fatal(err)
	}
	before, err := plugin.ProjectMark(filepath.Join(root, "ex2"))
	if err != nil {
		t.Fatal(err)
	}
	newer := copyDir(t, ex2Dir, func(name, text string) string {
		if name == plugin.ManifestFile {
			return strings.Replace(text, `"1.0.0"`, `"1.0.1"`, 1)
		}
		return text
	})
	for name, act := range map[string]func() error{
		"uninstall": func() error { return h.UninstallPlugin("ex2") },
		"replace":   func() error { _, err := h.InstallPlugin(pathSource(newer), false); return err },
	} {
		if _, err := h.InstallPlugin(pathSource(ex2Dir), true); err != nil {
			t.Fatal(err)
		}
		enablePlugins(t, h, `["ex2"]`)
		stopped := filepath.Join(t.TempDir(), "plugins") // 書き込みの直前に落ちた plugins フォルダの写し
		var copied error
		store.at = func() {
			store.at = nil
			copied = os.CopyFS(stopped, os.DirFS(root))
		}
		if err := act(); err != nil || copied != nil || store.at != nil {
			t.Fatalf("%s: %v, %v", name, err, copied)
		}
		if err := plugin.RestoreUnfinished(stopped); err != nil {
			t.Fatal(err)
		}
		if after, err := plugin.ProjectMark(filepath.Join(stopped, "ex2")); err != nil || after != before {
			t.Fatalf("%s: not put back: %v", name, err)
		}
	}
}
