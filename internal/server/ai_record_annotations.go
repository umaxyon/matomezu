package server

import (
	"bytes"
	"encoding/json"
	"slices"
	"strings"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// レコードのアノテーションを AI に見せる: read_records の全文に添える並びと、利用者が話しかけたときの待っている物の行。
// 見せるのは AI に見せる種類（aiBrief を書いた種類）のレコードの物だけ

// recordAnnotationsForAI は、レコード keys（アノテーションの無い物・AI に見せない種類・無いレコードは飛ばす）の、AI に見せる並びと 1 行
func (h *Hub) recordAnnotationsForAI(keys []storage.RecordKey) (map[storage.RecordKey]engine.AIHeldAnnotations, error) {
	h.mu.Lock()
	items := []engine.RecordAnnotated{}
	kept := []storage.RecordKey{}
	for _, k := range keys {
		body, ok := h.recordAnnotations[k]
		if !ok || !h.kinds[k.Subject].AI {
			continue
		}
		r, err := h.store.Record(k.Subject, k.Record)
		if err != nil {
			h.mu.Unlock()
			return nil, err
		}
		if r == nil {
			continue
		}
		items = append(items, engine.RecordAnnotated{Subject: k.Subject, ID: k.Record, Record: r.Body, Annotations: body})
		kept = append(kept, k)
	}
	h.mu.Unlock()
	out := map[storage.RecordKey]engine.AIHeldAnnotations{}
	if len(items) == 0 {
		return out, nil
	}
	lists, err := h.engine.AIRecordAnnotations(items)
	if err != nil {
		return nil, err
	}
	for i, l := range lists {
		for j, a := range l.Annotations {
			l.Annotations[j] = h.shownNamed(a)
		}
		out[kept[i]] = l
	}
	return out, nil
}

// shownNamed は、AI に見せるアノテーション a の、鳥レンジ表示対象に名前を添えた物（レコードは AI に見せる一覧の題、書庫の物はその名前、
// ページの中の物 item はページの名前を pageName に。ページのタイプ page-type と作例 example はエンジンが添えたまま。AI 間メッセージ message と、引けない物・AI に見せない書庫の物には添えない。鳥レンジが無ければ a のまま。h.mu を持たずに呼ぶ）
func (h *Hub) shownNamed(a json.RawMessage) json.RawMessage {
	if !bytes.Contains(a, []byte(`"regions"`)) {
		return a
	}
	var m map[string]any
	if json.Unmarshal(a, &m) != nil {
		return a
	}
	anchors, _ := m["anchors"].([]any)
	changed := false
	for _, x := range anchors {
		r, ok := x.(map[string]any)
		if !ok {
			continue
		}
		c, ok := r["content"].(map[string]any)
		if !ok {
			continue
		}
		kind, _ := c["kind"].(string)
		id, _ := c["id"].(string)
		if kind == shownItem {
			page, _ := c["page"].(string)
			if name := h.libraryTitle(shownPage, page); name != "" {
				c["pageName"] = name
				changed = true
			}
			continue
		}
		if kind == shownMessage || kind == shownPageType || kind == shownExample {
			continue
		}
		name := h.libraryTitle(kind, id)
		if !shownInLibrary(kind) {
			name = h.recordTitle(storage.RecordKey{Subject: kind, Record: id})
		}
		if name != "" {
			c["name"] = name
			changed = true
		}
	}
	if !changed {
		return a
	}
	b, err := json.Marshal(m)
	if err != nil {
		return a
	}
	return b
}

// 鳥レンジ表示対象の種類のうち、レコードでない物（core/annotation.ts の SHOWN_KINDS と同じ言葉。test/plugins/base/shown.test.ts が見張る）
const (
	shownBook     = "book"
	shownPage     = "page"
	shownBinder   = "binder"
	shownFolder   = "folder"
	shownItem     = "item"
	shownPageType = "page-type" // 名前はエンジンが機能台帳から添える（web/src/engine/annotations.ts）
	shownExample  = "example"   // 同じ
	shownMessage  = "message"
)

// shownInLibrary は、鳥レンジ表示対象の種類 kind が書庫の物か
func shownInLibrary(kind string) bool {
	return kind == shownBook || kind == shownPage || kind == shownBinder || kind == shownFolder
}

// libraryTitle は、鳥レンジ表示対象の種類 kind の書庫の物 id の名前（書庫の物でないか、無いか、AI に見せない物 outOfSight なら空）
func (h *Hub) libraryTitle(kind, id string) string {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.outOfSight(id) {
		return ""
	}
	switch kind {
	case shownBook:
		if h.hasBook(id) {
			return bodyTitle(h.folders[id].body)
		}
	case shownPage:
		if p, ok := h.pages[id]; ok {
			return bodyTitle(p.body)
		}
	case shownBinder, shownFolder:
		if f, ok := h.folders[id]; ok {
			return bodyTitle(f.body)
		}
	}
	return ""
}

// annotatedRecords は、アノテーションの有るレコードの全部（種類、続けて id の順）
func (h *Hub) annotatedRecords() []storage.RecordKey {
	h.mu.Lock()
	defer h.mu.Unlock()
	keys := make([]storage.RecordKey, 0, len(h.recordAnnotations))
	for k := range h.recordAnnotations {
		keys = append(keys, k)
	}
	slices.SortFunc(keys, func(a, b storage.RecordKey) int {
		if c := strings.Compare(a.Subject, b.Subject); c != 0 {
			return c
		}
		return strings.Compare(a.Record, b.Record)
	})
	return keys
}

// recordTitle は、レコード k の、AI に見せる一覧の題（aiBrief。引けなければ空）
func (h *Hub) recordTitle(k storage.RecordKey) string {
	h.mu.Lock()
	defer h.mu.Unlock()
	r, err := h.store.Record(k.Subject, k.Record)
	if err != nil || r == nil {
		return ""
	}
	rows, ok, err := h.engine.AIRows(k.Subject, []json.RawMessage{r.Body}, hubSource{h})
	if err != nil || !ok || len(rows) == 0 {
		return ""
	}
	var row struct {
		Brief string `json:"brief"`
	}
	_ = json.Unmarshal(rows[0], &row)
	return row.Brief
}
