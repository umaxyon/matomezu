package server

// 追加プラグインは、動いている途中でも足す・入れ替える・外すことができる。
// 変えるたびに、ホストのエンジンをビルトインプラグインと全部の追加プラグインで組み直し（アクションとは鍵 mu で順に）、
// 窓に plugins を知らせる（窓は読み直す）。組み直せなければ前のまま。

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"os"
	"reflect"
	"slices"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/plugin"
	"github.com/umaxyon/matomezu/internal/storage"
)

// PluginFiles は画面に配る追加プラグイン 1 つ
type PluginFiles struct {
	ID          string
	Version     string // プラグインの版（matomezu.json の version）
	Title       string // プラグインの名前（matomezu.json の title）
	Description string // プラグインの概要（matomezu.json の description。無ければ空）
	UI          []byte // 画面で import() する JS（ES モジュール。無効の物は nil で、画面に配らない）
	CSS         []byte // 無ければ nil（無効の物も nil）
	Disabled    bool   // 無効（画面も、コードを動かさず id だけで組む）
	// Origin は、インストール元（保管庫フォルダに入れた物で、記録のある物だけ。--plugin で足した物には無い）
	Origin *plugin.Origin
}

// startPlugins は、立つときに追加プラグイン added を、依存先が先に来る順に足す。無効でも組めない物（同じ id の物など）・ビルトインプラグインを依存先に書いた物と、
// 足すとブックを確かめられない物は足さずに、理由をログに書く。有効にしてあっても組めない物と依存先が足りない物は、足したうえで無効で組む（その時点の組で決めるので、依存先が外れれば依存元は「入っていない」）。
// 書庫を読んだあと、書庫を整えて確かめる前に呼ぶ（まだ窓が無いので知らせない）
func (h *Hub) startPlugins(added []*plugin.Bundle, reinstalled []string) {
	// 立つときに --plugin の中身で入れ直した物 reinstalled は無効に戻す（前に有効にしたあとに、コードが変わった）
	if _, err := h.turnPluginsOff(reinstalled); err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not turn the reinstalled plugins off:", err)
	}
	used, unmet, failed := h.addableAtStart(plugin.DependencyOrder(added))
	h.plugins = used
	h.unmet = unmet
	h.noteFailed(used, failed)
	h.disabled = h.engine.Disabled()
	if len(used) > 0 {
		h.pluginsVersion++
	}
	for _, n := range h.engine.Warnings() {
		fmt.Fprintln(os.Stderr, "warning:", n)
	}
}

// addableAtStart は、立つときに足す追加プラグイン added のうち足せた物と、そのうち依存先が足りない物・組めない物とその訳。まず全部をまとめて足し、足せなければ、足せない物を見つけるために 1 つずつ足す
// （足すたびに全部のブックを確かめるので、1 つずつは追加プラグインの数だけ時間がかかる）
func (h *Hub) addableAtStart(added []*plugin.Bundle) ([]*plugin.Bundle, map[string][]plugin.Unmet, map[string]string) {
	if unmet, failed, err := h.addAtStart(nil, added...); err == nil {
		return added, unmet, failed
	}
	var used []*plugin.Bundle
	var unmet map[string][]plugin.Unmet
	var failed map[string]string
	for _, b := range added {
		nextUnmet, nextFailed, err := h.addAtStart(used, b)
		if err == nil {
			used, unmet, failed = append(used, b), nextUnmet, nextFailed
			continue
		}
		fmt.Fprintf(os.Stderr, "plugin %s is not added: %v\n", b.Dir, err)
		h.noteDropped(b.Dir, b.Manifest.ID, err)
		h.engineBackTo(used)
	}
	return used, unmet, failed
}

// addAtStart は、足してある used に more を足した組でホストのエンジンを組み直し、全部のブックを確かめる
func (h *Hub) addAtStart(used []*plugin.Bundle, more ...*plugin.Bundle) (map[string][]plugin.Unmet, map[string]string, error) {
	next := slices.Clone(used)
	for _, b := range more {
		if err := plugin.BuiltinDependency(b.Manifest, h.engine.Builtin); err != nil {
			return nil, nil, err
		}
		// 同じ id の物は、無効でコードを動かさなくても台帳で重なるので、あとの物を足さない
		if i := slices.IndexFunc(next, func(u *plugin.Bundle) bool { return u.Manifest.ID == b.Manifest.ID }); i >= 0 {
			return nil, nil, fmt.Errorf("plugin %s has the same id %q as %s", b.Dir, b.Manifest.ID, next[i].Dir)
		}
		next = append(next, b)
	}
	if len(next) == 0 {
		return nil, nil, nil
	}
	return h.useChecked(next)
}

// useChecked は、ホストのエンジンを next で組み直し（useFor）、全部のブックを確かめられるかを見る。確かめられなければ error で、エンジンは next のまま（呼ぶ側が engineBackTo で戻す）
func (h *Hub) useChecked(next []*plugin.Bundle) (map[string][]plugin.Unmet, map[string]string, error) {
	unmet, failed, err := h.useFor(next)
	if err != nil {
		return nil, nil, err
	}
	if err := h.judgeBooksInParts(); err != nil {
		return nil, nil, err
	}
	if _, err := h.engine.CheckBooks(h.rowsOf(h.order)); err != nil {
		return nil, nil, err
	}
	return unmet, failed, nil
}

// engineBackTo は、ホストのエンジンを追加プラグイン used の組に戻す
func (h *Hub) engineBackTo(used []*plugin.Bundle) {
	if _, _, back := h.useFor(used); back != nil {
		fmt.Fprintln(os.Stderr, "engine: could not go back to the previous plugins:", back)
	}
}

// unmetIfOff は、追加プラグイン bundles を今の設定で組むときに、ids の追加プラグインも無効だとしたときの、依存先が足りない物とその訳（利用者が無効にした物は入れない。plugin.Unsatisfied）。
// 依存先が足りない物は、利用者が無効にした物と同じく無効で組む。ほかの所で無効の組を決めない（h.mu を持って呼ぶか、立つときに呼ぶ）
func (h *Hub) unmetIfOff(bundles []*plugin.Bundle, ids []string) (map[string][]plugin.Unmet, error) {
	manifests := make([]plugin.Manifest, len(bundles))
	all := make([]string, len(bundles))
	for i, b := range bundles {
		manifests[i], all[i] = b.Manifest, b.Manifest.ID
	}
	userOff, err := h.engine.DisabledFor(h.settingsForPlugins(), all)
	if err != nil {
		return nil, err
	}
	return plugin.Unsatisfied(manifests, func(id string) bool { return slices.Contains(userOff, id) || slices.Contains(ids, id) }), nil
}

// useFor は、ホストのエンジンを追加プラグイン bundles で組み直す（依存先が足りない物も無効で組む。有効で組む物は、ビルトインプラグインと依存先だけで組めるかを先に確かめる）。
// 利用者が有効にしたのに組めない物は、無効のまま組む（ほかの物は組む）。依存先だけで組めない物（E326）はエンジンが名指すのでそのまま、ほかの訳のときは、
// 依存先が先の順に 1 つずつ有効にして見つける。依存先が組めなければ、依存元は依存先が足りない物になる。
// 返すのは依存先が足りない物とその訳と、組めない物とその訳
func (h *Hub) useFor(bundles []*plugin.Bundle) (map[string][]plugin.Unmet, map[string]string, error) {
	manifests := make([]plugin.Manifest, len(bundles))
	all := make([]string, len(bundles))
	for i, b := range bundles {
		manifests[i], all[i] = b.Manifest, b.Manifest.ID
	}
	closures := plugin.Closures(manifests)
	try := func(off []string) (map[string][]plugin.Unmet, error) {
		unmet, err := h.unmetIfOff(bundles, off)
		if err != nil {
			return nil, err
		}
		alsoOff := append(slices.Clone(off), slices.Collect(maps.Keys(unmet))...)
		slices.Sort(alsoOff)
		_, err = h.engine.UseFor(bundles, h.settingsForPlugins(), slices.Compact(alsoOff), closures)
		return unmet, err
	}
	failed := map[string]string{}
	unmet, err := try(nil)
	// 依存先だけで組めない物は、ほかの物を有効にしても組めないので、1 つずつ探さずに組めない物にして組み直す（同じ物がまた名指されたら、探す方に移る）
	for {
		var undeclared *engine.UndeclaredError
		if err == nil || !errors.As(err, &undeclared) || failed[undeclared.Plugin] != "" {
			break
		}
		failed[undeclared.Plugin] = err.Error()
		unmet, err = try(slices.Collect(maps.Keys(failed)))
	}
	if err == nil {
		for id := range unmet {
			delete(failed, id)
		}
		return unmet, failed, nil
	}
	userOff, offErr := h.engine.DisabledFor(h.settingsForPlugins(), all)
	if offErr != nil {
		return nil, nil, offErr
	}
	var on []string
	for _, b := range plugin.DependencyOrder(bundles) {
		if !slices.Contains(userOff, b.Manifest.ID) {
			on = append(on, b.Manifest.ID)
		}
	}
	if len(on) == 0 {
		return nil, nil, err
	}
	for i, id := range on {
		if failed[id] != "" {
			continue
		}
		off := append(slices.Collect(maps.Keys(failed)), on[i+1:]...)
		if _, err := try(off); err != nil {
			failed[id] = err.Error()
		}
	}
	if unmet, err = try(slices.Collect(maps.Keys(failed))); err != nil {
		return nil, nil, err
	}
	for id := range unmet {
		delete(failed, id)
	}
	return unmet, failed, nil
}

// addPlugin は、変換した追加プラグイン b を足す（同じ id の物は入れ替える）。足す前に無効に戻す（新しいコードは、利用者がまだ有効にしていない。h.mu を持って呼ぶ）
func (h *Hub) addPlugin(b *plugin.Bundle) error {
	delete(h.failed, b.Manifest.ID) // 前のコードが組めなかった訳は、新しいコードには当たらない
	turnedOff, err := h.turnPluginsOff([]string{b.Manifest.ID})
	if err != nil {
		return err
	}
	next := slices.Clone(h.plugins)
	if i := slices.IndexFunc(next, func(p *plugin.Bundle) bool { return p.Manifest.ID == b.Manifest.ID }); i >= 0 {
		next[i] = b
	} else {
		next = append(next, b)
	}
	if err := h.usePlugins(next, ""); err != nil {
		// 無効に戻した設定に合わせて、前の組を組み直す（窓は設定を読み直す）
		if turnedOff {
			if back := h.usePlugins(h.plugins, ""); back != nil {
				fmt.Fprintln(os.Stderr, "engine: could not reassemble the plugins:", back)
			}
		}
		return err
	}
	return nil
}

// replacePluginOn は、動いている追加プラグインを b に有効のまま入れ替える。b が組めない（壊れている・依存先が足りない）ときは、前の組に戻して断る（h.mu を持って呼ぶ）
func (h *Hub) replacePluginOn(b *plugin.Bundle) error {
	id := b.Manifest.ID
	next := slices.Clone(h.plugins)
	i := slices.IndexFunc(next, func(p *plugin.Bundle) bool { return p.Manifest.ID == id })
	if i < 0 {
		return fmt.Errorf("%w %q added", errNoPlugin, id)
	}
	next[i] = b
	a, err := h.assemblePlugins(next)
	if err != nil {
		return err
	}
	if why, bad := a.failed[id]; bad {
		h.unassemble()
		return fmt.Errorf("the new version of %s cannot be assembled, so the installed one stays: %s", id, why)
	}
	if unmet := a.unmet[id]; len(unmet) > 0 {
		h.unassemble()
		return fmt.Errorf("the new version of %s lacks what it depends on, so the installed one stays: %v", id, unmet)
	}
	delete(h.failed, id)
	h.useAssembled(a, "")
	return nil
}

// turnPluginsOff は、利用者の設定で追加プラグイン ids を無効に戻して書き、書いたかを返す（どれも有効でなければ何もしない。窓には、このあとの組み直しの知らせで読み直させる。
// h.mu を持って呼ぶか、立つときに呼ぶ）
func (h *Hub) turnPluginsOff(ids []string) (bool, error) {
	off, err := h.settingsWithPluginsOff(ids, false)
	if err != nil || off == nil {
		return false, err
	}
	if err := h.writeSettings(off.Body); err != nil {
		return false, err
	}
	return true, nil
}

// writeSettings は、常駐がアクションを通さずに決めた利用者の設定 body を書く（h.mu を持って呼ぶか、立つときに呼ぶ。窓への知らせは呼ぶ側）
func (h *Hub) writeSettings(body json.RawMessage) error {
	if err := h.store.Apply(storage.Batch{Settings: &storage.UserBody{User: user, Body: body}}); err != nil {
		return err
	}
	h.settings = body
	return nil
}

// ResetUiMapping は、利用者の設定の UI マッピングの差分を消して既定の UI マッピングに戻し、変わったかを返す（matomezu reset-ui-mapping。
// 窓には、画面の操作で設定が変わったときと同じ changed で知らせる）
func (h *Hub) ResetUiMapping() (bool, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	body, err := h.engine.SettingsWithMappingChangesCleared(h.settingsForPlugins())
	if err != nil || body == nil {
		return false, err
	}
	if err := h.writeSettings(body); err != nil {
		return false, err
	}
	none := []map[string]any{}
	h.broadcastChanged(h.changedEvent(none, none, none, map[string]json.RawMessage{}, engine.Output{Settings: body}, Perform{}, "", ""))
	return true, nil
}

// noteFailed は、追加プラグイン bundles で組んだときに、利用者が有効にしたのに組めなかった物 failed を、利用者の設定で無効に戻して覚える。
// 前に組めなかった物は、利用者が無効のままにしている間は訳を覚えておく（行に出す。常駐が立て直すと消える。h.mu を持って呼ぶか、立つときに呼ぶ）
func (h *Hub) noteFailed(bundles []*plugin.Bundle, failed map[string]string) {
	if failed == nil {
		failed = map[string]string{}
	}
	if _, err := h.turnPluginsOff(slices.Sorted(maps.Keys(failed))); err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not turn the plugins that could not be assembled off:", err)
	}
	ids := make([]string, len(bundles))
	for i, b := range bundles {
		ids[i] = b.Manifest.ID
	}
	if userOff, err := h.engine.DisabledFor(h.settingsForPlugins(), ids); err == nil {
		for id, why := range h.failed {
			if _, now := failed[id]; !now && slices.Contains(userOff, id) {
				failed[id] = why
			}
		}
	}
	h.failed = failed
}

// settingsWithPluginsOff は、利用者の設定で追加プラグイン ids を無効に戻す書き込み（uninstalled ならUI マッピングの差分からも消す。変わらなければ nil）
func (h *Hub) settingsWithPluginsOff(ids []string, uninstalled bool) (*storage.UserBody, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	body, err := h.engine.SettingsWithPluginsOff(h.settingsForPlugins(), ids, uninstalled)
	if err != nil || body == nil {
		return nil, err
	}
	return &storage.UserBody{User: user, Body: body}, nil
}

// errNoPlugin は、外すよう頼まれた id の追加プラグインを足していない
var errNoPlugin = errors.New("no plugin")

// annotationsWithout は、プラグイン id が足した種類のアノテーションを除いた並びの、変わるページの物（どの種類がそのプラグインの物かはエンジンが決める。h.mu を持って呼ぶ）
func (h *Hub) annotationsWithout(id string) (map[string]json.RawMessage, error) {
	kept := map[string]json.RawMessage{}
	for page, body := range h.annotations {
		without, changed, err := h.engine.AnnotationsWithout(id, body)
		if err != nil {
			return nil, err
		}
		if changed {
			kept[page] = without
		}
	}
	return kept, nil
}

// usePlugins はホストのエンジンを組み直し、窓に知らせる。by は、組み直しを起こした設定の変更を頼んだ窓（設定の変更でなければ空）。
// 知らせ plugins には、読めない物のフォルダへ移した物（訳ごとの数）と戻した物の数と by を添える（窓は読み直したあとに知らせる。h.mu を持って呼ぶ）
func (h *Hub) usePlugins(next []*plugin.Bundle, by string) error {
	a, err := h.assemblePlugins(next)
	if err != nil {
		return err
	}
	h.useAssembled(a, by)
	return nil
}

// assembled は、assemblePlugins で組んで確かめた、まだ差し替えていないプラグインの組
type assembled struct {
	next   []*plugin.Bundle
	unmet  map[string][]plugin.Unmet
	failed map[string]string
	before []engine.Warning // 組む前の定義の warning
}

// assemblePlugins は、エンジンを next の組にして、今のブックを確かめられるかを見る（確かめられなければ、エンジンを前の組に戻して error）。
// h.plugins と窓はまだ前のまま。続けて useAssembled で差し替えて知らせるか、unassemble でエンジンを前の組に戻す（h.mu を持って呼ぶ）
func (h *Hub) assemblePlugins(next []*plugin.Bundle) (assembled, error) {
	next = plugin.DependencyOrder(next) // 足す・入れ替えるときも依存先を先に（画面は、この順に既定の UI マッピングへ足す）
	before := h.engine.Warnings()
	// warning の一覧に持つのは、読めない物を移したあと（移す物を 1 冊ずつの warning にしない）
	unmet, failed, err := h.useChecked(next)
	if err != nil {
		h.unassemble()
		return assembled{}, err
	}
	return assembled{next: next, unmet: unmet, failed: failed, before: before}, nil
}

// unassemble は、assemblePlugins で組んだエンジンを、h.plugins の組に戻す（h.mu を持って呼ぶ）
func (h *Hub) unassemble() { h.engineBackTo(h.plugins) }

// useAssembled は、assemblePlugins で組んだ物に h.plugins を差し替え、読めない物を移して、窓に知らせる（h.mu を持って呼ぶ）
func (h *Hub) useAssembled(a assembled, by string) {
	next, unmet, failed, before := a.next, a.unmet, a.failed, a.before
	if err := h.checkAnnotations(); err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not check the annotations:", err)
	}
	if err := h.loadRoles(); err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not read the roles of the subjects:", err)
	}
	if err := h.syncKinds(); err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not tell the storage the kinds of records:", err)
	}
	if err := h.loadVisitorShown(); err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not read what visitor windows are shown:", err)
	}
	if err := h.checkRecords(); err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not check the records:", err)
	}
	if err := h.dropStrayRecipients(); err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not drop the annotations sent to no workroom:", err)
	}
	// 定義の warning は止めずに、新しく出たものだけ常駐のログ（標準エラー）に書く
	for _, n := range h.engine.Warnings() {
		if !slices.Contains(before, n) {
			fmt.Fprintln(os.Stderr, "warning:", n)
		}
	}
	h.plugins = next
	h.unmet = unmet
	h.noteFailed(next, failed)
	h.disabled = h.engine.Disabled()
	h.forgetDroppedOf(next)
	// ビルトインプラグインの版（常駐の版）は動いている間は変わらないので、比べる物には入れない（同じ id で版だけ違う追加プラグインへの入れ替えも知らせる）
	if enabled := h.enabledLocked(h.engine.Enabled(), ""); !slices.Equal(enabled, h.enabled) {
		h.enabled = enabled
		h.tellPluginsChanged(nil)
	}
	h.loadSystemFolders()
	// 読めない物を移し、読めるようになった物を戻す（窓は plugins の知らせで読み直すので、窓には知らせない）。そのあとのブックを確かめ直す
	moved, returned, pages := h.settleLibrary(true)
	migrated := h.takeRecordsMigrated(pages)
	if err := h.checkBooksAndOutsidePages(); err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not check the books:", err)
	}
	h.runCatalog(catalogRebuilt)
	h.pluginsVersion++
	told := map[string]any{"version": h.pluginsVersion}
	if len(moved) > 0 {
		told["moved"] = moved
	}
	if returned > 0 {
		told["returned"] = returned
	}
	if len(migrated) > 0 {
		told["migrated"] = migrated
	}
	if by != "" && (len(moved) > 0 || returned > 0 || len(migrated) > 0) {
		told["by"] = by
	}
	h.broadcast("plugins", told)
	h.broadcastVisitors("plugins", map[string]any{"version": h.pluginsVersion}) // 読み直すだけ（移した物などは渡さない）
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

// Plugins は画面に配る追加プラグインと、変わるたびに進む版（インストール元の記録は、h.mu を離してから読む）
func (h *Hub) Plugins() ([]PluginFiles, int64) {
	h.mu.Lock()
	files := make([]PluginFiles, len(h.plugins))
	dirs := make([]string, len(h.plugins))
	for i, b := range h.plugins {
		files[i] = PluginFiles{ID: b.Manifest.ID, Version: b.Manifest.Version, Title: b.Manifest.Title, Description: b.Manifest.Description}
		dirs[i] = b.Dir
		if !h.servesLocked(b) {
			files[i].Disabled = true
		} else {
			files[i].UI, files[i].CSS = b.UI, b.CSS
		}
	}
	v := h.pluginsVersion
	h.mu.Unlock()
	for i, dir := range dirs {
		files[i].Origin, _ = plugin.ReadOrigin(dir) // 読めない記録は、記録が無いのと同じ（同じ所から来たとは見ない）
	}
	return files, v
}

// servesLocked は、追加プラグイン b のコードとファイルを画面に配るか（無効の物は配らない）。h.mu を持って呼ぶ
func (h *Hub) servesLocked(b *plugin.Bundle) bool {
	return !slices.Contains(h.disabled, b.Manifest.ID)
}

// PluginDir は、画面にファイルを配る追加プラグイン id のフォルダ（無い・無効なら ok が偽）
func (h *Hub) PluginDir(id string) (dir string, ok bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, b := range h.plugins {
		if b.Manifest.ID == id && h.servesLocked(b) {
			return b.Dir, true
		}
	}
	return "", false
}

// PluginClosures は、画面が見た目を確かめる追加プラグインごとの依存先（plugin.Closures。常駐が組むときと同じ組）
func (h *Hub) PluginClosures() map[string][]string {
	h.mu.Lock()
	defer h.mu.Unlock()
	manifests := make([]plugin.Manifest, len(h.plugins))
	for i, b := range h.plugins {
		manifests[i] = b.Manifest
	}
	return plugin.Closures(manifests)
}

// reusePluginsForSettings は、利用者の設定が変わったあと、無効になる追加プラグインか依存先が足りない訳が変わっていれば、エンジンを組み直す
// （窓は読み直す。無効の組が同じで訳だけ変わっても、窓が設定の行の問題を読み直すのに組み直す。by はその設定の変更を頼んだ窓）。
// 組み直せなければ前のまま（理由は標準エラーに書く）。h.mu を持って呼ぶ
func (h *Hub) reusePluginsForSettings(by string) {
	if len(h.plugins) == 0 {
		return
	}
	ids := make([]string, len(h.plugins))
	for i, b := range h.plugins {
		ids[i] = b.Manifest.ID
	}
	userOff, err := h.engine.DisabledFor(h.settingsForPlugins(), ids)
	if err == nil {
		// 組めなかった物は無効に戻してあるので、利用者が有効にし直せば組み直して確かめる
		var unmet map[string][]plugin.Unmet
		if unmet, err = h.unmetIfOff(h.plugins, nil); err == nil {
			now := append(slices.Clone(userOff), slices.Collect(maps.Keys(unmet))...)
			if slices.Equal(sortedCopy(now), sortedCopy(h.disabled)) && reflect.DeepEqual(unmet, h.unmet) {
				return
			}
		}
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not decide which plugins are off:", err)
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

// loadSystemFolders は、今の機能台帳のシステムフォルダの名前（英語）と映すバックヤードを読み直す（h.mu を持って呼ぶか、起動の途中で呼ぶ）
func (h *Hub) loadSystemFolders() {
	folders, err := h.engine.SystemFolders()
	if err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not read the titles of the system folders:", err)
		return
	}
	h.systemFolders = folders
}
