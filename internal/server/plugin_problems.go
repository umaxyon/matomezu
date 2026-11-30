package server

// プラグインごとの問題: 設定の追加プラグインの行に出す物（立つときに読めずに外した追加プラグイン・そのプラグインの定義のせいで読めない物の数・定義の warning のあるプラグイン）。
// 外した物は立っている間ずっと成り立つので、warning W035 の 1 行と一緒に持つ（ログと AI の actions には、その 1 行が出る）。
// 動いている常駐への入れ替えの失敗は、前の組が残る一度きりの出来事なので持たない（頼んだ相手に断りを返す）

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"slices"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/plugin"
)

// droppedPlugin は、立つときに読めずに外した追加プラグイン 1 つ: 名乗った id（matomezu.json が読めなければ空）・フォルダ・warning W035 の 1 行
type droppedPlugin struct {
	id   string
	dir  string
	line string
}

// NoteDropped は、立つときに変換できずに外した追加プラグインのフォルダ dir と訳 reason を覚える（cmd が NewHub のあとに呼ぶ）
func (h *Hub) NoteDropped(dir string, reason error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.noteDropped(dir, plugin.ManifestID(dir), reason)
}

// noteDropped は、外した追加プラグインを覚える（h.mu を持って呼ぶか、窓が無い立つときに呼ぶ）
func (h *Hub) noteDropped(dir, id string, reason error) {
	n, err := json.Marshal([]map[string]any{{
		"code":   "W035",
		"plugin": id,
		"params": map[string]string{"dir": dir, "reason": reason.Error()},
	}})
	line := fmt.Sprintf("W035 %s: added plugin in %s is not added (%v)", id, dir, reason)
	if err == nil {
		if lines, err := h.engine.WarningLines(n); err == nil && len(lines) == 1 {
			line = lines[0]
		}
	}
	if abs, err := filepath.Abs(dir); err == nil {
		dir = abs
	}
	h.dropped = append(h.dropped, droppedPlugin{id: id, dir: dir, line: line})
}

// forgetDroppedOf は、足した追加プラグイン used と同じフォルダの、外した物の覚えを消す（同じフォルダを足し直せたら、もう外れていない。h.mu を持って呼ぶ）。
// 同じ id の別のフォルダ（同じプラグインの別の版）が足してあっても、外した物は外したまま
func (h *Hub) forgetDroppedOf(used []*plugin.Bundle) {
	h.dropped = slices.DeleteFunc(h.dropped, func(d droppedPlugin) bool {
		return slices.ContainsFunc(used, func(b *plugin.Bundle) bool { return b.Dir == d.dir })
	})
}

// PluginProblems は、プラグインごとの問題（画面の口が答える物）
type PluginProblems struct {
	Dropped    []DroppedPlugin          `json:"dropped"`
	Unreadable []engine.UnreadableOwned `json:"unreadable"`
	Warned     []string                 `json:"warned"`
}

// DroppedPlugin は、画面に見せる外した追加プラグイン 1 つ: 名乗った id（無ければ省く）とフォルダの名前（フォルダの場所は見せない）
type DroppedPlugin struct {
	ID     string `json:"id,omitempty"`
	Folder string `json:"folder"`
}

// PluginProblems は、今のプラグインごとの問題。全部の行を見るので、行を写してから h.mu を離して引く
func (h *Hub) PluginProblems() (PluginProblems, error) {
	h.mu.Lock()
	pages, folders := h.allRows()
	dropped := make([]DroppedPlugin, len(h.dropped))
	for i, d := range h.dropped {
		dropped[i] = DroppedPlugin{ID: d.id, Folder: filepath.Base(d.dir)}
	}
	disabled := slices.Clone(h.disabled)
	h.mu.Unlock()
	got, err := h.engine.PluginProblems(pages, folders)
	if err != nil {
		return PluginProblems{}, err
	}
	// 利用者が無効にしたプラグインは、その定義が台帳に無いので読めない物の持ち主になるが、行に問題は出さない
	got.Unreadable = slices.DeleteFunc(got.Unreadable, func(u engine.UnreadableOwned) bool { return slices.Contains(disabled, u.Plugin) })
	got.Warned = slices.DeleteFunc(got.Warned, func(id string) bool { return slices.Contains(disabled, id) })
	if got.Unreadable == nil {
		got.Unreadable = []engine.UnreadableOwned{}
	}
	if got.Warned == nil {
		got.Warned = []string{}
	}
	return PluginProblems{Dropped: dropped, Unreadable: got.Unreadable, Warned: got.Warned}, nil
}
