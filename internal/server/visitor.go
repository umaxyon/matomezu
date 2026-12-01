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
func (h *Hub) VisitorData(data map[string]any) (map[string]any, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.forVisitor(data, visitorDataKeys)
}

// forVisitor は、読み物か知らせ data の、項目 keys だけを、見せる種類のレコードと値を渡す設定の項目だけにした物（h.mu を持って呼ぶ）
func (h *Hub) forVisitor(data map[string]any, keys []string) (map[string]any, error) {
	out := make(map[string]any, len(keys))
	for _, k := range keys {
		v, ok := data[k]
		if !ok {
			continue
		}
		switch k {
		case "settings":
			raw, _ := v.(json.RawMessage)
			shown, err := h.engine.VisitorSettings(raw)
			if err != nil {
				return nil, err
			}
			v = shown
		case "records":
			v = h.visitorRecords(v)
		case "counters":
			v = h.visitorCounters(v)
		}
		out[k] = v
	}
	return out, nil
}

// visitorRecords は、レコード（読み物の種類 → id → レコード、か、知らせの {subject, id, record} の並び）のうち、ビジターの窓に見せる種類の物（h.mu を持って呼ぶ）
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
	panic(fmt.Sprintf("records of an unknown shape %T", v))
}

// visitorCounters は、番号（種類 → 区切り → 番号）のうち、ビジターの窓に見せる種類の物（h.mu を持って呼ぶ）
func (h *Hub) visitorCounters(v any) any {
	out := map[string]map[string]int64{}
	switch counters := v.(type) {
	case map[string]map[string]int64:
		for subject, table := range counters {
			if h.kinds[subject].Visitor {
				out[subject] = table
			}
		}
		return out
	}
	panic(fmt.Sprintf("counters of an unknown shape %T", v))
}

// changedForVisitor は、changed の知らせ event の、ビジターの窓に送る物（作れなければ nil を返し、常駐のログに書く。h.mu を持って呼ぶ）
func (h *Hub) changedForVisitor(event map[string]any) map[string]any {
	out, err := h.forVisitor(event, visitorChangedKeys)
	if err != nil {
		fmt.Fprintln(os.Stderr, stamp(), "could not make a change for visitor windows:", err)
		return nil
	}
	return out
}
