package server

// 追加プラグインは、動いている途中でも足す・入れ替える・外すことができる。
// 変えるたびに、ホストのエンジンをビルトインプラグインと全部の追加プラグインで組み直し（アクションとは鍵 mu で順に）、
// 窓に plugins を知らせる（窓は読み直す）。組み直せなければ前のまま。

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"slices"

	"github.com/umaxyon/matomezu/internal/plugin"
)

// PluginFiles は画面に配る追加プラグイン 1 つ
type PluginFiles struct {
	ID       string
	Version  string // プラグインの版（matomezu.json の version）
	UI       []byte // 画面で import() する JS（ES モジュール）
	CSS      []byte // 無ければ nil
	Disabled bool   // 利用者が有効にしていない（画面も、名乗りと文言だけで組む）
}

// startPlugins は、立つときに追加プラグイン added を 1 つずつ足す。組めない物と、足すとブックを確かめられない物は足さずに、理由をログに書く。
// 書庫を読んだあと、書庫を整えて確かめる前に呼ぶ（まだ窓が無いので知らせない）
func (h *Hub) startPlugins(added []*plugin.Bundle) {
	var used []*plugin.Bundle
	for _, b := range added {
		next := append(slices.Clone(used), b)
		_, err := h.engine.UseFor(next, h.settingsForPlugins())
		if err == nil {
			_, err = h.engine.CheckBooks(h.rowsOf(h.order))
		}
		if err == nil {
			used = next
			continue
		}
		fmt.Fprintf(os.Stderr, "plugin %s is not added: %v\n", b.Dir, err)
		h.noteDropped(b.Dir, b.Manifest.ID, err)
		if _, back := h.engine.UseFor(used, h.settingsForPlugins()); back != nil {
			fmt.Fprintln(os.Stderr, "engine: could not go back to the previous plugins:", back)
		}
	}
	h.plugins = used
	h.disabled = h.engine.Disabled()
	if len(used) > 0 {
		h.pluginsVersion++
	}
	for _, n := range h.engine.Warnings() {
		fmt.Fprintln(os.Stderr, "warning:", n)
	}
}

// LinkPlugin は開発者プロジェクトのフォルダを変換して足す。同じ id のものがあれば入れ替える。返すのはプラグインの id
func (h *Hub) LinkPlugin(dir string) (string, error) {
	b, err := plugin.Build(dir, h.engine.Modules())
	if err != nil {
		return "", err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	next := slices.Clone(h.plugins)
	if i := slices.IndexFunc(next, func(p *plugin.Bundle) bool { return p.Manifest.ID == b.Manifest.ID }); i >= 0 {
		next[i] = b
	} else {
		next = append(next, b)
	}
	if err := h.usePlugins(next, ""); err != nil {
		return "", err
	}
	return b.Manifest.ID, nil
}

// UnlinkPlugin は id の追加プラグインを外し、そのプラグインが足した種類のアノテーションを消す
// （外したプラグインの物はもう使わない。プラグインを入れずに起動したときや、版が変わって種類が無くなったときは消さずに warning にする）
// errNoPlugin は、外すよう頼まれた id の追加プラグインを足していない
var errNoPlugin = errors.New("no plugin")

func (h *Hub) UnlinkPlugin(id string) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	next := slices.DeleteFunc(slices.Clone(h.plugins), func(p *plugin.Bundle) bool { return p.Manifest.ID == id })
	if len(next) == len(h.plugins) {
		return fmt.Errorf("%w %q", errNoPlugin, id)
	}
	if err := h.usePlugins(next, ""); err != nil {
		return err
	}
	return h.dropAnnotationsOf(id)
}

// dropAnnotationsOf は、プラグイン id が足した種類のアノテーションを消して知らせる（どの種類がそのプラグインの物かはエンジンが決める。h.mu を持って呼ぶ）
func (h *Hub) dropAnnotationsOf(id string) error {
	kept := map[string]json.RawMessage{}
	for page, body := range h.annotations {
		without, changed, err := h.engine.AnnotationsWithout(id, body)
		if err != nil {
			return err
		}
		if changed {
			kept[page] = without
		}
	}
	if err := h.putAnnotationLists(kept); err != nil {
		return err
	}
	return h.checkAnnotations()
}

// usePlugins はホストのエンジンを組み直し、窓に知らせる。by は、組み直しを起こした設定の変更を頼んだ窓（設定の変更でなければ空）。
// 知らせ plugins には、読めない物のフォルダへ移した物（訳ごとの数）と戻した物の数と by を添える（窓は読み直したあとに知らせる。h.mu を持って呼ぶ）
func (h *Hub) usePlugins(next []*plugin.Bundle, by string) error {
	before := h.engine.Warnings()
	if _, err := h.engine.UseFor(next, h.settingsForPlugins()); err != nil {
		return err
	}
	// 今のプラグインでブックを確かめられるかを見る。確かめられなければ、エンジンを前の組に戻す（h.plugins と warning の一覧は前のまま）。
	// warning の一覧に持つのは、読めない物を移したあと（移す物を 1 冊ずつの warning にしない）
	if _, err := h.engine.CheckBooks(h.rowsOf(h.order)); err != nil {
		if _, back := h.engine.UseFor(h.plugins, h.settingsForPlugins()); back != nil {
			fmt.Fprintln(os.Stderr, "engine: could not go back to the previous plugins:", back)
		}
		return err
	}
	if err := h.checkAnnotations(); err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not check the annotations:", err)
	}
	if err := h.loadRoles(); err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not read the roles of the subjects:", err)
	}
	if err := h.syncKinds(); err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not tell the storage the kinds of records:", err)
	}
	if err := h.checkRecords(); err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not check the records:", err)
	}
	// 定義の warning は止めずに、新しく出たものだけ常駐のログ（標準エラー）に書く
	for _, n := range h.engine.Warnings() {
		if !slices.Contains(before, n) {
			fmt.Fprintln(os.Stderr, "warning:", n)
		}
	}
	h.plugins = next
	h.disabled = h.engine.Disabled()
	h.forgetDroppedOf(next)
	// ビルトインプラグインの版（常駐の版）は動いている間は変わらないので、比べる物には入れない（同じ id で版だけ違う追加プラグインへの入れ替えも知らせる）
	if enabled := h.enabledLocked(h.engine.Enabled(), ""); !slices.Equal(enabled, h.enabled) {
		h.enabled = enabled
		h.tellPluginsChanged(nil)
	}
	h.loadSystemFolderTitles()
	// 読めない物を移し、読めるようになった物を戻す（窓は plugins の知らせで読み直すので、窓には知らせない）。そのあとのブックを確かめ直す
	moved, returned := h.settleLibrary(true)
	if err := h.checkBooksAndOutsidePages(); err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not check the books:", err)
	}
	h.pluginsVersion++
	told := map[string]any{"version": h.pluginsVersion}
	if len(moved) > 0 {
		told["moved"] = moved
	}
	if returned > 0 {
		told["returned"] = returned
	}
	if by != "" && (len(moved) > 0 || returned > 0) {
		told["by"] = by
	}
	h.broadcast("plugins", told)
	return nil
}

// enabledLocked は、有効のプラグイン ids の id と版: 追加プラグインは matomezu.json の version、ビルトインプラグインは builtin（h.mu を持って呼ぶ）
func (h *Hub) enabledLocked(ids []string, builtin string) []EnabledPlugin {
	out := make([]EnabledPlugin, len(ids))
	for i, id := range ids {
		out[i] = EnabledPlugin{ID: id, Version: builtin}
		if j := slices.IndexFunc(h.plugins, func(b *plugin.Bundle) bool { return b.Manifest.ID == id }); j >= 0 {
			out[i].Version = h.plugins[j].Manifest.Version
		}
	}
	return out
}

// EnabledPlugins は、このホストの有効のプラグインの id と版（ペアリングしたホストに答える物。ビルトインプラグインの版は常駐の版なので、SetBuild の前は ok が偽）
func (h *Hub) EnabledPlugins() (enabled []EnabledPlugin, ok bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.build == nil {
		return nil, false
	}
	return h.enabledLocked(h.engine.Enabled(), h.build.Version), true
}

// Plugins は画面に配る追加プラグインと、変わるたびに進む版
func (h *Hub) Plugins() ([]PluginFiles, int64) {
	h.mu.Lock()
	defer h.mu.Unlock()
	files := make([]PluginFiles, len(h.plugins))
	for i, b := range h.plugins {
		files[i] = PluginFiles{ID: b.Manifest.ID, Version: b.Manifest.Version, UI: b.UI, CSS: b.CSS, Disabled: slices.Contains(h.disabled, b.Manifest.ID)}
	}
	return files, h.pluginsVersion
}

// reusePluginsForSettings は、利用者の設定が変わったあと、無効になる追加プラグインが変わっていれば、エンジンを組み直す（窓は読み直す。by はその設定の変更を頼んだ窓）。
// 組み直せなければ前のまま（理由は標準エラーに書く）。h.mu を持って呼ぶ
func (h *Hub) reusePluginsForSettings(by string) {
	if len(h.plugins) == 0 {
		return
	}
	now, err := h.engine.DisabledFor(h.settingsForPlugins())
	if err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not decide which plugins are off:", err)
		return
	}
	if slices.Equal(sortedCopy(now), sortedCopy(h.disabled)) {
		return
	}
	if err := h.usePlugins(h.plugins, by); err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not reassemble the plugins for the settings:", err)
	}
}

func sortedCopy(s []string) []string {
	out := slices.Clone(s)
	slices.Sort(out)
	return out
}

// settingsForPlugins は、追加プラグインの有効・無効を決める設定（まだ何も残していなければ空の設定。空なら、追加プラグインはどれも無効）
func (h *Hub) settingsForPlugins() json.RawMessage {
	if len(h.settings) == 0 || string(h.settings) == "null" {
		return json.RawMessage(`{}`)
	}
	return h.settings
}

// loadSystemFolderTitles は、今の機能台帳のシステムフォルダの名前（英語）を読み直す（h.mu を持って呼ぶか、起動の途中で呼ぶ）
func (h *Hub) loadSystemFolderTitles() {
	titles, err := h.engine.SystemFolderTitles()
	if err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not read the titles of the system folders:", err)
		return
	}
	h.systemFolderTitles = titles
}
