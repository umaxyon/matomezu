package server

// AI の read_page: 1 ページを、目次・物 1 つ・全部のどれかで、描いた結果とアノテーションを添えて答える（目次とブックの外の参照の形は ai_outline.go）

import (
	"encoding/json"
	"net/http"
	"slices"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// pageWhereHeld は、ブック book（ブックの外のページなら空）のページの在る所（engine.PageWhere。ビューが描く物を引くのに、
// book がバックヤードに直に在ればそのバックヤードの行と、レコードの読み口を添える。h.mu を持って呼び、engine を呼ぶ間も持つ）
func (h *Hub) pageWhereHeld(book string) engine.PageWhere {
	rows := []json.RawMessage{}
	if f, ok := h.folders[h.places[book]]; book != "" && ok && f.role == storage.RoleBackyard {
		rows = append(rows, f.body)
	}
	return engine.PageWhere{Book: book, Backyards: rows, Src: hubSource{h}}
}

// AIPage は、ブック book（ブックの外のページなら空）の、AI に見せるページの部分 part（engine.AIPage。ページそのものなら、背景の図形の情報は見せず、ビューが描く物を drawn に置く）
func (h *Hub) AIPage(page json.RawMessage, book string, part engine.PagePart) (json.RawMessage, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.engine.AIPage(page, h.pageWhereHeld(book), part)
}

// AIPageSizes は、ブック book のページの、AI の read_page が返す形の文字数を数える関数（read_book の目次の size。
// バックヤードに直に在るブックだけ、ビューが描く物を足した形で数える。ほかは渡したページの文字数）
func (h *Hub) AIPageSizes(book string) func(page json.RawMessage) int {
	plain := func(page json.RawMessage) int { return len([]rune(string(page))) }
	h.mu.Lock()
	f, ok := h.folders[h.places[book]]
	h.mu.Unlock()
	if !ok || f.role != storage.RoleBackyard {
		return plain
	}
	return func(page json.RawMessage) int {
		shown, err := h.AIPage(page, book, engine.PartPage)
		if err != nil {
			return plain(page)
		}
		return plain(shown)
	}
}

// AIBinderBackground は、AI に見せるバインダ背景のページ page（engine.AIBinderBackground。id と形の数と形が持つ名前だけ）
func (h *Hub) AIBinderBackground(page json.RawMessage) (json.RawMessage, error) {
	return h.engine.AIBinderBackground(page)
}

// AIPageLook は、ページ 1 枚の部分 part の AI に見せる描いた結果（engine.AIPageLook。利用者の設定で文字の色の上書きを読む。ids が nil でなければその id の物だけ）を、read_page の答え answer に足した物
func (h *Hub) AIPageLook(page json.RawMessage, ids []string, answer map[string]any, part engine.PagePart) (map[string]any, error) {
	settings, _ := h.Data()
	h.mu.Lock()
	raw, err := h.engine.AIPageLook(page, settings, ids, engine.PageWhere{Src: hubSource{h}}, part)
	h.mu.Unlock()
	if err != nil {
		return nil, err
	}
	var look map[string]json.RawMessage
	if err := json.Unmarshal(raw, &look); err != nil {
		return nil, err
	}
	for key, value := range look {
		answer[key] = value
	}
	return answer, nil
}

// bookIDOf は、ステージエントリ entry がブックならその id（ブックの外のページ・バインダなら空）
func bookIDOf(entry stageEntry) string {
	if entry.Kind == storage.KindBook {
		return entry.ID
	}
	return ""
}

// aiPage は、1 ページ（{"entry", "folder", "page", "version", "annotations"} と、答えるなら placed・truncated・overlaps・colors。entry はそのページのステージエントリ（そのページを持っているブックか、ブックの外のページならそのページ、ブックの外のバインダの中ならそのバインダ）、
// folder はそのページが入っているフォルダ（ブックの直下ならブック、バインダの中ならバインダ、ブックの外のページなら書庫のフォルダ）の id、version はそのページの版、annotations はそのページの物に立つもの、
// placed はそのページの形の描いた位置と大きさ、truncated は文字が全部は出ない物、overlaps は重なった物、colors は描いた色。どれもプレゼンテーションが答えなければ無い。目次（outline）では 4 つとも無い）
func (o Options) aiPage(w http.ResponseWriter, r *http.Request) {
	want := r.PathValue("page")
	entry, page, list, ok := o.aiPageOf(w, want)
	if !ok {
		return
	}
	o.answerAIPage(w, r, aiPageRead{want: want, entry: entry, page: page, folder: o.Hub.FolderOfPage(want), annotations: list, part: engine.PartPage})
}

// aiPageOf は、AI が読むページ want と、それを開くステージエントリと、そのステージエントリのアノテーション。
// 無い・見せないページ（バインダ背景のページは read_background を教える）なら、断りを書いて ok が偽
func (o Options) aiPageOf(w http.ResponseWriter, want string) (entry stageEntry, page json.RawMessage, list []json.RawMessage, ok bool) {
	entry, page = o.Hub.AIPageOf(want)
	if page == nil && o.Hub.AISeesBinderBackground(want) {
		http.Error(w, "this page is a binder background: read it with read_background with the id of its binder", http.StatusNotFound)
		return entry, nil, nil, false
	}
	if page == nil {
		http.Error(w, "no such page", http.StatusNotFound)
		return entry, nil, nil, false
	}
	list, err := o.annotationsOf(entry.ID)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return entry, nil, nil, false
	}
	return entry, page, list, true
}

// aiPageBackground は、ページ {page} の背景（背景を持つタイプのページの、背景の形だけ）を、aiPage と同じ形で（MCP 公開ツール read_background で page を渡したとき）。
// annotations は背景の形に付いた物だけ。背景を持たないタイプのページは断り、read_page を教える
func (o Options) aiPageBackground(w http.ResponseWriter, r *http.Request) {
	want := r.PathValue("page")
	entry, page, list, ok := o.aiPageOf(w, want)
	if !ok {
		return
	}
	shown, err := o.Hub.AIPage(page, bookIDOf(entry), engine.PartBackground)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	var background *struct {
		Slide []struct {
			ID string `json:"id"`
		} `json:"slide"`
	}
	if err := json.Unmarshal(shown, &background); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if background == nil {
		http.Error(w, "this page has no background (its page type has none): read it with read_page", http.StatusNotFound)
		return
	}
	shapes := make([]string, 0, len(background.Slide))
	for _, s := range background.Slide {
		shapes = append(shapes, s.ID)
	}
	onShapes := pick(list, func(a aiAnnotation) bool {
		return slices.ContainsFunc(anchorIDs(a), func(id string) bool { return slices.Contains(shapes, id) })
	})
	o.answerAIPage(w, r, aiPageRead{want: want, entry: entry, page: page, shown: shown, folder: o.Hub.FolderOfPage(want), annotations: onShapes, part: engine.PartBackground})
}

// aiBinderBackground は、バインダ {binder} のバインダ背景のページを、aiPage と同じ形で（MCP 公開ツール read_background で binder を渡したとき）。
// アノテーションは付かないので annotations は空、folder はそのバインダ。truncated の fixes は答えない（ページが対象のアクションは、AI がバインダ背景に向けると断られる）
func (o Options) aiBinderBackground(w http.ResponseWriter, r *http.Request) {
	binder := r.PathValue("binder")
	entry, id, page := o.Hub.AIBinderBackgroundOf(binder)
	if page == nil {
		http.Error(w, "no such binder background", http.StatusNotFound)
		return
	}
	o.answerAIPage(w, r, aiPageRead{want: id, entry: entry, page: page, folder: binder, annotations: nil, noFixes: true, part: engine.PartPage})
}

// aiPageRead は、AI に 1 ページを答えるための物: ページの id（want）・本文・それを開くステージエントリ・入っているフォルダ・そのステージエントリのアノテーション。
// noFixes なら、truncated の fixes を答えない。part は答えるページの部分（ページそのものか、背景の形だけか）。
// shown は、もう引いた AI に見せるページの部分（nil なら answerAIPage が引く）
type aiPageRead struct {
	want        string
	entry       stageEntry
	page        json.RawMessage
	shown       json.RawMessage
	folder      string
	annotations []json.RawMessage
	noFixes     bool
	part        engine.PagePart
}

// answerAIPage は、1 ページを AI に答える（aiPage の形。?outline=1 で目次、?item=id でその物だけ）
func (o Options) answerAIPage(w http.ResponseWriter, r *http.Request, p aiPageRead) {
	want, entry, page, folder, list := p.want, p.entry, p.page, p.folder, p.annotations
	onPage := pick(list, func(a aiAnnotation) bool { return a.Page != nil && *a.Page == want })
	if r.URL.Query().Get("outline") != "" {
		outlined, err := o.Hub.AIPageOutline(page, bookIDOf(entry), p.part)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]any{"entry": entry, "folder": folder, "page": outlined, "version": o.Hub.PageVersion(want), "annotations": onPage})
		return
	}
	look := func(ids []string, answer map[string]any) {
		out, err := o.Hub.AIPageLook(page, ids, answer, p.part)
		if err == nil && p.noFixes {
			err = withoutFixes(out)
		}
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		writeJSON(w, out)
	}
	if item := r.URL.Query().Get("item"); item != "" {
		found, ids, ok, err := o.Hub.AIItem(page, item, bookIDOf(entry), p.part)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		if !ok {
			http.Error(w, "no such item", http.StatusNotFound)
			return
		}
		within := func(id string) bool { return slices.Contains(ids, id) }
		onItem := pick(list, func(a aiAnnotation) bool {
			return a.Page != nil && *a.Page == want && slices.ContainsFunc(anchorIDs(a), within)
		})
		look(ids, map[string]any{"entry": entry, "folder": folder, "page": want, "item": found, "version": o.Hub.PageVersion(want), "annotations": onItem})
		return
	}
	shown := p.shown
	if shown == nil {
		var err error
		if shown, err = o.Hub.AIPage(page, bookIDOf(entry), p.part); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
	}
	look(nil, map[string]any{"entry": entry, "folder": folder, "page": shown, "version": o.Hub.PageVersion(want), "annotations": onPage})
}

// withoutFixes は、答え answer の truncated から、どの物の fixes も除く（truncated が無ければ何もしない）
func withoutFixes(answer map[string]any) error {
	raw, ok := answer["truncated"].(json.RawMessage)
	if !ok {
		return nil
	}
	var list []map[string]json.RawMessage
	if err := json.Unmarshal(raw, &list); err != nil {
		return err
	}
	for _, t := range list {
		delete(t, "fixes")
	}
	answer["truncated"] = list
	return nil
}

// AIPageOutline は、ブック book（ブックの外のページなら空）のページの部分 part の、AI の read_page・read_background の目次: ページの items と slide を、物ごとの id・item・size にした物（engine.AIPageOutline）
func (h *Hub) AIPageOutline(page json.RawMessage, book string, part engine.PagePart) (json.RawMessage, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.engine.AIPageOutline(page, h.pageWhereHeld(book), part)
}

// AIItem は、ブック book（ブックの外のページなら空）のページの部分 part の中の、id の物とその物と子の形の id の全部（engine.AIItem。ビューが描く物の 1 つも）
func (h *Hub) AIItem(page json.RawMessage, id, book string, part engine.PagePart) (json.RawMessage, []string, bool, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.engine.AIItem(page, id, h.pageWhereHeld(book), part)
}
