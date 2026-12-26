package server

// 1 回の Perform（アクションバルク）が変えた物の書き込み: 組み立て（planWrites。何も変えない）→ 置き場所に 1 つのまとまりで書く（store.Apply）→ メモリと窓に当てる（applyWrites。失敗しない）。
// 書けなければ、置き場所もメモリも窓も何も変わらず、行い直せる。
// Perform は 1 つずつ行う（h.mu）ので、置いてある版と違う書き込みは起きない。版の確かめ（Base）は、置き場所と食い違ったときの守り

import (
	"encoding/json"
	"fmt"
	"maps"
	"os"
	"slices"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// rowPut は、書くページ・フォルダ 1 つ（version は書いた後の版。removed なら消す）
type rowPut struct {
	id      string
	body    json.RawMessage
	version int64
	removed bool
}

// writePlan は、書く物の全部と、当てるときに要る物
type writePlan struct {
	batch   storage.Batch
	pages   []rowPut
	folders []rowPut
	removed []string        // 置いてあって消すブック
	tickets *[]AIEditTicket // 書き換えた AI 編集チケットの並びの全部（変えなければ nil）
	records []recordPut     // 変えたレコードの全部
	quiet   bool            // 窓に知らせず、触れた時刻も残さない（テストの用意で状態を置き直すとき）
	// untouched なら、窓に知らせても、触れた時刻は残さない（常駐が読めない物を移す・戻すとき。利用者がブックに触れたのでない）
	untouched bool
	// progress は、当てている間に、済んだ割合（0〜1）で何度か呼ぶ（要らなければ nil）
	progress func(part float64)
}

// planWrites は out の変えた物を、置き場所に書く形（batch）と、当てる物にする。何も変えない（h.mu を持って呼ぶ）。
// out に同じページ・フォルダ・レコードが 2 つあれば error（版は置いてある版から決めるので、書く前に止める。repeatedChanges）。
// 新しく足すページ・フォルダの id が、状態にもう在れば nil を返す（エンジンが受けたのは要るブックだけなので、ほかのブックと重なっていないかは、ここで確かめる。
// ページもフォルダも id は状態の中で重ならず、エントリはちょうど 1 つのフォルダに入る）。
// workroom は、開く AI 編集チケットに持たせる、アクターのワークルーム（openerWorkroom）
func (h *Hub) planWrites(out engine.Output, by, act, at, workroom string) (*writePlan, error) {
	if err := repeatedChanges(out); err != nil {
		return nil, err
	}
	for _, id := range out.Created {
		_, page := h.pages[id]
		_, folder := h.folders[id]
		if page || folder {
			return nil, nil
		}
	}
	plan := &writePlan{}
	// 前に消した id で作る行は、消したときの版の続きから（置き場所も同じに振る）
	made := []string{}
	for _, c := range out.Pages {
		if _, ok := h.pages[c.ID]; !ok && !c.Removed {
			made = append(made, c.ID)
		}
	}
	for _, c := range out.Folders {
		if _, ok := h.folders[c.ID]; !ok && !c.Removed {
			made = append(made, c.ID)
		}
	}
	reborn := map[string]int64{}
	if len(made) > 0 {
		var err error
		if reborn, err = h.store.GoneVersions(made); err != nil {
			return nil, err
		}
	}
	gone := []string{}
	for _, c := range out.Pages {
		base := h.pages[c.ID].version
		plan.batch.Pages = append(plan.batch.Pages, storage.RowWrite{ID: c.ID, Body: c.Row, Base: base, Removed: c.Removed})
		plan.pages = append(plan.pages, rowPut{c.ID, c.Row, base + reborn[c.ID] + 1, c.Removed})
		if c.Removed {
			gone = append(gone, c.ID)
		}
	}
	changed := map[string]json.RawMessage{} // 変わったフォルダの id → 新しい本文（無くなったなら nil）
	for _, c := range out.Folders {
		base := h.folders[c.ID].version
		plan.batch.Folders = append(plan.batch.Folders, storage.RowWrite{ID: c.ID, Body: c.Row, Base: base, Removed: c.Removed})
		plan.folders = append(plan.folders, rowPut{c.ID, c.Row, base + reborn[c.ID] + 1, c.Removed})
		if c.Removed {
			changed[c.ID] = nil
		} else {
			changed[c.ID] = c.Row
		}
	}
	plan.batch.Entries = h.entryPuts(changed, gone)
	has := map[string]bool{} // 書いたか、置いてあるブック（消したら外す）
	for id := range h.books {
		has[id] = true
	}
	for _, id := range out.Books {
		if body, folder := changed[id]; folder && body == nil {
			if has[id] {
				plan.removed = append(plan.removed, id)
			}
			delete(has, id)
			continue
		}
		has[id] = true
	}
	plan.batch.RemovedBooks = plan.removed
	// AI 編集チケット: 消すブックと、消すブックの外のページ・バインダの分を外し、AI のアクションなら 1 つ開く（変えたページとフォルダ。消す物と、書庫ホーム・ゴミ箱・フォルダは入れない）
	tickets, ticketsChanged := h.aiEditTickets, false
	removedTargets, goneRows := map[string]bool{}, map[string]bool{}
	for _, id := range plan.removed {
		removedTargets[id] = true
		for _, row := range h.rowsUnder(id) {
			goneRows[row] = true
		}
	}
	for _, c := range out.Pages {
		if !c.Removed {
			continue
		}
		removedTargets[c.ID] = true
		if h.bookOfEntry(c.ID) == "" {
			goneRows[c.ID] = true
		}
	}
	for _, c := range out.Folders {
		if c.Removed && h.folders[c.ID].role == storage.RoleBinder && h.bookOfEntry(c.ID) == "" {
			goneRows[c.ID] = true
		}
	}
	if len(removedTargets) > 0 || len(goneRows) > 0 {
		tickets, ticketsChanged = prunedTickets(tickets, removedTargets, goneRows)
	}
	if by == "ai" {
		// フォローステップだけがバックヤードの中で変えた物は、窓が見えたと返さない（まだ見ていない変更に入れない）ので、待たない
		followOnly := map[string]bool{}
		for _, id := range out.FollowOnly {
			followOnly[id] = true
		}
		unseen := []string{}
		for _, c := range out.Pages {
			if !goneRows[c.ID] && !followOnly[c.ID] {
				unseen = append(unseen, c.ID)
			}
		}
		for _, c := range out.Folders {
			if !goneRows[c.ID] && !followOnly[c.ID] && !h.openChange(c) {
				unseen = append(unseen, c.ID)
			}
		}
		if len(unseen) > 0 {
			tickets, ticketsChanged = recordedTickets(tickets, act, at, workroom, unseen), true
		}
	}
	if len(out.Settings) > 0 {
		plan.batch.Settings = &storage.UserBody{User: user, Body: out.Settings}
	}
	h.planRecords(plan, out)
	for page, body := range out.Annotations {
		plan.batch.Annotations = append(plan.batch.Annotations, storage.PageBody{Page: page, Body: body})
	}
	for _, c := range out.RecordAnnotations {
		plan.batch.RecordAnnotations = append(plan.batch.RecordAnnotations, storage.RecordBody{Subject: c.Subject, Record: c.ID, Body: c.Annotations})
	}
	for _, id := range slices.Sorted(maps.Keys(out.BookAnnotations)) {
		plan.batch.BookAnnotations = append(plan.batch.BookAnnotations, storage.PageBody{Page: id, Body: out.BookAnnotations[id]})
	}
	// AI 編集チケットの変え方は順に当てる（同じブックの物は前の結果に重ねる。Key は、変え方を返したアクションの対象の種類の中で見分ける）。消えたブックを指す物は飛ばす
	for _, c := range out.AIEditTickets {
		if !has[c.Book] {
			continue
		}
		if list, changed := changedTickets(tickets, c.Subject, c, at, workroom); changed {
			tickets, ticketsChanged = list, true
		}
	}
	// 消したワークルーム（役 workrooms の種類のレコード）の AI が行った物は、渡す先が無いので消す
	if rooms := h.workroomsGone(out.Records); len(rooms) > 0 {
		if list, changed := ticketsOutside(tickets, rooms); changed {
			tickets, ticketsChanged = list, true
		}
	}
	if ticketsChanged {
		body, err := ticketsBody(tickets)
		if err != nil {
			return nil, err
		}
		plan.tickets, plan.batch.AIEditTickets = &tickets, body
	}
	return plan, nil
}

// openChange は、フォルダの変わり c が、書庫ホーム・ゴミ箱・フォルダの行のものか（消すなら置いてある行の役で、書くなら新しい本文の役で見る。h.mu を持って呼ぶ）
func (h *Hub) openChange(c engine.RowChange) bool {
	if c.Removed {
		return h.folders[c.ID].isOpen()
	}
	return newFolderRow(c.Row, 0).isOpen()
}

// repeatedChanges は、out の pages・folders に同じ id が、records に同じ種類と id が 2 つあれば、それを名指す error を返す
// （エンジンはアクションバルクの全部を重ねた後の物を、同じ物は 1 つで返す決まり）
func repeatedChanges(out engine.Output) error {
	for field, changes := range map[string][]engine.RowChange{"pages": out.Pages, "folders": out.Folders} {
		seen := map[string]bool{}
		for _, c := range changes {
			if seen[c.ID] {
				return fmt.Errorf("engine: the output has %s %s twice; one perform gives one change for each", field, c.ID)
			}
			seen[c.ID] = true
		}
	}
	seen := map[recordKey]bool{}
	for _, c := range out.Records {
		k := recordKey{c.Subject, c.ID}
		if seen[k] {
			return fmt.Errorf("engine: the output has the record %s %s twice; one perform gives one change for each", c.Subject, c.ID)
		}
		seen[k] = true
	}
	return nil
}

// rowNotice は、窓に知らせるページ・フォルダ 1 つ（field は "page" か "folder"）
func rowNotice(field string, put rowPut) map[string]any {
	if put.removed {
		return map[string]any{"id": put.id, "removed": true}
	}
	return map[string]any{"id": put.id, field: put.body, "version": put.version}
}

// applyWrites は、書き終えた物をメモリに当て、窓に changed の知らせ 1 つで知らせる（何も変わらなければ知らせない）。失敗しない（h.mu を持って呼ぶ）
func (h *Hub) applyWrites(plan *writePlan, out engine.Output, p Perform, by, act string) {
	h.dropAwaitingEnded(out.AwaitingEnded) // wakeOnAwaited より先（wake_awaiting.go）
	// 木が変わりうる書き込み（ページかフォルダの行が増えた・消えた、書庫ホーム・ゴミ箱・フォルダの行を書いた）のあとは、木の決まりを確かめ直す
	tree := false
	// ビジターの窓に見せない物を決める行（バックヤード・ゴミ箱・読めない物のフォルダ）を書いたか
	tops := false
	was := h.inSight()
	// 隠しページになったか、隠しページでなくなったページ
	flipped := []string{}
	pages := make([]map[string]any, 0, len(plan.pages))
	for _, put := range plan.pages {
		old, known := h.pages[put.id]
		tree = tree || put.removed || !known
		if put.removed {
			delete(h.pages, put.id)
		} else {
			h.pages[put.id] = newPageRow(put.body, put.version)
			if known && old.hidden != h.pages[put.id].hidden {
				flipped = append(flipped, put.id)
			}
		}
		pages = append(pages, rowNotice("page", put))
	}
	folders := make([]map[string]any, 0, len(plan.folders))
	for _, put := range plan.folders {
		was, known := h.folders[put.id]
		if put.removed {
			delete(h.folders, put.id)
		} else {
			h.folders[put.id] = newFolderRow(put.body, put.version)
		}
		tree = tree || put.removed || !known || was.isOpen() || h.folders[put.id].isOpen()
		tops = tops || hidesFromVisitors(was.role) || hidesFromVisitors(h.folders[put.id].role)
		folders = append(folders, rowNotice("folder", put))
	}
	if tree {
		h.checkLibrary()
	}
	if tops {
		if err := h.loadVisitorShown(); err != nil {
			fmt.Fprintln(os.Stderr, stamp(), "engine: could not decide what visitor windows are shown:", err)
		}
	}
	if len(flipped) > 0 {
		h.visitorAssets = nil // 隠しページになったページだけが指すアセットを、ビジターに返さない（visitor.go）
	}
	for _, e := range plan.batch.Entries {
		if e.Folder == "" {
			delete(h.places, e.ID)
		} else {
			h.places[e.ID] = e.Folder
		}
	}
	for _, id := range out.Books {
		if f, ok := h.folders[id]; ok && f.isBook() && !slices.Contains(h.order, id) {
			h.order = append(h.order, id)
		}
	}
	h.rebuild(out.Books...)
	if len(out.Settings) > 0 {
		h.settings = out.Settings
		h.developerLogOnHeld() // 切ったら、持っていた呼び出しをここで消す
	}
	records := h.applyRecords(plan, out)
	annotations := map[string]json.RawMessage{}
	for page, body := range out.Annotations {
		annotations[page] = h.holdAnnotations(page, body)
	}
	for _, c := range out.RecordAnnotations {
		h.holdRecordAnnotations(storage.RecordKey{Subject: c.Subject, Record: c.ID}, c.Annotations)
	}
	for id, body := range out.BookAnnotations {
		h.holdBookAnnotations(id, body)
	}
	// 知らせに添える読めないブックが、この書き込みを確かめた後の物になるよう、完全に消したブックを忘れ、確かめてから知らせる
	for _, id := range plan.removed {
		h.dropBook(id)
	}
	for i, id := range out.Books {
		if _, ok := h.books[id]; ok {
			h.checkBook(id)
		}
		if plan.progress != nil {
			plan.progress(float64(i+1) / float64(len(out.Books)))
		}
	}
	if !plan.quiet && (len(pages) > 0 || len(folders) > 0 || len(out.Settings) > 0 || len(records) > 0 || len(out.Counters) > 0 || len(annotations) > 0 || len(out.RecordAnnotations) > 0 || len(out.BookAnnotations) > 0) {
		h.broadcastChanged(h.changedEvent(pages, folders, records, annotations, out, p, by, act))
	}
	for _, id := range out.Books {
		if _, ok := h.books[id]; ok && !plan.quiet && !plan.untouched {
			h.touch(id, stamp())
		}
	}
	// ゴミ箱や読めない物のフォルダから出たブックは、触った時刻も知らせ直す（ビジターの窓には、中に在る間は渡していない）
	if tops && !plan.quiet {
		for _, id := range h.order {
			if at, ok := h.touched[id]; ok && !was[id] && !h.outOfSight(id) {
				h.broadcastAllAbout(id, "touched", map[string]any{"book": id, "at": at})
			}
		}
	}
	h.checkWritten(plan, was, flipped)
	if plan.tickets != nil {
		h.aiEditTickets = *plan.tickets
	}
	if len(out.Settings) > 0 {
		h.reusePluginsForSettings(p.Client)
		h.runCatalog(catalogSettings)
		h.kickHostEntrance()
		h.kickRooms() // 参加の有効時間が変わると、生きているかが変わる
	}
	if len(records) > 0 {
		h.kickRooms() // 参加・退室・ワークルームの名前・作業中と空きは、どれもレコードが変わって起きる
	}
	for _, r := range records {
		if s, _ := r["subject"].(string); s != "" && (s == h.roles["paired-hosts"] || s == h.roles["pairing-requests"]) {
			h.kickPeers()
			break
		}
	}
}

// changedEvent は、1 回の Perform の changed の知らせ（hub.go の頭。settings と counters は変わったときだけ、ほかはいつも載せる。h.mu を持って呼ぶ）
func (h *Hub) changedEvent(pages, folders, records []map[string]any, annotations map[string]json.RawMessage, out engine.Output, p Perform, by, act string) map[string]any {
	books := out.Books
	if books == nil {
		books = []string{}
	}
	actions := make([]string, 0, len(p.Actions))
	for _, step := range p.Actions {
		actions = append(actions, step.Action)
	}
	// 最後にフォーカスされた窓も添える（郵便が届いたなら、その窓がマーキーで知らせる）
	window := ""
	if w := h.window(); w != nil {
		window = w.id
	}
	event := map[string]any{"pages": pages, "folders": folders, "books": books, "client": p.Client, "seq": p.Seq, "by": by, "act": act, "actions": actions,
		"annotations": annotations, "records": records, "window": window, "unreadableBooks": h.unreadableBooks(), "results": resultsOf(out.Results)}
	if len(out.Settings) > 0 {
		event["settings"] = out.Settings
	}
	if len(out.Library) > 0 {
		event["library"] = out.Library
	}
	if len(out.ActionRows) > 0 {
		event["actionRows"] = out.ActionRows
	}
	if len(out.Counters) > 0 {
		event["counters"] = out.Counters
	}
	// レコードのアノテーション（ビジターの窓には、見せる種類のレコードの見せる種類の物: visitorRecordAnnotations）
	if len(out.RecordAnnotations) > 0 {
		event["recordAnnotations"] = out.RecordAnnotations
	}
	// ブックのアノテーション（ビジターの窓には、見せるブックの見せる種類の物: visitorAnnotations）
	if len(out.BookAnnotations) > 0 {
		event["bookAnnotations"] = out.BookAnnotations
	}
	return event
}

// inSight は、ゴミ箱の中でも読めない物でもないブックと、ブックの外のページ（pagesNotInBooks）の id の集まり（h.mu を持って呼ぶ）
func (h *Hub) inSight() map[string]bool {
	out := map[string]bool{}
	for _, id := range h.order {
		if !h.outOfSight(id) {
			out[id] = true
		}
	}
	for _, id := range h.pagesNotInBooks() {
		out[id] = true
	}
	return out
}

// checkWritten は、書いた物 plan のあとの warning を直す: 書いたブックの外のページと、行う前 was（inSight）に無く今はブックの外のページである物を確かめ直し、
// ゴミ箱や読めない物のフォルダから出た物（was に無いブックとブックの外のページ）か、この書き込みで隠しページになった・隠しページでなくなったページ flipped
// （ブックの中も）にアノテーションが在れば、アノテーションを確かめ直す（確かめられなければ、ログに書いて一覧はそのまま。h.mu を持って呼ぶ）
func (h *Hub) checkWritten(plan *writePlan, was map[string]bool, flipped []string) {
	if len(plan.pages) == 0 && len(plan.folders) == 0 {
		return
	}
	ids := []string{}
	for _, put := range plan.pages {
		if !put.removed {
			ids = append(ids, put.id)
		}
	}
	back := false
	for _, id := range flipped {
		_, noted := h.annotations[id]
		back = back || noted
	}
	for id := range h.inSight() {
		if was[id] {
			continue
		}
		if _, book := h.books[id]; book {
			back = back || len(h.annotationsIn(id)) > 0
			continue
		}
		_, noted := h.annotations[id]
		back = back || noted
		if !slices.Contains(ids, id) {
			ids = append(ids, id)
		}
	}
	slices.Sort(ids)
	if err := h.checkOutsidePages(ids); err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not check the pages:", err)
	}
	if back {
		if err := h.checkAnnotations(); err != nil {
			fmt.Fprintln(os.Stderr, "engine: could not check the annotations:", err)
		}
	}
}

// checkBook は、書いたブック id を今のプラグインで確かめ、warning の一覧を直す（確かめられなければ、ログに書いて一覧はそのまま。h.mu を持って呼ぶ）
func (h *Hub) checkBook(id string) {
	found, err := h.engine.CheckBooks(h.rowsOf([]string{id}))
	if err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not check the book:", err)
		return
	}
	h.recordWarnings([]string{id}, found)
}
