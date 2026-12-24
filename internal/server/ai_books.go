package server

// AI の list_books と read_book（GET /api/ai/books・GET /api/ai/books/{id}）

import (
	"encoding/json"
	"net/http"
)

func (o Options) aiBooks(w http.ResponseWriter, r *http.Request) {
	awaiting := awaitingFor(o.Hub.workroomOfParticipant(participantOf(r)))
	books := o.Hub.AIBooks()
	warnings := o.Hub.BookWarnings()
	annotations, err := o.Hub.AIAnnotations(nil)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	bookAnnotations, err := o.Hub.AIBookAnnotations(nil)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	type head struct {
		ID      string `json:"id"`
		Title   string `json:"title"`
		Version int64  `json:"version"`
		Warning string `json:"warning,omitempty"`  // 読めるが、機能台帳に無いアイテムや設定の項目（W007 の 1 行。そのまま残っている）
		Awaits  int    `json:"awaiting,omitempty"` // AI の応えを待つアノテーションの数（ページの物とブックそのものの物）
	}
	heads := make([]head, 0, len(books))
	for _, b := range books {
		// ブックの本文から読むのはブックの名前（title）だけ（ほかの項目は常駐が組む。本文に同じ名前のフィールドがあっても拾わない）
		var body struct {
			Title string `json:"title"`
		}
		_ = json.Unmarshal(b.Body, &body)
		h := head{ID: b.ID, Title: body.Title, Version: b.Version, Awaits: len(pick(annotations[b.ID], awaiting)) + len(pick(bookAnnotations[b.ID].Annotations, awaiting))}
		if n, ok := warnings[b.ID]; ok {
			h.Warning = n.Warning.String()
		}
		heads = append(heads, h)
	}
	writeJSON(w, map[string]any{"books": heads})
}

func (o Options) aiBook(w http.ResponseWriter, r *http.Request) {
	b := o.Hub.Book(r.PathValue("id"))
	if b == nil {
		http.Error(w, "no such book", http.StatusNotFound)
		return
	}
	list, err := o.annotationsOf(b.ID)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	// ブックそのもののアノテーション（無ければ空の並び）
	notes, err := o.bookAnnotationsOf(b.ID)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if r.URL.Query().Get("outline") != "" {
		writeJSON(w, map[string]any{"id": b.ID, "book": outlineBook(b.Body, o.Hub.PageVersion, o.Hub.Referred, o.Hub.AIPageSizes(b.ID), o.Hub.AIBinderBackground), "version": b.Version, "annotations": list, "bookAnnotations": notes})
		return
	}
	placed, err := o.Hub.AIPlaced(b.Body)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	shown, err := o.Hub.AIBook(b.ID, b.Body)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{"id": b.ID, "book": shown, "version": b.Version, "annotations": list, "bookAnnotations": notes, "placed": placed})
}
