package server

// プラグインごとの問題: 設定画面の追加プラグインの行に出す物（立つときに読めずに外した追加プラグイン・有効にしたのに組めない物の訳・そのプラグインの定義のせいで読めない物の数・定義の warning のあるプラグイン）。
// 外した物は立っている間ずっと成り立つので、warning W035 の 1 行と一緒に持つ（ログと AI の actions には、その 1 行が出る）。
// 動いている常駐への入れ替えの失敗は、前の組が残る一度きりの出来事なので持たない（頼んだ相手に断りを返す）

import (
	"encoding/json"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/plugin"
)

// droppedPlugin は、立つときに読めずに外した追加プラグイン 1 つ: 名乗った id（matomezu.json が読めないか、id の決まりに合わなければ空）・フォルダ・warning W035 の 1 行（エンジンが文にできなければ空）
type droppedPlugin struct {
	id   string
	dir  string
	line engine.Warning
}

// NoteDropped は、立つときに変換できずに外した追加プラグインのフォルダ dir と訳 reason を覚える（cmd が NewHub のあとに呼ぶ）
func (h *Hub) NoteDropped(dir string, reason error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.noteDropped(dir, plugin.ManifestID(dir), reason)
}

// noteDropped は、外した追加プラグインを覚える（h.mu を持って呼ぶか、窓が無い立つときに呼ぶ）
func (h *Hub) noteDropped(dir, id string, reason error) {
	if abs, err := filepath.Abs(dir); err == nil {
		dir = abs
	}
	line := engine.Warning{}
	n, err := json.Marshal([]map[string]any{{
		"code":   "W035",
		"plugin": id,
		"params": map[string]string{"dir": dir, "reason": reason.Error()},
	}})
	if err == nil {
		var lines []engine.Warning
		if lines, err = h.engine.WarningLines(n); err == nil && len(lines) == 1 {
			line = lines[0]
		}
	}
	if line == (engine.Warning{}) {
		fmt.Fprintln(os.Stderr, "engine: could not write the warning of a dropped plugin:", err)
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

// PluginProblems は、プラグインごとの問題（GET /api/data の pluginProblems）。利用者が無効にしたプラグインの物は除く（依存先が足りずに無効で組んだ物は除かない）
// （無効のプラグインは、その定義が台帳に無いので読めない物の持ち主になるが、行に問題は出さない。定義の warning は、定義を外して組むので出ない）
type PluginProblems struct {
	Dropped []DroppedPlugin           `json:"dropped"`
	Owners  map[string][]string       `json:"owners"` // 読めない物のフォルダの直下の物の id → 読めない原因の定義のプラグイン（窓は手元の読めない物のフォルダの物を数える）
	Warned  []string                  `json:"warned"` // 定義の warning（台帳アセンブルと窓が見つけた物）のあるプラグイン
	Unmet   map[string][]plugin.Unmet `json:"unmet"`  // 依存先が足りないプラグインごとの、足りない依存先（依存先の id の順。輪は 1 つ）
	Failed  map[string]string         `json:"failed"` // 利用者が有効にしたのに組めず、常駐が無効に戻したプラグインごとの訳（常駐が立て直すまで）
}

// DroppedPlugin は、画面に見せる外した追加プラグイン 1 つ: 名乗った id（無ければ省く）とフォルダの名前（フォルダの場所は見せない）と、
// 保管庫フォルダに入れた物なら、アンインストールに渡す id（保管庫の中のフォルダの名前。名乗った id が読めなくても、写したときの id。--plugin の物で写さなかった物は省く）
type DroppedPlugin struct {
	ID        string `json:"id,omitempty"`
	Folder    string `json:"folder"`
	Uninstall string `json:"uninstall,omitempty"`
}

// windowWarnedCodes は、窓が見つける warning のうち、定義の一部が効いていない物（置けなかったウィジェット。画面の enabled-plugins.ts の WINDOW_WARNED と同じ。TestWindowWarnedCodesAreTheScreens が見張る）
var windowWarnedCodes = []string{"W016", "W017"}

// failedLines は、利用者が有効にしたのに組めない追加プラグインの warning W037 の 1 行ずつ（id の順。h.mu を持って呼ぶ）
func (h *Hub) failedLines() []engine.Warning {
	if len(h.failed) == 0 {
		return nil
	}
	var list []map[string]any
	for _, id := range slices.Sorted(maps.Keys(h.failed)) {
		list = append(list, map[string]any{"code": "W037", "plugin": id, "params": map[string]string{"reason": h.failed[id]}})
	}
	n, err := json.Marshal(list)
	if err == nil {
		var lines []engine.Warning
		if lines, err = h.engine.WarningLines(n); err == nil {
			return lines
		}
	}
	fmt.Fprintln(os.Stderr, "engine: could not write the warnings of the plugins that could not be assembled:", err)
	return nil
}

// windowWarnedOf は、窓が送った warning（{code, plugin, params} の並び）のうち、定義の一部が効いていない物のプラグイン
func windowWarnedOf(warnings json.RawMessage) []string {
	var list []struct {
		Code   string `json:"code"`
		Plugin string `json:"plugin"`
	}
	if json.Unmarshal(warnings, &list) != nil {
		return nil
	}
	var out []string
	for _, w := range list {
		if w.Plugin != "" && slices.Contains(windowWarnedCodes, w.Code) && !slices.Contains(out, w.Plugin) {
			out = append(out, w.Plugin)
		}
	}
	return out
}

// pluginProblems は、今のプラグインごとの問題（h.mu を持って呼ぶ）
func (h *Hub) pluginProblems() PluginProblems {
	out := PluginProblems{Dropped: make([]DroppedPlugin, len(h.dropped)), Owners: map[string][]string{}, Warned: []string{}, Unmet: map[string][]plugin.Unmet{}, Failed: map[string]string{}}
	maps.Copy(out.Unmet, h.unmet)
	maps.Copy(out.Failed, h.failed)
	// 利用者が無効にした物（無効で組んだ物のうち、依存先が足りない物でない物）
	userOff := func(id string) bool {
		_, unmet := h.unmet[id]
		_, failed := h.failed[id]
		return slices.Contains(h.disabled, id) && !unmet && !failed
	}
	for i, d := range h.dropped {
		out.Dropped[i] = DroppedPlugin{ID: d.id, Folder: filepath.Base(d.dir), Uninstall: h.installedID(d.dir)}
	}
	for id, owners := range h.unreadableOwners {
		if kept := slices.DeleteFunc(slices.Clone(owners), userOff); len(kept) > 0 {
			out.Owners[id] = kept
		}
	}
	add := func(ids []string) {
		for _, id := range ids {
			if !slices.Contains(out.Warned, id) && !userOff(id) {
				out.Warned = append(out.Warned, id)
			}
		}
	}
	add(h.engine.Warned())
	add(h.catalogWarned)
	clients := slices.Sorted(maps.Keys(h.windowWarned))
	for _, c := range clients {
		add(h.windowWarned[c])
	}
	return out
}

// PluginProblems は、今のプラグインごとの問題
func (h *Hub) PluginProblems() PluginProblems {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.pluginProblems()
}

// installedID は、保管庫フォルダの下のフォルダ dir の、入れたときの id（保管庫の中の名前。@scope/name も。保管庫の物でなければ空。h.mu を持って呼ぶ）
func (h *Hub) installedID(dir string) string {
	if h.pluginsDir == "" {
		return ""
	}
	rel, err := filepath.Rel(h.pluginsDir, dir)
	if err != nil || rel == "." || strings.HasPrefix(rel, "..") {
		return ""
	}
	return filepath.ToSlash(rel)
}

// PluginState は、入れた追加プラグイン 1 つの様子（matomezu list-plugins の 1 行）。
// State は on（有効）・off（利用者が無効にした）・unmet（依存先が足りずに無効で組んだ）・failed（有効にしたのに組めず、常駐が無効に戻した）・
// dropped（立つときに読めずに外した）。Warned は、有効だが定義の一部が効いていない（設定画面の行と同じ）
type PluginState struct {
	ID      string         `json:"id"`
	Version string         `json:"version,omitempty"` // 外した物には無い
	State   string         `json:"state"`
	Warned  bool           `json:"warned,omitempty"`
	Unmet   []plugin.Unmet `json:"unmet,omitempty"`
	Reason  string         `json:"reason,omitempty"` // failed の訳
}

// PluginStates は、入れた追加プラグインの様子（足した順。そのあとに外した物）。設定画面の行と同じく pluginProblems から決める
func (h *Hub) PluginStates() []PluginState {
	h.mu.Lock()
	defer h.mu.Unlock()
	p := h.pluginProblems()
	out := make([]PluginState, 0, len(h.plugins)+len(p.Dropped))
	for _, b := range h.plugins {
		id := b.Manifest.ID
		s := PluginState{ID: id, Version: b.Manifest.Version, State: "on"}
		if why, ok := p.Failed[id]; ok {
			s.State, s.Reason = "failed", why
		} else if unmet, ok := p.Unmet[id]; ok {
			s.State, s.Unmet = "unmet", unmet
		} else if !h.servesLocked(b) {
			s.State = "off"
		} else {
			s.Warned = slices.Contains(p.Warned, id)
		}
		out = append(out, s)
	}
	for _, d := range p.Dropped {
		id := d.Uninstall
		if id == "" {
			id = d.ID
		}
		if id == "" {
			id = d.Folder
		}
		out = append(out, PluginState{ID: id, State: "dropped"})
	}
	return out
}

// Dropped は、id（名乗った id か、アンインストールに渡す id）が、立つときに読めずに外した追加プラグインか
func (h *Hub) Dropped(id string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return slices.ContainsFunc(h.dropped, func(d droppedPlugin) bool { return d.id == id || h.installedID(d.dir) == id })
}
