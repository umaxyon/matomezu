package server

// 入れた追加プラグイン: 保管庫フォルダの plugins に写した開発者プロジェクト（plugin/install.go）。常駐が立つたびに読む。
// 入れる（入れ直すも）と、無効に戻して足す。外すと、写した物を消し、有効の設定とアノテーションから同じ書き込みで消す

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"slices"

	"github.com/umaxyon/matomezu/internal/plugin"
	"github.com/umaxyon/matomezu/internal/storage"
)

// errCannotInstall は、入れる所（保管庫フォルダ）を持たない常駐
var errCannotInstall = errors.New("this server has no vault folder to install plugins in")

// SetPluginsDir は、入れた追加プラグインを置く保管庫フォルダの plugins を覚える（cmd が NewHub のあとに呼ぶ）
func (h *Hub) SetPluginsDir(dir string) {
	removeStageLeftovers(dir)
	h.mu.Lock()
	defer h.mu.Unlock()
	h.pluginsDir = dir
}

func (h *Hub) installRoot() (string, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.pluginsDir == "" {
		return "", errCannotInstall
	}
	return h.pluginsDir, nil
}

// errOlder は、入っている物より古い版を、そうと言わずに入れようとした
var errOlder = errors.New("it is older than the installed version")

// InstallPlugin は、インストール元 src から取ってきて変換して確かめ、保管庫フォルダの plugins/<id> に写して足す（入れてあれば入れ替える。コマンドの install-plugin）。
// 無効に戻して足す（利用者が設定で有効にする）。入っている物より古い版は、downgrade でなければ断る。足せなければ、前に入れた物に戻す。返すのはプラグインの id
func (h *Hub) InstallPlugin(src plugin.Source, downgrade bool) (string, error) {
	s, err := h.StageSource(src)
	if err != nil {
		return "", err
	}
	defer h.Unstage(s.Staged)
	if s.Change == plugin.VersionOlder && !downgrade {
		return "", fmt.Errorf("%w (%s is installed, this is %s): to install it anyway, add --downgrade", errOlder, s.Installed, s.Version)
	}
	return s.ID, h.installStaged(s.Staged, s.ID, false)
}

// installPlugin は、開発者プロジェクトのフォルダ src を、インストール元 origin の記録と一緒に入れる。
// want が空でなければ、src の名乗る id が want でないときに断る（確かめた物だけを入れる）。
// keepOn（確かめに有効のまま入れ替わると見せた）なら、今も keepsOn のときだけ有効のまま入れ替える
func (h *Hub) installPlugin(src, want string, origin plugin.Origin, keepOn bool) (string, error) {
	h.installMu.Lock()
	defer h.installMu.Unlock()
	root, err := h.installRoot()
	if err != nil {
		return "", err
	}
	var prior *plugin.Origin // 入れ替える前の物のインストール元
	if dir, err := plugin.InstallDir(root, want); want != "" && err == nil {
		prior, _ = plugin.ReadOrigin(dir)
	}
	b, putBack, done, err := plugin.InstallProject(root, src, want, origin, h.engine.Modules(), h.engine.Builtin)
	if errors.Is(err, plugin.ErrOtherID) {
		return "", fmt.Errorf("%w: %v", errStagedChanged, err)
	}
	if err != nil {
		return "", err
	}
	defer done()
	h.mu.Lock()
	defer h.mu.Unlock()
	add := h.addPlugin
	if keepOn && h.keepsOn(b.Manifest.ID, origin, prior) {
		add = h.replacePluginOn
	}
	if err := add(b); err != nil {
		putBack()
		return "", err
	}
	return b.Manifest.ID, nil
}

// keepsOn は、追加プラグイン id を、インストール元 origin の物に有効のまま入れ替えるか: 動いていて、入れ替える前の物 prior と同じ所から来た（h.mu を持って呼ぶ）
func (h *Hub) keepsOn(id string, origin plugin.Origin, prior *plugin.Origin) bool {
	if prior == nil || !prior.Same(origin) || slices.Contains(h.disabled, id) {
		return false
	}
	return slices.ContainsFunc(h.plugins, func(b *plugin.Bundle) bool { return b.Manifest.ID == id })
}

// DisablePlugin は、追加プラグイン id を無効に戻して組み直し、変わったかを返す（もう無効なら何もせず false）。
// アノテーションと UI マッピングの差分は残す（利用者や開発者は直してから有効にし直す）。足していない id は errNoPlugin（matomezu disable-plugin）
func (h *Hub) DisablePlugin(id string) (bool, error) {
	return h.disablePlugin(id, "")
}

// DisableUnbuilt は、利用者の窓が組めなかった追加プラグイン id を、理由 reason で無効に戻して組み直す（DisablePlugin と同じ。
// 常駐が自分で組めなかった物と同じく、理由を W037 に残す。もう無効でも残す）
func (h *Hub) DisableUnbuilt(id, reason string) (bool, error) {
	return h.disablePlugin(id, reason)
}

// disablePlugin は、DisablePlugin と DisableUnbuilt の中身（reason が空でなければ、組めなかった訳に残す）
func (h *Hub) disablePlugin(id, reason string) (bool, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if !slices.ContainsFunc(h.plugins, func(b *plugin.Bundle) bool { return b.Manifest.ID == id }) {
		return false, fmt.Errorf("%w %q", errNoPlugin, id)
	}
	off, err := h.turnPluginsOff([]string{id})
	if err != nil {
		return false, err
	}
	if reason != "" {
		if h.failed == nil {
			h.failed = map[string]string{}
		}
		h.failed[id] = reason
	}
	if !off {
		return false, nil
	}
	return true, h.usePlugins(h.plugins, "")
}

// UninstallPlugin は、入れた追加プラグイン id を外す（立つときに読めずに外した物も外せる）。
// 順は、写した物を保管庫の中の . で始まる作業用のフォルダへ移す → 組んで確かめる → 有効の設定からと、そのプラグインが足した種類のアノテーション（ページ・レコード・ブックの物）を 1 つの書き込みで消す
// → 差し替えて窓に知らせる → 作業用のフォルダを消す。書き込みまでに断られたら、エンジンとフォルダを戻し、何も変えない
func (h *Hub) UninstallPlugin(id string) error {
	h.installMu.Lock()
	defer h.installMu.Unlock()
	root, err := h.installRoot()
	if err != nil {
		return err
	}
	dir, err := plugin.InstallDir(root, id)
	if err != nil {
		return err
	}
	if _, err := os.Stat(dir); err != nil {
		return fmt.Errorf("%w %q installed", errNoPlugin, id)
	}
	// 作業用のフォルダ（立つときに読まない）へ移しておく。消すのは書き込みが済んでから
	tmp, err := os.MkdirTemp(filepath.Dir(dir), ".uninstall-")
	if err != nil {
		return err
	}
	defer func() {
		if err := os.RemoveAll(tmp); err != nil {
			fmt.Fprintln(os.Stderr, "plugin: could not remove the uninstalled plugin", id, err)
		}
	}()
	aside := filepath.Join(tmp, "old")
	if err := os.Rename(dir, aside); err != nil {
		return err
	}
	putBack := func() {
		if err := os.Rename(aside, dir); err != nil {
			fmt.Fprintln(os.Stderr, "plugin: could not put back the installed plugin", id, err)
		}
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	// どの種類がそのプラグインの物かは id で決まるので、組み直す前に決めてよい
	batch := storage.Batch{}
	if batch.Settings, err = h.settingsWithPluginsOff([]string{id}, true); err != nil {
		putBack()
		return err
	}
	removed, err := h.removedCatalogBooks(id)
	if err != nil {
		putBack()
		return err
	}
	plan, err := h.planWrites(removed, "", "", stamp(), "")
	if err != nil {
		putBack()
		return err
	}
	if plan != nil {
		plan.quiet = true
		plan.untouched = true
		plan.batch.Settings = batch.Settings
		batch = plan.batch
	}
	kept, err := h.annotationsWithout(id)
	if err != nil {
		putBack()
		return err
	}
	if err := h.heldAnnotationsKept(&batch, func(on heldOn, body json.RawMessage) (json.RawMessage, bool, error) {
		if _, gone := removed.BookAnnotations[on.Book]; gone {
			return nil, false, nil
		}
		return h.engine.AnnotationsWithout(id, body)
	}); err != nil {
		putBack()
		return err
	}
	for page := range removed.Annotations {
		delete(kept, page)
	}
	pages := slices.Sorted(maps.Keys(kept))
	for _, page := range pages {
		batch.Annotations = append(batch.Annotations, storage.PageBody{Page: page, Body: kept[page]})
	}
	// 組んでいなかった物（立つときに読めずに外した物）を消すときも組み直して、窓に読み直させる（設定と、外した物の行が変わる）
	a, err := h.assemblePlugins(slices.DeleteFunc(slices.Clone(h.plugins), func(b *plugin.Bundle) bool { return b.Manifest.ID == id }))
	if err != nil {
		putBack()
		return err
	}
	if plan != nil || batch.Settings != nil || len(batch.Annotations) > 0 || len(batch.RecordAnnotations) > 0 || len(batch.BookAnnotations) > 0 {
		if err := h.store.Apply(batch); err != nil {
			h.unassemble()
			putBack()
			return err
		}
	}
	if batch.Settings != nil {
		h.settings = batch.Settings.Body
	}
	for _, page := range pages {
		h.applyAnnotations(page, kept[page])
	}
	if plan != nil {
		h.applyWrites(plan, removed, Perform{}, "host", "")
	}
	h.holdHeldAnnotations(batch)
	h.dropped = slices.DeleteFunc(h.dropped, func(d droppedPlugin) bool { return d.dir == dir })
	h.useAssembled(a, "")
	return nil
}
