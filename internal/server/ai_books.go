package server

// AI の list_books と read_book（GET /api/ai/books・GET /api/ai/books/{id}）

import (
	"encoding/json"
	"errors"
	"net/http"

	"github.com/umaxyon/matomezu/internal/engine"
)

func (o Options) aiBooks(w http.ResponseWriter, r *http.Request) {
	awaiting := awaitingFor(o.Hub.workroomOfParticipant(participantOf(r)))
	books := o.Hub.AIBooks()
	warnings := o.Hub.BookWarnings()
	annotations, err := o.Hub.AIAnnotations(nil)
	if err != nil {
		readFailed(w, err)
		return
	}
	bookAnnotations, err := o.Hub.AIBookAnnotations(nil)
	if err != nil {
		readFailed(w, err)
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
		h := head{ID: b.ID, Title: b.Title, Version: b.Version, Awaits: len(pick(annotations[b.ID], awaiting)) + len(pick(bookAnnotations[b.ID].Annotations, awaiting))}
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
		readFailed(w, err)
		return
	}
	// ブックそのもののアノテーション（無ければ空の並び）
	notes, err := o.bookAnnotationsOf(b.ID)
	if err != nil {
		readFailed(w, err)
		return
	}
	if r.URL.Query().Get("outline") != "" {
		// バインダ背景の計算を打ち切ったら、目次を作れない（outlineBook は本文のまま返す）ので断る
		var stopped error
		background := func(page json.RawMessage) (json.RawMessage, error) {
			shown, err := o.Hub.AIBinderBackground(page)
			if errors.Is(err, engine.ErrTimedOut) {
				stopped = err
			}
			return shown, err
		}
		outlined := outlineBook(b.Body, o.Hub.PageVersion, o.Hub.Referred, o.Hub.AIPageSizes(b.ID), background)
		if stopped != nil {
			readFailed(w, stopped)
			return
		}
		writeJSON(w, map[string]any{"id": b.ID, "book": outlined, "version": b.Version, "annotations": list, "bookAnnotations": notes})
		return
	}
	answer := map[string]any{"id": b.ID, "version": b.Version, "annotations": list, "bookAnnotations": notes}
	placed, err := o.Hub.AIPlaced(b.Body)
	switch {
	case errors.Is(err, engine.ErrTimedOut):
		noteTimedOut("the drawn results of a book", err)
		answer["timedOut"] = timedOutAnswer()
	case err != nil:
		readFailed(w, err)
		return
	default:
		answer["placed"] = placed
	}
	shown, err := o.Hub.AIBook(b.ID, b.Body)
	if err != nil {
		readFailed(w, err)
		return
	}
	answer["book"] = shown
	writeJSON(w, answer)
}
