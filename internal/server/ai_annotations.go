package server

import (
	"encoding/json"
	"maps"
	"net/http"
	"slices"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// aiAnnotation は AI に見せるアノテーションのうち、常駐が読み分けに使うフィールド（ほかは engine が返したまま渡す）
type aiAnnotation struct {
	Page     *string           `json:"page"`
	Awaits   bool              `json:"awaits"`
	Anchors  []json.RawMessage `json:"anchors"`  // 結び付く物（物の id の文字列か、スパンか鳥レンジのオブジェクト）
	Workroom string            `json:"workroom"` // 送り先のワークルームの id（どの AI にもなら空）
}

// annotated は、ステージエントリ（ids。ブックか、ブックの外のページ・バインダの id。ページとフォルダの id は状態の中で重ならないので、1 つの並びで受ける。nil なら全部: ブックの並び、続けてブックの外のステージエントリ）のうち、
// アノテーションの有る物（ゴミ箱の中・読めない物は入れない。隠しページのアノテーションは残っていても入れない）の、エンジンに渡す組と、その id
func (h *Hub) annotated(ids []string) ([]engine.Annotated, []string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.annotatedIn(ids)
}

// stageEntryIDs は、ステージエントリの id の全部（ブックを並びの順に、続けてブックの外のページ・バインダ。h.mu を持って呼ぶ）
func (h *Hub) stageEntryIDs() []string {
	ids := slices.Clone(h.order)
	for _, e := range h.stageEntriesNotInBooks() {
		ids = append(ids, e.ID)
	}
	return ids
}

// annotatedIn は annotated の中身（h.mu を持って呼ぶ）
func (h *Hub) annotatedIn(ids []string) ([]engine.Annotated, []string) {
	var pairs []engine.Annotated
	var kept []string
	if ids == nil {
		ids = h.stageEntryIDs()
	}
	for _, id := range ids {
		if h.hasBook(id) {
			lists := h.annotationsIn(id)
			maps.DeleteFunc(lists, func(page string, _ json.RawMessage) bool { return h.outOfSight(page) })
			if !h.outOfSight(id) && len(lists) > 0 {
				pairs = append(pairs, engine.AnnotatedBook(h.assemble(id, false), lists))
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
			if list, ok := h.annotations[page]; ok && !h.outOfSight(page) {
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

// AIBook は、AI に見せるブック id（本文 book）: 並びの全部のページ（バインダの中も）を AIPage に通す（読めない形のブックは、渡したまま返す）
func (h *Hub) AIBook(id string, book json.RawMessage) (json.RawMessage, error) {
	lineup := lineupOf(book)
	if lineup == nil {
		return book, nil
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	at := h.pageWhereHeld(id)
	shown, err := mapLineup(lineup, func(page json.RawMessage) (json.RawMessage, error) { return h.engine.AIPage(page, at, engine.PartPage) }, h.engine.AIBinderBackground, nil)
	if err != nil {
		return nil, err
	}
	return withLineup(book, shown)
}

// AIPlaced は、ブック（本文）のページの id ごとの、形の描いた位置と大きさ（engine.AIPlaced。プレゼンテーションが答えなければ null）
func (h *Hub) AIPlaced(book json.RawMessage) (json.RawMessage, error) {
	return h.engine.AIPlaced(book)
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

// bookAnnotationsOf は、ブックかブックの外のバインダ 1 つのそのもののアノテーションの、AI に見せる並び（無ければ空の並び）
func (o Options) bookAnnotationsOf(id string) ([]json.RawMessage, error) {
	all, err := o.Hub.AIBookAnnotations([]string{id})
	if err != nil {
		return nil, err
	}
	if l := all[id].Annotations; l != nil {
		return l, nil
	}
	return []json.RawMessage{}, nil
}

// entryAnnotationsOf は、ステージエントリ 1 つの AI に見せるアノテーションの全部: 中のページの物（annotationsOf）に、ブックかブックの外のバインダそのものの物（bookAnnotationsOf）を続けた並び
func (o Options) entryAnnotationsOf(entry string) ([]json.RawMessage, error) {
	list, err := o.annotationsOf(entry)
	if err != nil {
		return nil, err
	}
	notes, err := o.bookAnnotationsOf(entry)
	if err != nil {
		return nil, err
	}
	return append(list, notes...), nil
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
	bookAnnotations, err := o.Hub.AIBookAnnotations(nil)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	// 待つ物の付いた所: ステージエントリ（entry）か、レコード（record。view の records と同じく、kind はレコードの種類）のどちらか
	out := []aiwire.AwaitingItem{}
	add := func(e stageEntry, title string) {
		entry := aiwire.Entry{Kind: e.Kind, ID: e.ID}
		for _, a := range pick(all[entry.ID], awaitAs) {
			var id struct {
				ID   string `json:"id"`
				Page string `json:"page"`
			}
			_ = json.Unmarshal(a, &id)
			out = append(out, aiwire.AwaitingItem{Entry: &entry, Title: title, Annotation: a, Brief: briefs[entry.ID][id.Page][id.ID]})
		}
		// ブックかブックの外のバインダそのものの物
		n := bookAnnotations[entry.ID]
		for _, a := range pick(n.Annotations, awaitAs) {
			var id struct {
				ID string `json:"id"`
			}
			_ = json.Unmarshal(a, &id)
			out = append(out, aiwire.AwaitingItem{Entry: &entry, Title: title, Annotation: a, Brief: n.Briefs[id.ID]})
		}
	}
	for _, b := range o.Hub.AIBooks() {
		add(stageEntry{Kind: storage.KindBook, ID: b.ID}, b.Title)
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
	notes, err := o.Hub.recordAnnotationsForAI(o.Hub.annotatedRecords())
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
		on, title := &aiwire.Entry{Kind: k.Subject, ID: k.Record}, o.Hub.recordTitle(k)
		for _, a := range waiting {
			var id struct {
				ID string `json:"id"`
			}
			_ = json.Unmarshal(a, &id)
			out = append(out, aiwire.AwaitingItem{Record: on, Title: title, Annotation: a, Brief: n.Briefs[id.ID]})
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
	writeJSON(w, aiwire.Awaiting{Awaiting: out, Undone: undone, Failed: failed, Removed: removed})
}

// workroomOfSession は、会話のセッション session に結んだ、参加が確定した参加者の入っているワークルームの id（無ければ noWorkroom）
func (h *Hub) workroomOfSession(session string) string {
	id := h.joinedOfSession(session)
	if id == "" {
		return noWorkroom
	}
	return h.workroomOfParticipant(id)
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

// AIBookAnnotations は、ブック・ブックの外のバインダ（ids。nil なら全部）ごとに、そのもののアノテーションの AI に見せる並びと 1 行（engine.AIBookAnnotations）を返す。
// アノテーションの無い物と、ゴミ箱の中・読めない物・隠しページだけのバインダは入れない
func (h *Hub) AIBookAnnotations(ids []string) (map[string]engine.AIHeldAnnotations, error) {
	h.mu.Lock()
	items := []engine.BookAnnotated{}
	if ids == nil {
		ids = slices.Sorted(maps.Keys(h.bookAnnotations))
	}
	for _, id := range ids {
		if body, ok := h.bookAnnotations[id]; ok && !h.outOfSight(id) {
			items = append(items, engine.BookAnnotated{ID: id, Annotations: body})
		}
	}
	h.mu.Unlock()
	out := map[string]engine.AIHeldAnnotations{}
	if len(items) == 0 {
		return out, nil
	}
	lists, err := h.engine.AIBookAnnotations(items)
	if err != nil {
		return nil, err
	}
	for i, l := range lists {
		out[items[i].ID] = l
	}
	return out, nil
}
