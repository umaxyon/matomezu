package server

// アノテーションを持つ: 確かめる・ページごとに引く・置き場所に書く・窓に知らせる

import (
	"encoding/json"
	"fmt"
	"maps"
	"os"
	"slices"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// checkAnnotations は、ブックとブックの外のページ（バインダの中も）のアノテーション（ゴミ箱の中・読めない物は除く。annotatedIn）を今のプラグインで確かめ、効かないもの（種類が無い・形が合わない）の warning の一覧を直す。
// 新しい warning は常駐のログに書く（h.mu を持って呼ぶ）
func (h *Hub) checkAnnotations() error {
	lines := map[string][]engine.Warning{}
	// 組んだブックを全部いっぺんに持たないよう、中のページの大きさで分けて組み、確かめる
	ids := h.stageEntryIDs()
	for _, part := range engine.PartsBySize(len(ids), func(i int) int { return h.pagesSize(ids[i]) }) {
		pairs, _ := h.annotatedIn(ids[part[0]:part[1]])
		if len(pairs) == 0 {
			continue
		}
		found, err := h.engine.CheckAnnotations(pairs)
		if err != nil {
			return err
		}
		maps.Copy(lines, found)
	}
	for _, page := range slices.Sorted(maps.Keys(lines)) {
		for _, line := range lines[page] {
			if !slices.Contains(h.annotationWarnings[page], line) {
				fmt.Fprintln(os.Stderr, "warning:", line)
			}
		}
	}
	h.annotationWarnings = lines
	return nil
}

// pagesSize は、ステージエントリ id の中のページ（ページならそれ自身）の本文の大きさの和（h.mu を持って呼ぶ）
func (h *Hub) pagesSize(id string) int {
	size := len(h.pages[id].body)
	for _, page := range h.pagesIn(id) {
		size += len(h.pages[page].body)
	}
	return size
}

// annotationWarningLines は、効かないアノテーションの warning の 1 行ずつ（ページの id の順。h.mu を持って呼ぶ）
func (h *Hub) annotationWarningLines() []engine.Warning {
	out := []engine.Warning{}
	for _, page := range slices.Sorted(maps.Keys(h.annotationWarnings)) {
		out = append(out, h.annotationWarnings[page]...)
	}
	return out
}

// annotationsIn は、ブック book のページのうち、アノテーションの有るページの id → その並び（h.mu を持って呼ぶ）
func (h *Hub) annotationsIn(book string) map[string]json.RawMessage {
	out := map[string]json.RawMessage{}
	for _, page := range h.pagesIn(book) {
		if list, ok := h.annotations[page]; ok {
			out[page] = list
		}
	}
	return out
}

// putAnnotationLists は、ページごとのアノテーションの並び lists を 1 つのまとまりで書いて持ち、窓に知らせる（h.mu を持って呼ぶ）
func (h *Hub) putAnnotationLists(lists map[string]json.RawMessage) error {
	if len(lists) == 0 {
		return nil
	}
	batch := storage.Batch{}
	pages := slices.Sorted(maps.Keys(lists))
	for _, page := range pages {
		batch.Annotations = append(batch.Annotations, storage.PageBody{Page: page, Body: lists[page]})
	}
	if err := h.store.Apply(batch); err != nil {
		return err
	}
	for _, page := range pages {
		h.applyAnnotations(page, lists[page])
	}
	return nil
}

// heldOn は、レコードかブックが持つアノテーションの並びの付いている所（レコードなら Record、ブック・ブックの外のバインダなら Book）
type heldOn struct {
	Record storage.RecordKey
	Book   string
}

// sweepHeldAnnotations は、アノテーションの有るレコードとブック（ブックの外のバインダも）ごとに、並びを keep で絞り、変わった物を 1 回の書き込みで書いて持つ（h.mu を持って呼ぶ）
func (h *Hub) sweepHeldAnnotations(keep func(on heldOn, body json.RawMessage) (json.RawMessage, bool, error)) error {
	batch := storage.Batch{}
	if err := h.heldAnnotationsKept(&batch, keep); err != nil {
		return err
	}
	if len(batch.RecordAnnotations) == 0 && len(batch.BookAnnotations) == 0 {
		return nil
	}
	if err := h.store.Apply(batch); err != nil {
		return err
	}
	h.holdHeldAnnotations(batch)
	return nil
}

// heldAnnotationsKept は、アノテーションの有るレコードとブックごとに並びを keep で絞り、変わった物を batch に足す（書かない。h.mu を持って呼ぶ）
func (h *Hub) heldAnnotationsKept(batch *storage.Batch, keep func(on heldOn, body json.RawMessage) (json.RawMessage, bool, error)) error {
	for key, body := range h.recordAnnotations {
		kept, changed, err := keep(heldOn{Record: key}, body)
		if err != nil {
			return err
		}
		if changed {
			batch.RecordAnnotations = append(batch.RecordAnnotations, storage.RecordBody{Subject: key.Subject, Record: key.Record, Body: kept})
		}
	}
	for _, id := range slices.Sorted(maps.Keys(h.bookAnnotations)) {
		kept, changed, err := keep(heldOn{Book: id}, h.bookAnnotations[id])
		if err != nil {
			return err
		}
		if changed {
			batch.BookAnnotations = append(batch.BookAnnotations, storage.PageBody{Page: id, Body: kept})
		}
	}
	return nil
}

// holdHeldAnnotations は、書いた batch のレコードとブックのアノテーションの並びを持ち、窓に知らせる（h.mu を持って呼ぶ）
func (h *Hub) holdHeldAnnotations(batch storage.Batch) {
	changed := make([]engine.RecordAnnotations, 0, len(batch.RecordAnnotations))
	for _, r := range batch.RecordAnnotations {
		h.holdRecordAnnotations(storage.RecordKey{Subject: r.Subject, Record: r.Record}, r.Body)
		changed = append(changed, engine.RecordAnnotations{Subject: r.Subject, ID: r.Record, Annotations: r.Body})
	}
	if len(changed) > 0 {
		h.broadcastRecordAnnotations(changed)
	}
	books := make(map[string]json.RawMessage, len(batch.BookAnnotations))
	for _, b := range batch.BookAnnotations {
		h.holdBookAnnotations(b.Page, b.Body)
		books[b.Page] = b.Body
	}
	if len(books) > 0 {
		h.broadcastBookAnnotations(books)
	}
}

// broadcastBookAnnotations は、アノテーションが変わったブック・ブックの外のバインダの新しい並び changed（id → 並び）を、全部のつながりに知らせる
// （ビジターの窓には、見せるブックの、見せる種類の物だけ。h.mu を持って呼ぶ）
func (h *Hub) broadcastBookAnnotations(changed map[string]json.RawMessage) {
	shown, _ := h.visitorAnnotations(changed).(map[string]json.RawMessage)
	for cid, c := range h.conns {
		if _, window := h.clients[cid]; window {
			h.send(c, "book-annotations", map[string]any{"bookAnnotations": changed})
		} else if len(shown) > 0 {
			h.send(c, "book-annotations", map[string]any{"bookAnnotations": shown})
		}
	}
}

// BookAnnotations は、アノテーションの有るブック・ブックの外のバインダの全部（id → 並び。窓が読む。ビジターの窓には VisitorData が見せる物だけにする）
func (h *Hub) BookAnnotations() map[string]json.RawMessage {
	h.mu.Lock()
	defer h.mu.Unlock()
	return maps.Clone(h.bookAnnotations)
}

// holdBookAnnotations は、書き終えたブックかブックの外のバインダ id のアノテーションの並び body を持つ（空の並びなら忘れる。h.mu を持って呼ぶ）
func (h *Hub) holdBookAnnotations(id string, body json.RawMessage) {
	holdList(h.bookAnnotations, id, body)
}

// broadcastRecordAnnotations は、アノテーションが変わったレコードの新しい並び changed を、全部のつながりに知らせる
// （ビジターの窓には、見せる種類のレコードの、見せる種類の物だけ。h.mu を持って呼ぶ）
func (h *Hub) broadcastRecordAnnotations(changed []engine.RecordAnnotations) {
	shown, _ := h.visitorRecordAnnotations(changed).([]engine.RecordAnnotations)
	for cid, c := range h.conns {
		if _, window := h.clients[cid]; window {
			h.send(c, "record-annotations", map[string]any{"recordAnnotations": changed})
		} else if len(shown) > 0 {
			h.send(c, "record-annotations", map[string]any{"recordAnnotations": shown})
		}
	}
}

// RecordAnnotations は、アノテーションの有るレコードの全部（窓が読む。ビジターの窓には VisitorData が見せる物だけにする）
func (h *Hub) RecordAnnotations() []engine.RecordAnnotations {
	h.mu.Lock()
	defer h.mu.Unlock()
	return hubSource{h}.AllRecordAnnotations()
}

// holdRecordAnnotations は、書き終えたレコード key のアノテーションの並び body を持つ（空の並びなら忘れる。h.mu を持って呼ぶ）
func (h *Hub) holdRecordAnnotations(key storage.RecordKey, body json.RawMessage) {
	holdList(h.recordAnnotations, key, body)
}

// holdList は、持ち主ごとのアノテーションの並び held に、key の並び body を持つ（空の並びなら忘れる）
func holdList[K comparable](held map[K]json.RawMessage, key K, body json.RawMessage) {
	var list []json.RawMessage
	if json.Unmarshal(body, &list) == nil && len(list) == 0 {
		delete(held, key)
		return
	}
	held[key] = body
}

// applyAnnotations は、書き終えたページ page のアノテーションの並びを持ち、窓に知らせる（h.mu を持って呼ぶ）
func (h *Hub) applyAnnotations(page string, body json.RawMessage) {
	body = h.holdAnnotations(page, body)
	h.broadcastAnnotations(page, body)
}

// holdAnnotations は、書き終えたページ page のアノテーションの並びを持ち、窓に知らせる並びを返す（空の並びなら消して "[]"。h.mu を持って呼ぶ）
func (h *Hub) holdAnnotations(page string, body json.RawMessage) json.RawMessage {
	var list []json.RawMessage
	if json.Unmarshal(body, &list) == nil && len(list) == 0 {
		delete(h.annotations, page)
		delete(h.annotationWarnings, page)
		return json.RawMessage("[]")
	}
	h.annotations[page] = body
	if len(h.annotationWarnings[page]) > 0 {
		h.recheckAnnotationsOf(page)
	}
	return body
}

// recheckAnnotationsOf は、ページ page のアノテーションだけを確かめ直し、その warning を入れ替える（効かない物が消えたら、その行を外す。
// 確かめられなければ、ログに書いて一覧はそのまま。h.mu を持って呼ぶ）
func (h *Hub) recheckAnnotationsOf(page string) {
	lists := map[string]json.RawMessage{page: h.annotations[page]}
	var pair engine.Annotated
	if book := h.bookOfPage(page); book != "" {
		pair = engine.AnnotatedBook(h.assemble(book, false), lists)
	} else if h.entryNotInBook(page) != "" {
		pair = engine.AnnotatedPage(h.pages[page].body, lists)
	} else {
		delete(h.annotationWarnings, page)
		return
	}
	found, err := h.engine.CheckAnnotations([]engine.Annotated{pair})
	if err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not check the annotations:", err)
		return
	}
	if lines := found[page]; len(lines) > 0 {
		h.annotationWarnings[page] = lines
	} else {
		delete(h.annotationWarnings, page)
	}
}
