package server

import (
	"encoding/json"
	"fmt"
	"os"

	"github.com/umaxyon/matomezu/internal/engine"
)

type catalogEvent int

const (
	catalogStartup catalogEvent = iota
	catalogRebuilt
	catalogSettings
)

// 台帳にある値を一つずつ別の書き込みで反映する。失敗しても他の配布元の更新を止めない。h.mu を持って呼ぶ。
func (h *Hub) runCatalog(event catalogEvent) {
	plan, err := h.engine.CatalogRuns(h.settings, h.userLangHeld())
	if err != nil {
		fmt.Fprintln(os.Stderr, "catalog:", err)
		return
	}
	if event == catalogSettings && h.catalogLang == plan.Lang {
		return
	}
	h.catalogWarned = nil
	h.catalogLang = plan.Lang

	h.indexCatalogBooks()
	for _, r := range plan.Runs {
		done, _, err := h.performHeld(Perform{catalogInitial: event == catalogStartup, catalogValue: r.Value, Actions: []engine.BulkAction{{Action: r.Action, Args: json.RawMessage("{}")}}})
		if err != nil || !done.OK {
			h.catalogWarned = append(h.catalogWarned, r.Provider)
			fmt.Fprintln(os.Stderr, "warning: could not apply", r.Value, done.Reason, done.Detail, err)
		}
	}
	h.indexCatalogBooks()
}

func (h *Hub) indexCatalogBooks() {
	index, err := h.engine.CatalogBooks(h.backyardRows())
	if err != nil {
		fmt.Fprintln(os.Stderr, "catalog:", err)
		return
	}
	h.catalogHidden = index.Hidden
	h.catalogProviders = index.Providers
}

func (h *Hub) removedCatalogBooks(plugin string) (engine.Output, error) {
	var books []string
	for id, provider := range h.catalogProviders {
		if provider == plugin {
			books = append(books, id)
		}
	}
	if len(books) == 0 {
		return engine.Output{OK: true}, nil
	}
	_, folders := h.rowsOf(books)
	out, err := h.engine.RemovedCatalogBooks(append(folders, h.backyardRows()...), plugin, hubSource{h})
	if err != nil {
		return out, err
	}
	out.Annotations = map[string]json.RawMessage{}
	out.BookAnnotations = map[string]json.RawMessage{}
	for _, id := range out.Books {
		if _, ok := h.bookAnnotations[id]; ok {
			out.BookAnnotations[id] = json.RawMessage("[]")
		}
	}
	for _, p := range out.Pages {
		if _, ok := h.annotations[p.ID]; ok {
			out.Annotations[p.ID] = json.RawMessage("[]")
		}
	}
	return out, nil
}
