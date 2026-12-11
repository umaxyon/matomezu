package server

// ブックの外のステージエントリ（ブックの外のページ・バインダ）を引く: 窓のステージと AI の読む口が使う

import (
	"encoding/json"

	"github.com/umaxyon/matomezu/internal/storage"
)

// stageEntry は、ステージエントリ（ブックか、ブックの外のページ・バインダ）を AI に指し示す形（{"kind", "id"}。kind は book・page・binder）
type stageEntry struct {
	Kind string `json:"kind"`
	ID   string `json:"id"`
}

// stageEntriesNotInBooks は、ブックの外のステージエントリ（書庫ホームかフォルダの直下に在るページとバインダ。ゴミ箱の中・読めない物は入れない）の全部
// （entriesNotInBooks の順。entriesNotInBooks はエンジンに渡す行のための並びで、ゴミ箱の直下の物も持つ。h.mu を持って呼ぶ）
func (h *Hub) stageEntriesNotInBooks() []stageEntry {
	out := []stageEntry{}
	for _, id := range h.entriesNotInBooks() {
		switch {
		case h.entryNotInBook(id) == id:
			out = append(out, stageEntry{Kind: storage.KindPage, ID: id})
		case h.binderNotInBook(id):
			out = append(out, stageEntry{Kind: storage.KindBinder, ID: id})
		}
	}
	return out
}

// binderNotInBook は、id がブックの外のバインダ（書庫ホームかフォルダの直下に在るバインダ。ゴミ箱の中・読めない物は当たらない）か（h.mu を持って呼ぶ）
func (h *Hub) binderNotInBook(id string) bool {
	binder, ok := h.folders[id]
	return ok && binder.role == storage.RoleBinder && h.folders[h.places[id]].isOpen() && !h.outOfSight(id)
}

// pagesNotInBooks は、ブックの外のページ（書庫ホームかフォルダの直下に在るページと、その直下のバインダの中のページ。ゴミ箱の中・読めない物・隠しページは入れない）の id の全部
// （stageEntriesNotInBooks の順、バインダの中は並びの順。h.mu を持って呼ぶ）
func (h *Hub) pagesNotInBooks() []string {
	out := []string{}
	for _, e := range h.stageEntriesNotInBooks() {
		if e.Kind == storage.KindPage {
			out = append(out, e.ID)
			continue
		}
		for _, page := range h.folders[e.ID].entries {
			if _, ok := h.pages[page]; ok && !h.outOfSight(page) {
				out = append(out, page)
			}
		}
	}
	return out
}

// StageEntriesNotInBooks は、ブックの外のステージエントリの全部（stageEntriesNotInBooks）と、その名前（同じ順）
func (h *Hub) StageEntriesNotInBooks() (entries []stageEntry, titles []string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	entries = h.stageEntriesNotInBooks()
	for _, e := range entries {
		title, _ := h.titleOfStageEntry(e.ID)
		titles = append(titles, title)
	}
	return entries, titles
}

// aiSeesPage は、ページ page を AI に見せるか: ブックの中（bookShowingPage）かブックの外のページ（entryNotInBook）で、ゴミ箱の中・読めない物・開けないとしたブックの物・隠しページを除く（h.mu を持って呼ぶ。AIPageOf と同じ決まり）
func (h *Hub) aiSeesPage(page string) bool {
	return h.bookShowingPage(page) != "" || h.entryNotInBook(page) != ""
}

// isBinderBackground は、ページ page がバインダ背景のページか（h.mu を持って呼ぶ）
func (h *Hub) isBinderBackground(page string) bool {
	f, ok := h.folders[h.places[page]]
	return ok && f.role == storage.RoleBinder && f.background == page
}

// AISeesBinderBackground は、ページ page が AI に見せるバインダ背景のページか（read_page が断るときに、読む口を教える）
func (h *Hub) AISeesBinderBackground(page string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.isBinderBackground(page) && h.aiSeesPage(page)
}

// AIPageOf は、AI に見せるページ want と、それを開くステージエントリ（ブックの中ならブック、外ならページかバインダ）。
// 見せない所（ゴミ箱の中・読めない物・開けないとしたブック）のページと、隠しページと、バインダ背景のページ（AIBinderBackgroundOf で読む）と、無いページは nil
func (h *Hub) AIPageOf(want string) (stageEntry, json.RawMessage) {
	h.mu.Lock()
	background := h.isBinderBackground(want)
	h.mu.Unlock()
	if background {
		return stageEntry{}, nil
	}
	entry, page := h.PageNotInBook(want)
	if b := h.Book(h.BookShowingPage(want)); b != nil {
		entry = stageEntry{Kind: "book", ID: b.ID}
		for _, p := range pagesOfBook(b.Body) {
			var head struct {
				ID string `json:"id"`
			}
			if json.Unmarshal(p, &head) == nil && head.ID == want {
				page = p
			}
		}
	}
	return entry, page
}

// AIBinderBackgroundOf は、AI に見せるバインダ binder のバインダ背景のページの、それを開くステージエントリ（ブックの中ならブック、外ならそのバインダ）と id と本文。
// バインダでない・バインダ背景を持たないバインダと、AI に見せない所（AIPageOf と同じ決まり）のバインダは、本文が nil
func (h *Hub) AIBinderBackgroundOf(binder string) (stageEntry, string, json.RawMessage) {
	h.mu.Lock()
	defer h.mu.Unlock()
	f, ok := h.folders[binder]
	if !ok || f.role != storage.RoleBinder || f.background == "" || !h.aiSeesPage(f.background) {
		return stageEntry{}, "", nil
	}
	p, ok := h.pages[f.background]
	if !ok {
		return stageEntry{}, "", nil
	}
	if book := h.bookShowingPage(f.background); book != "" {
		return stageEntry{Kind: "book", ID: book}, f.background, p.body
	}
	return stageEntry{Kind: storage.KindBinder, ID: binder}, f.background, p.body
}

// PageNotInBook は、ブックの外のページ id（pagesNotInBooks と同じ決まり）のステージエントリ（そのページか、それを持つバインダ）と本文（ブックの外のページでなければ本文は nil）
func (h *Hub) PageNotInBook(id string) (stageEntry, json.RawMessage) {
	h.mu.Lock()
	defer h.mu.Unlock()
	switch e := h.entryNotInBook(id); e {
	case "":
		return stageEntry{}, nil
	case id:
		return stageEntry{Kind: storage.KindPage, ID: id}, h.pages[id].body
	default:
		return stageEntry{Kind: storage.KindBinder, ID: e}, h.pages[id].body
	}
}
