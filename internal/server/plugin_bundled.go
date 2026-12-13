package server

// 同梱プラグイン: 実行ファイルに埋め込んだ zip（cmd が SetBundled で渡す）。画面の設定画面から名指して入れる（インストール元 bundled）。
// 画面には、同梱プラグインごとに、入っている物と比べた様子を渡す（BundledPlugins）

import (
	"errors"
	"fmt"
	"io/fs"

	"github.com/umaxyon/matomezu/internal/plugin"
)

// errNoBundled は、名指した id の同梱プラグインが無い
var errNoBundled = errors.New("no bundled plugin has that id")

// bundledPlugins は、同梱プラグインの fs と、そこから読んだ物
type bundledPlugins struct {
	fsys fs.FS
	list []plugin.Bundled
}

// SetBundled は、同梱プラグインの zip の fs を読んで覚える（cmd が NewHub のあとに呼ぶ）。読めない zip・同じ id が 2 つあれば error
func (h *Hub) SetBundled(fsys fs.FS) error {
	list, err := plugin.ReadBundled(fsys)
	if err != nil {
		return err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	h.bundled = bundledPlugins{fsys: fsys, list: list}
	return nil
}

// fetchBundled は、同梱プラグイン id の zip を、入れる元として広げる
func (h *Hub) fetchBundled(id string) (*fetched, error) {
	h.mu.Lock()
	b := h.bundled
	h.mu.Unlock()
	for _, p := range b.list {
		if p.Manifest.ID != id {
			continue
		}
		body, err := fs.ReadFile(b.fsys, p.File)
		if err != nil {
			return nil, err
		}
		return h.unpack(body, plugin.Origin{Kind: plugin.OriginBundled})
	}
	return nil, fmt.Errorf("%w: %s", errNoBundled, id)
}

// BundledState は、同梱プラグインの、入っている物と比べた様子
type BundledState string

const (
	BundledAbsent BundledState = "absent" // 入っていない（設定画面の同梱プラグインの小見出しに並べる）
	BundledNewer  BundledState = "newer"  // 同梱プラグインから入れた物より、同梱の版が新しい
	BundledHeld   BundledState = "held"   // 同梱プラグインから入れた、同梱と同じか新しい版が入っている
	BundledOther  BundledState = "other"  // 同じ id を、ほかのインストール元から入れてある（新しい版は出さない）
)

// BundledPlugin は、画面に渡す同梱プラグインの 1 つ
type BundledPlugin struct {
	ID          string       `json:"id"`
	Version     string       `json:"version"`
	Title       string       `json:"title"`
	Description string       `json:"description,omitempty"`
	State       BundledState `json:"state"`
}

// BundledPlugins は、同梱プラグインと、入っている物と比べた様子（id の順）
func (h *Hub) BundledPlugins() []BundledPlugin {
	h.mu.Lock()
	list := h.bundled.list
	h.mu.Unlock()
	if len(list) == 0 {
		return nil
	}
	files, _ := h.Plugins()
	out := make([]BundledPlugin, len(list))
	for i, b := range list {
		m := b.Manifest
		out[i] = BundledPlugin{ID: m.ID, Version: m.Version, Title: m.Title, Description: m.Description, State: BundledAbsent}
		for _, f := range files {
			if f.ID == m.ID {
				out[i].State = bundledState(f, m.Version)
			}
		}
	}
	return out
}

// bundledState は、入っている物 f と、同梱の版 version を比べた様子
func bundledState(f PluginFiles, version string) BundledState {
	if f.Origin == nil || f.Origin.Kind != plugin.OriginBundled {
		return BundledOther
	}
	if plugin.CompareVersion(f.Version, version) == plugin.VersionNewer {
		return BundledNewer
	}
	return BundledHeld
}
