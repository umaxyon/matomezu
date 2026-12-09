package server

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/plugin"
)

// 依存先が足りない追加プラグインは、利用者が有効にしていても無効で組み、行の問題（unmet）に訳を出す。利用者が無効にした物は訳を出さない。
// 無効の組が同じで訳だけ変わっても（依存元を有効にした）、組み直して窓に知らせる。起動は依存先を先に足す
func TestAPluginWithoutItsDependencyIsOff(t *testing.T) {
	t.Parallel()
	eng, err := engine.New()
	if err != nil {
		t.Fatal(err)
	}
	ex2, err := plugin.Build("../../test/added-plugins/ex2", eng.Modules())
	if err != nil {
		t.Fatal(err)
	}
	ex13, err := plugin.Build("../../test/added-plugins/ex13", eng.Modules())
	if err != nil {
		t.Fatal(err)
	}
	ex2.Manifest.Dependencies = map[string]string{"ex13": "^1.0.0"}
	h, err := NewHub(joinStore(t), eng, ex2, ex13)
	if err != nil {
		t.Fatal(err)
	}
	files, _ := h.Plugins()
	if len(files) != 2 || files[0].ID != "ex13" || files[1].ID != "ex2" {
		t.Fatalf("plugins = %+v, want ex13 before ex2", files)
	}
	enable := func(ids string) {
		t.Helper()
		if out, err := h.Perform(performOne("@matomezu/base:settings-set", json.RawMessage(`{"values":{"`+enabledPluginsSetting+`":`+ids+`}}`), nil)); err != nil || !out.OK {
			t.Fatalf("enable %s = %+v, %v", ids, out, err)
		}
	}
	state := func() (map[string]bool, map[string][]plugin.Unmet, int64) {
		t.Helper()
		files, version := h.Plugins()
		off := map[string]bool{}
		for _, f := range files {
			off[f.ID] = f.Disabled
		}
		return off, h.PluginProblems().Unmet, version
	}
	off, unmet, before := state()
	if !off["ex2"] || !off["ex13"] || len(unmet) != 0 {
		t.Fatalf("before enabling: off = %v, unmet = %v", off, unmet)
	}
	enable(`["ex2"]`)
	off, unmet, after := state()
	want := map[string][]plugin.Unmet{"ex2": {{Kind: plugin.UnmetOff, Dependency: "ex13"}}}
	if !off["ex2"] || !off["ex13"] || !reflect.DeepEqual(unmet, want) || after == before {
		t.Fatalf("ex2 without ex13: off = %v, unmet = %v, version %d -> %d", off, unmet, before, after)
	}
	enable(`["ex2","ex13"]`)
	if off, unmet, _ := state(); off["ex2"] || off["ex13"] || len(unmet) != 0 {
		t.Fatalf("both on: off = %v, unmet = %v", off, unmet)
	}
	// 依存先を無効にしたときに移る物の数えは、依存元も無効として数える（ex2 のページ）
	var made struct{ Book string }
	out, err := h.Perform(performOne("@matomezu/base:book-create", json.RawMessage(`{"title":"F"}`), nil))
	if err != nil || !out.OK {
		t.Fatalf("book-create = %+v, %v", out, err)
	}
	_ = json.Unmarshal(out.Result, &made)
	if out, err := h.Perform(performOne("@matomezu/base:page-add", json.RawMessage(`{"type":"ex2:flow","title":"P"}`), &engine.On{Book: made.Book})); err != nil || !out.OK {
		t.Fatalf("page-add = %+v, %v", out, err)
	}
	moved, _, stops, err := h.MovedIfOff([]string{"ex13"})
	if err != nil || len(moved) != 1 || !reflect.DeepEqual(stops, []string{"ex2"}) {
		t.Fatalf("moved if ex13 is off = %+v, stops %v, %v", moved, stops, err)
	}
	// 依存元が止まっていれば（利用者が無効にした）、止まる物には入れない
	enable(`["ex13"]`)
	if _, _, stops, err := h.MovedIfOff([]string{"ex13"}); err != nil || len(stops) != 0 {
		t.Fatalf("stops while ex2 is off = %v, %v", stops, err)
	}
}

// ビルトインプラグインは依存先に書けない（足さずに断る）
func TestABuiltinDependencyIsRefused(t *testing.T) {
	t.Parallel()
	_, h := newServerOn(t, Options{}, joinStore(t))
	dir := t.TempDir()
	files := map[string]string{
		plugin.ManifestFile: `{"id":"@t/lane","version":"1.0.0","title":"Lane","pluginApi":"0.1.0","engine":"index.ts","ui":"ui.tsx","dependencies":{"@matomezu/box":"*"}}`,
		"index.ts":          "export default { id: \"@t/lane\" }\n",
		"ui.tsx":            "export default { id: \"@t/lane\" }\n",
	}
	for name, text := range files {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := h.LinkPlugin(dir); err == nil || !strings.Contains(err.Error(), "built-in plugin") {
		t.Fatalf("link = %v, want a built-in dependency refused", err)
	}
}

// 依存先の定義を本当に参照する物（ex14 は ex9 の種類を書き、ex9 を依存先に書いている）も、依存先が入っていなければ、足したうえで無効で組む（台帳アセンブルで落とさない）。
// 利用者が有効にしていても同じで、行の問題に「入っていない」を出す
func TestAPluginReferringToAMissingDependencyIsAddedOff(t *testing.T) {
	t.Parallel()
	eng, err := engine.New()
	if err != nil {
		t.Fatal(err)
	}
	ex14, err := plugin.Build("../../test/added-plugins/ex14", eng.Modules())
	if err != nil {
		t.Fatal(err)
	}
	h, err := NewHub(joinStore(t), eng, ex14)
	if err != nil {
		t.Fatal(err)
	}
	if out, err := h.Perform(performOne("@matomezu/base:settings-set", json.RawMessage(`{"values":{"`+enabledPluginsSetting+`":["ex14"]}}`), nil)); err != nil || !out.OK {
		t.Fatalf("enable ex14 = %+v, %v", out, err)
	}
	files, _ := h.Plugins()
	problems := h.PluginProblems()
	want := map[string][]plugin.Unmet{"ex14": {{Kind: plugin.UnmetMissing, Dependency: "ex9"}}}
	if len(files) != 1 || !files[0].Disabled || len(problems.Dropped) != 0 || !reflect.DeepEqual(problems.Unmet, want) {
		t.Fatalf("plugins = %+v, problems = %+v", files, problems)
	}
}

// 依存先に書いていない追加プラグインの定義を名指す物は、無効の間はコードを動かさないので組めるが、有効にしても組めず（E326）無効のまま訳を出す。
// ほかの物は有効で組む。依存先に書けば有効で組む
func TestAPluginNamingAnUndeclaredPluginStaysOff(t *testing.T) {
	t.Parallel()
	eng, err := engine.New()
	if err != nil {
		t.Fatal(err)
	}
	build := func(name string) *plugin.Bundle {
		b, err := plugin.Build("../../test/added-plugins/"+name, eng.Modules())
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	var failed map[string]string
	var warnings string
	enabled := func(bundles ...*plugin.Bundle) map[string]bool {
		t.Helper()
		h, err := NewHub(joinStore(t), eng, bundles...)
		if err != nil {
			t.Fatal(err)
		}
		if out, err := h.Perform(performOne("@matomezu/base:settings-set", json.RawMessage(`{"values":{"`+enabledPluginsSetting+`":["ex9","ex14"]}}`), nil)); err != nil || !out.OK {
			t.Fatalf("enable = %+v, %v", out, err)
		}
		files, _ := h.Plugins()
		failed = h.PluginProblems().Failed
		warnings = strings.Join(h.Warnings(), "\n")
		on := map[string]bool{}
		for _, f := range files {
			on[f.ID] = !f.Disabled
		}
		return on
	}
	undeclared := build("ex14")
	undeclared.Manifest.Dependencies = nil
	if on := enabled(build("ex9"), undeclared); len(on) != 2 || !on["ex9"] || on["ex14"] || len(failed) != 1 || !strings.Contains(failed["ex14"], "E326") ||
		!strings.Contains(warnings, "W037 ex14: added plugin: the user turned it on, but it could not be assembled") {
		t.Fatalf("undeclared: on = %v, failed = %v, warnings = %s", on, failed, warnings)
	}
	if on := enabled(build("ex9"), build("ex14")); !on["ex9"] || !on["ex14"] || len(failed) != 0 || strings.Contains(warnings, "W037") {
		t.Fatalf("declared: on = %v, failed = %v, warnings = %s", on, failed, warnings)
	}
}

// 動いている常駐に依存元を先に足し、あとから依存先を足しても、依存先が先に並ぶ（画面はこの順に足すので、依存先のウィジェットを place で名指せる）
func TestLinkingKeepsDependenciesFirst(t *testing.T) {
	t.Parallel()
	eng, err := engine.New()
	if err != nil {
		t.Fatal(err)
	}
	h, err := NewHub(joinStore(t), eng)
	if err != nil {
		t.Fatal(err)
	}
	for _, dir := range []string{"../../test/added-plugins/ex14", "../../test/added-plugins/ex9"} {
		if _, err := h.LinkPlugin(dir); err != nil {
			t.Fatal(err)
		}
	}
	files, _ := h.Plugins()
	if len(files) != 2 || files[0].ID != "ex9" || files[1].ID != "ex14" {
		t.Fatalf("plugins = %+v", files)
	}
}

// 依存先だけで組めない物（E326）が 2 つある・ほかの訳で組めない物と並ぶ・依存先が組めない、のどれでも、組めない物とその訳と依存先が足りない物は、
// 1 つずつ有効にして探したときと同じ
func TestPluginsThatCannotBeAssembledTogether(t *testing.T) {
	t.Parallel()
	eng, err := engine.New()
	if err != nil {
		t.Fatal(err)
	}
	build := func(name string) *plugin.Bundle {
		b, err := plugin.Build("../../test/added-plugins/"+name, eng.Modules())
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	// ex9 の種類を書くが、依存先に deps だけを書いた ex14（id を変えて 2 つ目も作る）
	undeclared := func(id string, deps map[string]string) *plugin.Bundle {
		b := build("ex14")
		b.Manifest.Dependencies = deps
		if id != "ex14" {
			b.Manifest.ID, b.Dir, b.Engine = id, b.Dir+"-"+id, strings.ReplaceAll(b.Engine, "ex14", id)
		}
		return b
	}
	// 入口を動かすと投げる ex1（E326 でない訳で組めない）
	broken := build("ex1")
	broken.Engine = `throw new Error("ex1 is broken")`
	type result struct {
		on     map[string]bool
		failed map[string]string
		unmet  []string
	}
	run := func(enabled string, bundles ...*plugin.Bundle) result {
		t.Helper()
		h, err := NewHub(joinStore(t), eng, bundles...)
		if err != nil {
			t.Fatal(err)
		}
		enablePlugins(t, h, enabled)
		p := h.PluginProblems()
		var unmet []string
		for id := range p.Unmet {
			unmet = append(unmet, id)
		}
		return result{pluginStates(h), p.Failed, unmet}
	}
	two := run(`["ex9","ex14","ex14b"]`, build("ex9"), undeclared("ex14", nil), undeclared("ex14b", nil))
	if !two.on["ex9"] || two.on["ex14"] || two.on["ex14b"] || len(two.failed) != 2 ||
		!strings.Contains(two.failed["ex14"], "E326 plugin ex14:") || !strings.Contains(two.failed["ex14b"], "E326 plugin ex14b:") || len(two.unmet) != 0 {
		t.Fatalf("two undeclared: %+v", two)
	}
	mixed := run(`["ex9","ex14","ex1"]`, build("ex9"), undeclared("ex14", nil), broken)
	if !mixed.on["ex9"] || mixed.on["ex14"] || mixed.on["ex1"] || len(mixed.failed) != 2 ||
		!strings.Contains(mixed.failed["ex14"], "E326 plugin ex14:") || !strings.Contains(mixed.failed["ex1"], "ex1 is broken") || len(mixed.unmet) != 0 {
		t.Fatalf("undeclared and broken: %+v", mixed)
	}
	// ex14 は ex1 を依存先に書き、ex9 を書かない。ex1 が組めないので、ex14 は組めない物でなく依存先が足りない物
	onBroken := run(`["ex9","ex14","ex1"]`, build("ex9"), broken, undeclared("ex14", map[string]string{"ex1": "^1.0.0"}))
	if !onBroken.on["ex9"] || onBroken.on["ex14"] || onBroken.on["ex1"] || len(onBroken.failed) != 1 ||
		!strings.Contains(onBroken.failed["ex1"], "ex1 is broken") || !reflect.DeepEqual(onBroken.unmet, []string{"ex14"}) {
		t.Fatalf("undeclared on a broken dependency: %+v", onBroken)
	}
	for _, r := range []result{two, mixed, onBroken} {
		for id, why := range r.failed {
			t.Logf("%s: %s", id, why)
		}
	}
}
