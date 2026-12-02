package server

import (
	"encoding/json"
	"fmt"
	"os"
	"slices"

	"github.com/umaxyon/matomezu/internal/storage"
)

// ビジターの窓に渡す物: ビジターの窓（JoinVisitor でつないだつながり）には、見せると決めた物だけを渡す（並びに無い物は渡さない）。
// 書庫（ページ・フォルダ）とアノテーションは、中を見せると名乗らないバックヤード（定義の shownToVisitors。定義の無い物も）の行と中の物を除いた物、プラグインは全部、
// レコードは見せる種類（定義が shownToVisitors を書いた種類）だけ、
// 利用者の設定は値を渡す項目（同じく定義が名乗る）だけ。参加者の様子・ホスト・更新・承認待ちの AI 間メッセージなどは渡さない。
// 読み物（GET /api/data）と変わりの知らせ（changed）は、ここで削る。ほかの知らせは、broadcastAll で送る物だけがビジターの窓に届く

// visitorDataKeys は、ビジターの窓が読む GET /api/data の項目
var visitorDataKeys = []string{"pages", "folders", "settings", "annotations", "records", "counters", "plugins", "enabledPlugins", "pluginClosures", "touched", "unreadableBooks"}

// visitorChangedKeys は、ビジターの窓に送る changed の項目（行った窓だけに要る物と、AI の変わりを知らせる物は渡さない）
var visitorChangedKeys = []string{"pages", "folders", "books", "annotations", "records", "counters", "settings", "unreadableBooks"}

// VisitorData は、GET /api/data の読み物 data から、ビジターの窓に渡す物だけにした物
func (h *Hub) VisitorData(data map[string]any) map[string]any {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.forVisitor(data, visitorDataKeys)
}

// changedForVisitor は、changed の知らせ event の、ビジターの窓に送る物（h.mu を持って呼ぶ）
func (h *Hub) changedForVisitor(event map[string]any) map[string]any {
	return h.forVisitor(event, visitorChangedKeys)
}

// forVisitor は、読み物か知らせ data の、項目 keys だけを、見せる種類のレコードと値を渡す設定の項目だけにした物。
// 削れない形の項目は渡さず、常駐のログに書く（ほかの項目は渡す。h.mu を持って呼ぶ）
func (h *Hub) forVisitor(data map[string]any, keys []string) map[string]any {
	out := make(map[string]any, len(keys))
	for _, k := range keys {
		v, ok := data[k]
		if !ok {
			continue
		}
		switch k {
		case "pages", "folders":
			v = h.visitorRows(v)
		case "books":
			v = h.visitorIDs(v)
		case "annotations":
			v = h.visitorAnnotations(v)
		case "touched":
			v = h.visitorByID(v)
		case "settings":
			v = h.visitorSettings(v)
		case "records":
			v = h.visitorRecords(v)
		case "counters":
			v = h.visitorCounters(v)
		}
		if v == nil {
			fmt.Fprintln(os.Stderr, stamp(), "left out", k, "for visitor windows")
			continue
		}
		out[k] = v
	}
	return out
}

// loadVisitorShown は、ビジターの窓に見せると名乗った物を、今の機能台帳から読み直す（読めなければ、どのバックヤードの中もアノテーションも見せない。h.mu を持って呼ぶ）
func (h *Hub) loadVisitorShown() error {
	h.visitorBackyards, h.visitorNotes = map[string]bool{}, map[string]bool{}
	shown, err := h.engine.VisitorShown()
	if err != nil {
		return err
	}
	for _, b := range shown.Backyards {
		h.visitorBackyards[b] = true
	}
	for _, a := range shown.Annotations {
		h.visitorNotes[a] = true
	}
	return nil
}

// visitorSees は、エントリかフォルダ id を、ビジターの窓に見せるか: それ自身と上のフォルダに、中を見せると名乗らないバックヤード（定義の無い物も）が無いか（h.mu を持って呼ぶ）
func (h *Hub) visitorSees(id string) bool {
	for _, at := range append([]string{id}, h.foldersAbove(id)...) {
		if f, ok := h.folders[at]; ok && f.role == storage.RoleBackyard && !h.visitorBackyards[f.backyard] {
			return false
		}
	}
	return true
}

// broadcastAllAbout は、エントリ id についての知らせを、ビジターの窓も含めて全部のつながりに知らせる（ビジターの窓には、id を見せるときだけ。h.mu を持って呼ぶ）
func (h *Hub) broadcastAllAbout(id, name string, v any) {
	sees := h.visitorSees(id)
	for cid, c := range h.conns {
		if _, window := h.clients[cid]; window || sees {
			h.send(c, name, v)
		}
	}
}

// visitorRows は、ページかフォルダの行（読み物の storage.Page・storage.Folder の並びか、知らせの {id, page か folder, version} の並び）の、ビジターの窓に渡す物。
// 読み物は見せない行を除き、知らせは見せない行を消した知らせにする（見せない所へ移った行も、窓から消える。ほかの形なら nil。h.mu を持って呼ぶ）
func (h *Hub) visitorRows(v any) any {
	switch rows := v.(type) {
	case []storage.Page:
		return slices.DeleteFunc(slices.Clone(rows), func(p storage.Page) bool { return !h.visitorSees(p.ID) })
	case []storage.Folder:
		return slices.DeleteFunc(slices.Clone(rows), func(f storage.Folder) bool { return !h.visitorSees(f.ID) })
	case []map[string]any:
		out := make([]map[string]any, 0, len(rows))
		for _, r := range rows {
			id, _ := r["id"].(string)
			if removed, _ := r["removed"].(bool); removed || h.visitorSees(id) {
				out = append(out, r)
				continue
			}
			out = append(out, map[string]any{"id": id, "removed": true, "version": r["version"]})
		}
		return out
	}
	return nil
}

// visitorIDs は、id の並びのうち、ビジターの窓に見せる物（ほかの形なら nil。h.mu を持って呼ぶ）
func (h *Hub) visitorIDs(v any) any {
	ids, ok := v.([]string)
	if !ok {
		return nil
	}
	return slices.DeleteFunc(slices.Clone(ids), func(id string) bool { return !h.visitorSees(id) })
}

// visitorByID は、ブック id → 触った時刻のうち、ビジターの窓に見せるブックの物（ほかの形なら nil。h.mu を持って呼ぶ）
func (h *Hub) visitorByID(v any) any {
	byID, ok := v.(map[string]string)
	if !ok {
		return nil
	}
	out := make(map[string]string, len(byID))
	for id, at := range byID {
		if h.visitorSees(id) {
			out[id] = at
		}
	}
	return out
}

// visitorAnnotations は、ページ id → アノテーションの並びのうち、ビジターの窓に見せるページの、見せる種類の物（ほかの形なら nil。h.mu を持って呼ぶ）
func (h *Hub) visitorAnnotations(v any) any {
	byPage, ok := v.(map[string]json.RawMessage)
	if !ok {
		return nil
	}
	out := make(map[string]json.RawMessage, len(byPage))
	for page, list := range byPage {
		if !h.visitorSees(page) {
			continue
		}
		shown, ok := h.visitorNotesOf(list)
		if !ok {
			return nil
		}
		out[page] = shown
	}
	return out
}

// visitorNotesOf は、1 ページのアノテーションの並び list のうち、ビジターの窓に見せる種類の物（読めなければ ok が false。h.mu を持って呼ぶ）
func (h *Hub) visitorNotesOf(list json.RawMessage) (json.RawMessage, bool) {
	var all []json.RawMessage
	if json.Unmarshal(list, &all) != nil {
		return nil, false
	}
	shown := make([]json.RawMessage, 0, len(all))
	for _, a := range all {
		var head struct {
			Annotation string `json:"annotation"`
		}
		if json.Unmarshal(a, &head) == nil && h.visitorNotes[head.Annotation] {
			shown = append(shown, a)
		}
	}
	if len(shown) == len(all) {
		return list, true
	}
	out, err := json.Marshal(shown)
	return out, err == nil
}

// broadcastAnnotations は、ページ page のアノテーションの並び list を、ビジターの窓も含めて全部のつながりに知らせる
// （ビジターの窓には、見せるページなら、見せる種類の物だけ。h.mu を持って呼ぶ）
func (h *Hub) broadcastAnnotations(page string, list json.RawMessage) {
	shown, ok := json.RawMessage(nil), h.visitorSees(page)
	if ok {
		shown, ok = h.visitorNotesOf(list)
	}
	for cid, c := range h.conns {
		if _, window := h.clients[cid]; window {
			h.send(c, "annotations", map[string]any{"page": page, "annotations": list})
		} else if ok {
			h.send(c, "annotations", map[string]any{"page": page, "annotations": shown})
		}
	}
}

// visitorSettings は、利用者の設定のうち、値をビジターの窓に渡す項目（削れなければ nil。h.mu を持って呼ぶ）
func (h *Hub) visitorSettings(v any) any {
	raw, ok := v.(json.RawMessage)
	if !ok {
		return nil
	}
	shown, err := h.engine.VisitorSettings(raw)
	if err != nil {
		return nil
	}
	return shown
}

// visitorRecords は、レコード（読み物の種類 → id → レコード、か、知らせの {subject, id, record} の並び）のうち、ビジターの窓に見せる種類の物（ほかの形なら nil。h.mu を持って呼ぶ）
func (h *Hub) visitorRecords(v any) any {
	switch records := v.(type) {
	case map[string]map[string]json.RawMessage:
		out := map[string]map[string]json.RawMessage{}
		for subject, table := range records {
			if h.kinds[subject].Visitor {
				out[subject] = table
			}
		}
		return out
	case []map[string]any:
		out := []map[string]any{}
		for _, r := range records {
			if subject, _ := r["subject"].(string); h.kinds[subject].Visitor {
				out = append(out, r)
			}
		}
		return out
	}
	return nil
}

// visitorCounters は、番号（種類 → 区切り → 番号）のうち、ビジターの窓に見せる種類の物（ほかの形なら nil。h.mu を持って呼ぶ）
func (h *Hub) visitorCounters(v any) any {
	counters, ok := v.(map[string]map[string]int64)
	if !ok {
		return nil
	}
	out := map[string]map[string]int64{}
	for subject, table := range counters {
		if h.kinds[subject].Visitor {
			out[subject] = table
		}
	}
	return out
}

// VisitorSeesAsset は、アセット id を、ビジターに返してよいか: ビジターの窓に見せるどれかのページか、値を渡す設定の項目か、見せる種類のレコードが指すか。
// 一度返してよいと分かった id は覚える（ビジターはもう見た物なので、指す物が消えても返す）。覚えていない id のときだけ数え直す
func (h *Hub) VisitorSeesAsset(id string) (bool, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.visitorAssets[id] {
		return true, nil
	}
	bodies := make([]json.RawMessage, 0, len(h.pages))
	for id, p := range h.pages {
		if h.visitorSees(id) {
			bodies = append(bodies, p.body)
		}
	}
	records := map[string]map[string]json.RawMessage{}
	for subject, table := range h.recordTables {
		if !h.kinds[subject].Visitor {
			continue
		}
		records[subject] = make(map[string]json.RawMessage, len(table))
		for rid, r := range table {
			records[subject][rid] = r.body
		}
	}
	settings, err := h.engine.VisitorSettings(h.settings)
	if err != nil {
		return false, err
	}
	used, err := h.engine.AssetsInUse(bodies, settings, records)
	if err != nil {
		return false, err
	}
	if h.visitorAssets == nil {
		h.visitorAssets = map[string]bool{}
	}
	for _, u := range used.IDs {
		h.visitorAssets[u] = true
	}
	return h.visitorAssets[id], nil
}
