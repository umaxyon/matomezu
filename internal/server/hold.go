package server

import (
	"bytes"
	"encoding/json"
	"fmt"
	"maps"
	"os"
	"reflect"
	"slices"

	"github.com/umaxyon/matomezu/internal/engine"
)

// 窓が中身を持つ物: 窓は、中身を持つステージエントリを名乗る（POST /api/hold）。常駐は、名乗った窓には、その中のページだけを中身ごと知らせ、
// ほかのページはページメタだけにして知らせる（changed の pages）。まだ名乗っていない窓は、何も中身を持たない

// Hold は、窓 id が中身を持つステージエントリを entries に、レコードを records にし、その中の全部のページの行（中身ごと。{"id", "page", "version"}）と、
// 在るレコードの行（中身ごと。{"subject", "id", "record", "version"}）を返す
// （名乗りと行を同じ排他で決めるので、返した行より後の変更は、中身ごと知らせる）。entries が nil なら、名乗ったステージエントリは変えず、pages も nil。知らない窓なら ok が false
func (h *Hub) Hold(id string, entries []string, records []engine.RecordRef) (pages, held []map[string]any, ok bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	c, ok := h.conns[id]
	if !ok {
		return nil, nil, false
	}
	_, window := h.clients[id]
	held = h.holdRecords(c, records, window)
	if entries == nil {
		return nil, held, true
	}
	c.holding = make(map[string]bool, len(entries))
	for _, e := range entries {
		c.holding[e] = true
	}
	// ビジターの窓には、見せるページだけを渡す（visitor.go）
	pages = []map[string]any{}
	for _, page := range slices.Sorted(maps.Keys(h.pages)) {
		if h.holds(c, page) && (window || h.visitorSees(page)) {
			r := h.pages[page]
			if !window {
				h.visitorHanded[page] = true
			}
			pages = append(pages, map[string]any{"id": page, "page": r.body, "version": r.version})
		}
	}
	return pages, held, true
}

// AssetPages は、アセット asset を指すページの id（id の順）。窓が中身を持たないページからも、落としたファイルと同じ物を探すため（中身は、窓が名乗って取る）
func (h *Hub) AssetPages(asset string) ([]string, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	ids := slices.Sorted(maps.Keys(h.pages))
	bodies := make([]json.RawMessage, len(ids))
	for i, id := range ids {
		bodies[i] = h.pages[id].body
	}
	using, err := h.engine.AssetPages(bodies, asset)
	if err != nil {
		return nil, err
	}
	pages := make([]string, 0, len(using))
	for _, id := range using {
		if _, ok := h.pages[id]; ok {
			pages = append(pages, id)
		}
	}
	return pages, nil
}

// holds は、窓 c が、ページ page の中身を持つか: ページか、それを入れているフォルダのどれかを名乗った（h.mu を持って呼ぶ）
func (h *Hub) holds(c *conn, page string) bool {
	if c.holding[page] {
		return true
	}
	for _, at := range h.foldersAbove(page) {
		if c.holding[at] {
			return true
		}
	}
	return false
}

// pagesFor は、窓 c に知らせるページの行 notices（rowNotice の形）: 中身を持たないページは、ページメタだけ（{"id", "page": ページメタだけの行, "version"}。消したページはそのまま）。h.mu を持って呼ぶ
func (h *Hub) pagesFor(c *conn, notices []map[string]any) []map[string]any {
	out := make([]map[string]any, len(notices))
	for i, n := range notices {
		id, _ := n["id"].(string)
		body, has := n["page"].(json.RawMessage)
		if !has || h.holds(c, id) {
			out[i] = n
			continue
		}
		out[i] = map[string]any{"id": id, "page": h.pageMeta(id, body), "version": n["version"]}
	}
	return out
}

// pageMeta は、ページ id の本文 body の、ページメタだけの行。表の行が同じ本文なら、行に覚えた物を使い、無ければ作って行に覚える
// （作れなければ本文のまま。h.mu を持って呼ぶ）
func (h *Hub) pageMeta(id string, body json.RawMessage) json.RawMessage {
	r, ok := h.pages[id]
	same := ok && bytes.Equal(r.body, body)
	if same && r.meta != nil {
		return r.meta
	}
	meta, err := h.engine.PageMetaRow(body)
	if err != nil {
		fmt.Fprintln(os.Stderr, stamp(), "the page meta of", id, "cannot be made:", err)
		return body
	}
	if same {
		r.meta = meta
		h.pages[id] = r
	}
	return meta
}

// nothingIn は、知らせ event の項目が、どれも空の並びか表か
func nothingIn(event map[string]any) bool {
	for _, v := range event {
		r := reflect.ValueOf(v)
		if (r.Kind() != reflect.Slice && r.Kind() != reflect.Map) || r.Len() != 0 {
			return false
		}
	}
	return true
}

// broadcastChanged は、changed の知らせ event を、つながりごとに、中身を持たないページをページメタだけに、中身を持たないレコードを後読みフィールドを抜いた行にして送る。
// ビジターの窓には、ビジターの窓に送る物だけにして送る（visitor.go。送る物が残らなければ送らない。h.mu を持って呼ぶ）
func (h *Hub) broadcastChanged(event map[string]any) {
	var forVisitor map[string]any
	for id, c := range h.conns {
		from := event
		if _, window := h.clients[id]; !window {
			if forVisitor == nil {
				forVisitor = h.changedForVisitor(event)
			}
			if nothingIn(forVisitor) {
				continue
			}
			from = forVisitor
		}
		own := make(map[string]any, len(from))
		for k, v := range from {
			own[k] = v
		}
		pages, _ := from["pages"].([]map[string]any)
		own["pages"] = h.pagesFor(c, pages)
		records, _ := from["records"].([]map[string]any)
		own["records"] = h.recordsFor(c, records)
		h.send(c, "changed", own)
	}
}
