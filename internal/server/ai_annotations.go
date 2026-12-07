package server

import (
	"encoding/json"
	"net/http"
	"slices"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// aiAnnotation は AI に見せるアノテーションのうち、常駐が読み分けに使うフィールド（ほかは engine が返したまま渡す）
type aiAnnotation struct {
	Page     *string           `json:"page"`
	Awaits   bool              `json:"awaits"`
	Anchors  []json.RawMessage `json:"anchors"`  // 結び付く物（物の id の文字列か、スパンのオブジェクト）
	Workroom string            `json:"workroom"` // 送り先のワークルームの id（どの AI にもなら空）
}

// annotated は、ステージエントリ（ids。ブックか、ブックの外のページ・バインダの id。ページとフォルダの id は世界の中で重ならないので、1 つの並びで受ける。nil なら全部: ブックの並び、続けてブックの外のステージエントリ）のうち、
// アノテーションの有る物（ゴミ箱の中・読めない物は入れない）の、エンジンに渡す組と、その id
func (h *Hub) annotated(ids []string) ([]engine.Annotated, []string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.annotatedIn(ids)
}

// annotatedIn は annotated の中身（h.mu を持って呼ぶ）
func (h *Hub) annotatedIn(ids []string) ([]engine.Annotated, []string) {
	var pairs []engine.Annotated
	var kept []string
	if ids == nil {
		ids = slices.Clone(h.order)
		for _, e := range h.stageEntriesNotInBooks() {
			ids = append(ids, e.ID)
		}
	}
	for _, id := range ids {
		if e, ok := h.books[id]; ok {
			if lists := h.annotationsIn(id); !h.outOfSight(id) && len(lists) > 0 {
				pairs = append(pairs, engine.AnnotatedBook(e.body, lists))
				kept = append(kept, id)
			}
			continue
		}
		if list, ok := h.annotations[id]; ok && h.entryNotInBook(id) == id {
			pairs = append(pairs, engine.AnnotatedPage(h.pages[id].body, map[string]json.RawMessage{id: list}))
			kept = append(kept, id)
			continue
		}
		if !h.binderNotInBook(id) {
			continue
		}
		bodies, lists := []json.RawMessage{}, map[string]json.RawMessage{}
		for _, page := range h.folders[id].entries {
			bodies = append(bodies, h.pages[page].body)
			if list, ok := h.annotations[page]; ok {
				lists[page] = list
			}
		}
		if len(lists) > 0 {
			pairs = append(pairs, engine.AnnotatedBinder(bodies, lists))
			kept = append(kept, id)
		}
	}
	return pairs, kept
}

// AIAnnotations は、ステージエントリ（ids。nil なら全部）ごとに、AI に見せるアノテーションの並び（engine.AIAnnotations）を返す。
// ゴミ箱の中の物と、アノテーションの無い物は入れない
func (h *Hub) AIAnnotations(ids []string) (map[string][]json.RawMessage, error) {
	pairs, kept := h.annotated(ids)
	out := map[string][]json.RawMessage{}
	if len(pairs) == 0 {
		return out, nil
	}
	lists, err := h.engine.AIAnnotations(pairs)
	if err != nil {
		return nil, err
	}
	for i, raw := range lists {
		var list []json.RawMessage
		if err := json.Unmarshal(raw, &list); err != nil {
			return nil, err
		}
		out[kept[i]] = list
	}
	return out, nil
}

// AIBriefs は、ステージエントリごとに、待っている物を AI に知らせる 1 行（ページの id → アノテーションの id → 1 行。engine.AIBriefs）を返す。AIAnnotations と同じ物だけ
func (h *Hub) AIBriefs() (map[string]map[string]map[string]string, error) {
	pairs, kept := h.annotated(nil)
	out := map[string]map[string]map[string]string{}
	if len(pairs) == 0 {
		return out, nil
	}
	lists, err := h.engine.AIBriefs(pairs)
	if err != nil {
		return nil, err
	}
	for i, briefs := range lists {
		out[kept[i]] = briefs
	}
	return out, nil
}

// pageWhereHeld は、ブック book（ブックの外のページなら空）のページの在る所（engine.PageWhere。ビューが描く物を引くのに、
// book がバックヤードに直に在ればそのバックヤードの行と、レコードの読み口を添える。h.mu を持って呼び、engine を呼ぶ間も持つ）
func (h *Hub) pageWhereHeld(book string) engine.PageWhere {
	rows := []json.RawMessage{}
	if f, ok := h.folders[h.places[book]]; book != "" && ok && f.role == storage.RoleBackyard {
		rows = append(rows, f.body)
	}
	return engine.PageWhere{Book: book, Backyards: rows, Src: recordSource{h}}
}

// AIPage は、ブック book（ブックの外のページなら空）の、AI に見せるページ（engine.AIPage。背景の図形の情報は見せず、ビューが描く物を drawn に置く）
func (h *Hub) AIPage(page json.RawMessage, book string) (json.RawMessage, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.engine.AIPage(page, h.pageWhereHeld(book))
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
		shown, err := h.AIPage(page, book)
		if err != nil {
			return plain(page)
		}
		return plain(shown)
	}
}

// AIBook は、AI に見せるブック id（本文 book）: 並びの全部のページ（バインダの中も）を AIPage に通す（読めない形のブックは、渡したまま返す）
func (h *Hub) AIBook(id string, book json.RawMessage) (json.RawMessage, error) {
	lineup := lineupOf(book)
	if lineup == nil {
		return book, nil
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	at := h.pageWhereHeld(id)
	shown, err := mapLineup(lineup, func(page json.RawMessage) (json.RawMessage, error) { return h.engine.AIPage(page, at) }, nil)
	if err != nil {
		return nil, err
	}
	return withLineup(book, shown)
}

// AIPlaced は、ブック（本文）のページの id ごとの、形の描いた位置と大きさ（engine.AIPlaced。プレゼンテーションが答えなければ null）
func (h *Hub) AIPlaced(book json.RawMessage) (json.RawMessage, error) {
	return h.engine.AIPlaced(book)
}

// pageLook は、ページ 1 枚の AI に見せる描いた結果（engine.AIPageLook。プレゼンテーションが答えない物は nil）
type pageLook struct {
	Placed    []placedShape   `json:"placed"`
	Truncated []truncatedText `json:"truncated"`
	Colors    *pageColors     `json:"colors"`
}

// placedShape は、形の描いた位置と大きさ（紙の上の左上から）
type placedShape struct {
	ID string  `json:"id"`
	X  float64 `json:"x"`
	Y  float64 `json:"y"`
	W  float64 `json:"w"`
	H  float64 `json:"h"`
}

// truncatedText は、文字が全部は出ない物と、その中の切れた所（検索単位の名前）と、全部を出すのに要る大きさ
// （外の幅 w・高さ h と、リストの行の本文の検索単位の名前ごとの行数 lines。大きさを変えて出せて、今より大きい物だけ）
type truncatedText struct {
	ID    string         `json:"id"`
	Parts []string       `json:"parts"`
	W     *float64       `json:"w,omitempty"`
	H     *float64       `json:"h,omitempty"`
	Lines map[string]int `json:"lines,omitempty"`
}

func (p placedShape) id() string   { return p.ID }
func (t truncatedText) id() string { return t.ID }

// keepIDs は、並び list のうち、id が keep の物だけ（nil は nil のまま）
func keepIDs[T interface{ id() string }](list []T, keep func(string) bool) []T {
	if list == nil {
		return nil
	}
	out := []T{}
	for _, one := range list {
		if keep(one.id()) {
			out = append(out, one)
		}
	}
	return out
}

// pageColors は、ページの描いた色（engine.AIPageLook の colors）
type pageColors struct {
	Defaults   map[string]any `json:"defaults"`
	Shapes     map[string]any `json:"shapes"`
	Paper      any            `json:"paper"`
	TextColors map[string]any `json:"textColors"`
}

// AIPageLook は、ページ 1 枚の、形の描いた位置と大きさ・文字が全部は出ない物・描いた色（engine.AIPageLook。利用者の設定で文字の色の上書きを読む）
func (h *Hub) AIPageLook(page json.RawMessage) (pageLook, error) {
	settings, _ := h.Data()
	raw, err := h.engine.AIPageLook(page, settings)
	if err != nil {
		return pageLook{}, err
	}
	var look pageLook
	err = json.Unmarshal(raw, &look)
	return look, err
}

// added は、read_page の答え answer に描いた結果を足した物: placed はいつも（答えなければ null）、truncated と colors はプレゼンテーションが答えるときだけ
func (l pageLook) added(answer map[string]any) map[string]any {
	answer["placed"] = l.Placed
	if l.Truncated != nil {
		answer["truncated"] = l.Truncated
	}
	if l.Colors != nil {
		answer["colors"] = l.Colors
	}
	return answer
}

// within は、描いた結果のうち、id が keep の物だけ（答えない物は nil のまま）
func (l pageLook) within(keep func(string) bool) pageLook {
	out := pageLook{Placed: keepIDs(l.Placed, keep), Truncated: keepIDs(l.Truncated, keep)}
	if l.Colors != nil {
		shapes := map[string]any{}
		for id, paint := range l.Colors.Shapes {
			if keep(id) {
				shapes[id] = paint
			}
		}
		out.Colors = &pageColors{Defaults: l.Colors.Defaults, Shapes: shapes, Paper: l.Colors.Paper, TextColors: l.Colors.TextColors}
	}
	return out
}

// pick は、並びのうち keep が真の物（読めない物は除く）
func pick(list []json.RawMessage, keep func(aiAnnotation) bool) []json.RawMessage {
	out := []json.RawMessage{}
	for _, raw := range list {
		var a aiAnnotation
		if json.Unmarshal(raw, &a) == nil && keep(a) {
			out = append(out, raw)
		}
	}
	return out
}

// anchorIDs は、アノテーション a の結び付く物のうち、物の id（スパンは除く）
func anchorIDs(a aiAnnotation) []string {
	ids := []string{}
	for _, raw := range a.Anchors {
		var id string
		if json.Unmarshal(raw, &id) == nil {
			ids = append(ids, id)
		}
	}
	return ids
}

// awaitingFor は、ワークルーム room（入っていなければ noWorkroom）の AI の応えを待っているか: 待っていて、送り先が room かどの AI にも
func awaitingFor(room string) func(aiAnnotation) bool {
	return func(a aiAnnotation) bool { return a.Awaits && (a.Workroom == "" || a.Workroom == room) }
}

// workroomOfParticipant は、参加者 participant の入っているワークルームの id（入っていなければ noWorkroom）
func (h *Hub) workroomOfParticipant(participant string) string {
	h.mu.Lock()
	defer h.mu.Unlock()
	if room := h.actorOfParticipantHeld(participant).Workroom; room != "" {
		return room
	}
	return noWorkroom
}

// annotationsOf は、ステージエントリ 1 つ（ブックか、ブックの外のページ・バインダ）の AI に見せるアノテーション（無ければ空の並び）
func (o Options) annotationsOf(entry string) ([]json.RawMessage, error) {
	all, err := o.Hub.AIAnnotations([]string{entry})
	if err != nil {
		return nil, err
	}
	if list := all[entry]; list != nil {
		return list, nil
	}
	return []json.RawMessage{}, nil
}

// bookIDOf は、ステージエントリ entry がブックならその id（ブックの外のページ・バインダなら空）
func bookIDOf(entry stageEntry) string {
	if entry.Kind == storage.KindBook {
		return entry.ID
	}
	return ""
}

// aiPage は、1 ページ（{"entry", "folder", "page", "version", "annotations", "placed"}。entry はそのページのステージエントリ（そのページを持っているブックか、ブックの外のページならそのページ、ブックの外のバインダの中ならそのバインダ）、
// folder はそのページが入っているフォルダ（ブックの直下ならブック、バインダの中ならバインダ、ブックの外のページなら書庫のフォルダ）の id、version はそのページの版、annotations はそのページの物に立つもの、
// placed はそのページの形の描いた位置と大きさ、truncated は文字が全部は出ない物、colors は描いた色。placed はプレゼンテーションが答えなければ null、truncated と colors は答えなければ無い。目次（outline）では placed も null）
func (o Options) aiPage(w http.ResponseWriter, r *http.Request) {
	want := r.PathValue("page")
	entry, page := o.Hub.AIPageOf(want)
	if page == nil {
		http.Error(w, "no such page", http.StatusNotFound)
		return
	}
	folder := o.Hub.FolderOfPage(want)
	list, err := o.annotationsOf(entry.ID)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	onPage := pick(list, func(a aiAnnotation) bool { return a.Page != nil && *a.Page == want })
	if r.URL.Query().Get("outline") != "" {
		outlined, err := o.Hub.AIPageOutline(page, bookIDOf(entry))
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]any{"entry": entry, "folder": folder, "page": outlined, "version": o.Hub.PageVersion(want), "annotations": onPage, "placed": nil})
		return
	}
	look, err := o.Hub.AIPageLook(page)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if item := r.URL.Query().Get("item"); item != "" {
		found, ids, ok, err := o.Hub.AIItem(page, item, bookIDOf(entry))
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
		inside := look.within(within)
		writeJSON(w, inside.added(map[string]any{"entry": entry, "folder": folder, "page": want, "item": found, "version": o.Hub.PageVersion(want), "annotations": onItem}))
		return
	}
	shown, err := o.Hub.AIPage(page, bookIDOf(entry))
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, look.added(map[string]any{"entry": entry, "folder": folder, "page": shown, "version": o.Hub.PageVersion(want), "annotations": onPage}))
}

// aiAwaiting は、AI の応えを待っているアノテーションの全部（{"awaiting": [{"entry", "title", "annotation", "brief"}]}。entry はステージエントリ（ブックか、ブックの外のページ・バインダ）、レコードに付いた物は entry の代わりに record（{"kind": レコードの種類, "id"}）、title はその名前（レコードなら一覧の題）。ブックを置いた順、続けてブックの外のステージエントリ、続けてレコード、
// 続けて、?session= の会話のセッションに結んだ参加者のワーカーブック（フックが聞く。参加者が呼んだことにはしない）。待っている物は、その参加者のワークルームを送り先に持つ物と、どの AI にもの物だけ。
// brief は種類の aiBrief が答える、見分けに要る 1 行で、種類が答えなければ無い。ターンの始まりの AI のフックはこれを短い行にして貼る）と、
// 見られる前に利用者が戻した AI の変更の全部（"undone"。ai_edit_tickets.go の TellUndone）と、失敗にした AI 編集チケットの全部（"failed"。TellFailed）と、
// 郵便が消えたと記した AI 編集チケットの全部（"removed"。TellRemoved）
func (o Options) aiAwaiting(w http.ResponseWriter, r *http.Request) {
	workroom := o.Hub.workroomOfSession(r.URL.Query().Get("session"))
	awaitAs := awaitingFor(workroom)
	all, err := o.Hub.AIAnnotations(nil)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	briefs, err := o.Hub.AIBriefs()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	// 待つ物の付いた所: ステージエントリ（entry）か、レコード（record。view の records と同じく、kind はレコードの種類）のどちらか
	type record struct {
		Kind string `json:"kind"`
		ID   string `json:"id"`
	}
	type item struct {
		Entry      *stageEntry     `json:"entry,omitempty"`
		Record     *record         `json:"record,omitempty"`
		Title      string          `json:"title"`
		Annotation json.RawMessage `json:"annotation"`
		Brief      string          `json:"brief,omitempty"`
	}
	out := []item{}
	add := func(entry stageEntry, title string) {
		for _, a := range pick(all[entry.ID], awaitAs) {
			var id struct {
				ID   string `json:"id"`
				Page string `json:"page"`
			}
			_ = json.Unmarshal(a, &id)
			out = append(out, item{Entry: &entry, Title: title, Annotation: a, Brief: briefs[entry.ID][id.Page][id.ID]})
		}
	}
	for _, b := range o.Hub.AIBooks() {
		title, _, _ := rowHead(b.Body)
		add(stageEntry{Kind: storage.KindBook, ID: b.ID}, title)
	}
	// 聞いた会話のセッション（session。フックが渡す）の AI の作業机のブック（今の作業のブックと、作業中ならワークルーム自身のブックと、管理者なら管理者のブック。
	// バックヤードの中なので AIBooks に無い）も
	for _, b := range o.Hub.MyWorkdeskBooks(o.Hub.joinedOfSession(r.URL.Query().Get("session"))) {
		add(stageEntry{Kind: storage.KindBook, ID: b.ID}, b.Title)
	}
	// システムフォルダの下に映すバックヤードのブック（read_folder が見せ、待つ数を添える物。バックヤードの中なので AIBooks に無い）も
	for _, b := range o.Hub.ShownBackyardBooks() {
		add(stageEntry{Kind: storage.KindBook, ID: b.ID}, b.Title)
	}
	entries, titles := o.Hub.StageEntriesNotInBooks()
	for i, e := range entries {
		add(e, titles[i])
	}
	// アノテーションの付いたレコード（AI に見せる種類の物。題は一覧の題）
	notes, err := o.Hub.recordNotesForAI(o.Hub.annotatedRecords())
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	for _, k := range o.Hub.annotatedRecords() {
		n, ok := notes[k]
		if !ok {
			continue
		}
		waiting := pick(n.Annotations, awaitAs)
		if len(waiting) == 0 {
			continue
		}
		on, title := &record{Kind: k.Subject, ID: k.Record}, o.Hub.recordTitle(k)
		for _, a := range waiting {
			var id struct {
				ID string `json:"id"`
			}
			_ = json.Unmarshal(a, &id)
			out = append(out, item{Record: on, Title: title, Annotation: a, Brief: n.Briefs[id.ID]})
		}
	}
	undone, err := o.Hub.TellUndone(workroom)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	failed, err := o.Hub.TellFailed(workroom)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	removed, err := o.Hub.TellRemoved(workroom)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{"awaiting": out, "undone": undone, "failed": failed, "removed": removed})
}

// workroomOfSession は、会話のセッション session に結んだ、参加が確定した参加者の入っているワークルームの id（無ければ noWorkroom）
func (h *Hub) workroomOfSession(session string) string {
	id := h.joinedOfSession(session)
	if id == "" {
		return noWorkroom
	}
	records, err := h.records()
	if err != nil {
		return noWorkroom
	}
	for _, r := range records {
		if r.ID == id && r.Workroom != "" {
			return r.Workroom
		}
	}
	return noWorkroom
}

// joinedOfSession は、会話のセッション session に結んだ、参加が確定した参加者の id（無いか、2 人以上なら空）。呼んだことにはしない（SessionParticipant と違い、送り先エッジも残さない）
func (h *Hub) joinedOfSession(session string) string {
	if session == "" {
		return ""
	}
	records, err := h.records()
	if err != nil {
		return ""
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.sessionParticipantHeld(records, session)
}
