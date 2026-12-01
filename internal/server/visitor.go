package server

import (
	"encoding/json"
	"fmt"
	"os"
)

// ビジターの窓に渡す物: ビジターの窓（JoinVisitor でつないだつながり）には、見せると決めた物だけを渡す（並びに無い物は渡さない）。
// 書庫（ページ・フォルダ）・アノテーション・プラグインは全部、レコードは見せる種類（定義が shownToVisitors を書いた種類）だけ、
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

// VisitorSeesAsset は、アセット id を、ビジターに返してよいか: どれかのページか、値を渡す設定の項目か、見せる種類のレコードが指すか。
// 一度返してよいと分かった id は覚える（ビジターはもう見た物なので、指す物が消えても返す）。覚えていない id のときだけ数え直す
func (h *Hub) VisitorSeesAsset(id string) (bool, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.visitorAssets[id] {
		return true, nil
	}
	bodies := make([]json.RawMessage, 0, len(h.pages))
	for _, p := range h.pages {
		bodies = append(bodies, p.body)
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
