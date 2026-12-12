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

// InstallPlugin は、開発者プロジェクトのフォルダ src を変換して確かめ、保管庫フォルダの plugins/<id> に写して足す（入れてあれば入れ替える）。
// 無効に戻して足す（利用者が設定で有効にする）。足せなければ、前に入れた物に戻す。返すのはプラグインの id
func (h *Hub) InstallPlugin(src string) (string, error) {
	return h.installPlugin(src, "")
}

// installPlugin は InstallPlugin。want が空でなければ、src の名乗る id が want でないときに断る（画面で確かめた物だけを入れる）
func (h *Hub) installPlugin(src, want string) (string, error) {
	h.installMu.Lock()
	defer h.installMu.Unlock()
	root, err := h.installRoot()
	if err != nil {
		return "", err
	}
	first, err := plugin.Build(src, h.engine.Modules())
	if err != nil {
		return "", err
	}
	if err := plugin.BuiltinDependency(first.Manifest, h.engine.Builtin); err != nil {
		return "", err
	}
	id := first.Manifest.ID
	if want != "" && id != want {
		return "", fmt.Errorf("%w: it names %q, not %q", errStagedChanged, id, want)
	}
	dir, err := plugin.InstallDir(root, id)
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(filepath.Dir(dir), 0o755); err != nil {
		return "", err
	}
	// 写すのは . で始まる作業用のフォルダ（立つときに読まない）。揃ってから入れ替える
	tmp, err := os.MkdirTemp(filepath.Dir(dir), ".install-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(tmp)
	copied := filepath.Join(tmp, "new")
	if err := plugin.CopyProject(src, copied); err != nil {
		return "", err
	}
	old := filepath.Join(tmp, "old")
	hadOld := false
	if _, err := os.Stat(dir); err == nil {
		if err := os.Rename(dir, old); err != nil {
			return "", err
		}
		hadOld = true
	}
	putBack := func() {
		_ = os.RemoveAll(dir)
		if hadOld {
			if err := os.Rename(old, dir); err != nil {
				fmt.Fprintln(os.Stderr, "plugin: could not put back the installed plugin", id, err)
			}
		}
	}
	if err := os.Rename(copied, dir); err != nil {
		putBack()
		return "", err
	}
	b, err := plugin.Build(dir, h.engine.Modules())
	if err == nil && b.Manifest.ID != id {
		err = fmt.Errorf("plugin %s: the copied project names %q, not %q", src, b.Manifest.ID, id)
	}
	if err != nil {
		putBack()
		return "", err
	}
	b.Installed = true
	h.mu.Lock()
	defer h.mu.Unlock()
	if err := h.addPlugin(b); err != nil {
		putBack()
		return "", err
	}
	return id, nil
}

// DisableFromScreen は、窓が組み込めなかった追加プラグイン id を、リンクした物もインストールした物も無効に戻して組み直す
// （アノテーションは残す。利用者や開発者は直してから有効にし直す）。もう足していない id は errNoPlugin
func (h *Hub) DisableFromScreen(id string) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	if !slices.ContainsFunc(h.plugins, func(b *plugin.Bundle) bool { return b.Manifest.ID == id }) {
		return fmt.Errorf("%w %q", errNoPlugin, id)
	}
	off, err := h.turnPluginsOff([]string{id})
	if err != nil || !off {
		return err
	}
	return h.usePlugins(h.plugins, "")
}

// UninstallPlugin は、入れた追加プラグイン id を外す（立つときに読めずに外した物も外せる）。開発者のフォルダを読む同じ id の物が足してあれば、それは外さない。
// 順は、写した物を保管庫の中の . で始まる作業用のフォルダへ移す → 組んで確かめる → 有効の設定からと、そのプラグインが足した種類のアノテーションを 1 つの書き込みで消す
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
	// 開発者のフォルダを読む同じ id の物が残るなら、その物の有効の設定とアノテーションは消さない（どの種類がそのプラグインの物かは id で決まるので、組み直す前に決めてよい）
	batch := storage.Batch{}
	kept := map[string]json.RawMessage{}
	if !h.linkedAs(id) {
		if batch.Settings, err = h.settingsWithPluginsOff([]string{id}, true); err != nil {
			putBack()
			return err
		}
		if kept, err = h.annotationsWithout(id); err != nil {
			putBack()
			return err
		}
	}
	pages := slices.Sorted(maps.Keys(kept))
	for _, page := range pages {
		batch.Annotations = append(batch.Annotations, storage.PageBody{Page: page, Body: kept[page]})
	}
	// 組んでいなかった物（立つときに読めずに外した物）を消すときも組み直して、窓に読み直させる（設定と、外した物の行が変わる）
	a, err := h.assemblePlugins(slices.DeleteFunc(slices.Clone(h.plugins), func(b *plugin.Bundle) bool { return b.Installed && b.Manifest.ID == id }))
	if err != nil {
		putBack()
		return err
	}
	if batch.Settings != nil || len(batch.Annotations) > 0 {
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
	h.dropped = slices.DeleteFunc(h.dropped, func(d droppedPlugin) bool { return d.dir == dir })
	h.useAssembled(a, "")
	return nil
}

// linkedAs は、開発者のフォルダを読む（リンクした）同じ id の追加プラグインが組まれているか（アンインストールしても、その物の設定とアノテーションは残る。h.mu を持って呼ぶ）
func (h *Hub) linkedAs(id string) bool {
	return slices.ContainsFunc(h.plugins, func(b *plugin.Bundle) bool { return !b.Installed && b.Manifest.ID == id })
}
