package server

import (
	"encoding/json"
	"slices"
	"strings"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// レコードのアノテーションを AI に見せる: read_records の全文に添える並びと、利用者が話しかけたときの待っている物の行。
// 見せるのは AI に見せる種類（aiBrief を書いた種類）のレコードの物だけ

// recordNotesForAI は、レコード keys（アノテーションの無い物・AI に見せない種類・無いレコードは飛ばす）の、AI に見せる並びと 1 行
func (h *Hub) recordNotesForAI(keys []storage.RecordKey) (map[storage.RecordKey]engine.AIRecordNotes, error) {
	h.mu.Lock()
	items := []engine.RecordAnnotated{}
	kept := []storage.RecordKey{}
	for _, k := range keys {
		body, ok := h.recordNotes[k]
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
	out := map[storage.RecordKey]engine.AIRecordNotes{}
	if len(items) == 0 {
		return out, nil
	}
	lists, err := h.engine.AIRecordAnnotations(items)
	if err != nil {
		return nil, err
	}
	for i, l := range lists {
		out[kept[i]] = l
	}
	return out, nil
}

// annotatedRecords は、アノテーションの有るレコードの全部（種類、続けて id の順）
func (h *Hub) annotatedRecords() []storage.RecordKey {
	h.mu.Lock()
	defer h.mu.Unlock()
	keys := make([]storage.RecordKey, 0, len(h.recordNotes))
	for k := range h.recordNotes {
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
	rows, ok, err := h.engine.AIRows(k.Subject, []json.RawMessage{r.Body}, recordSource{h})
	if err != nil || !ok || len(rows) == 0 {
		return ""
	}
	var row struct {
		Brief string `json:"brief"`
	}
	_ = json.Unmarshal(rows[0], &row)
	return row.Brief
}
