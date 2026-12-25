package server

import (
	"encoding/json"
	"fmt"
	"maps"
	"os"
	"slices"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// ビジターの窓に渡す物: ビジターの窓（JoinVisitor でつないだつながり）には、見せると決めた物だけを渡す（並びに無い物は渡さない）。
// 書庫（ページ・フォルダ）とアノテーションは、ゴミ箱と、中を見せると名乗らないバックヤード（定義の shownToVisitors。定義の無い物も）の行と中の物を除いた物、追加プラグインは、有効の物の、画面を組むのに要る物だけ、
// レコードは見せる種類（定義が shownToVisitors を書いた種類）だけ、
// 利用者の設定は値を渡す項目（同じく定義が名乗る）だけ。参加者の様子・ホスト・更新・承認待ちの AI 間メッセージなどは渡さない。
// 読み物（GET /api/data）と変わりの知らせ（changed）は、ここで削る。ほかの知らせは、broadcastVisitors か broadcastAllAbout などで、ビジターの窓に見せる物を分けて送る物だけが届く

// visitorTrims は、読み物か知らせの項目 → ビジターの窓に渡す物だけにする関数（渡せない形なら nil。h.mu を持って呼ぶ）。
// 項目を渡すには、ここに削り方を書く（書いていない項目は渡らない）
type visitorTrims map[string]func(h *Hub, v any) any

// visitorData は、ビジターの窓が読む GET /api/data の項目
var visitorData = visitorTrims{
	"pages":             (*Hub).visitorRows,
	"folders":           (*Hub).visitorRows,
	"settings":          (*Hub).visitorSettings,
	"annotations":       (*Hub).visitorAnnotations,
	"recordAnnotations": (*Hub).visitorRecordAnnotations,
	"bookAnnotations":   (*Hub).visitorAnnotations,
	"records":           (*Hub).visitorRecords,
	"counters":          (*Hub).visitorCounters,
	"plugins":           (*Hub).visitorPlugins,
	"enabledPlugins":    (*Hub).visitorEnabledPlugins,
	"pluginClosures":    (*Hub).visitorClosures,
	"touched":           (*Hub).visitorByID,
	"unreadableBooks":   (*Hub).visitorUnreadable,
}

// visitorChanged は、ビジターの窓に送る changed の項目（行った窓だけに要る物と、AI の変わりを知らせる物は渡さない）
var visitorChanged = visitorTrims{
	"pages":             (*Hub).visitorRows,
	"folders":           (*Hub).visitorRows,
	"books":             (*Hub).visitorIDs,
	"annotations":       (*Hub).visitorAnnotations,
	"recordAnnotations": (*Hub).visitorRecordAnnotations,
	"bookAnnotations":   (*Hub).visitorAnnotations,
	"records":           (*Hub).visitorRecords,
	"counters":          (*Hub).visitorCounters,
	"settings":          (*Hub).visitorSettings,
	"unreadableBooks":   (*Hub).visitorUnreadable,
}

// VisitorData は、GET /api/data の読み物 data から、ビジターの窓に渡す物だけにした物
func (h *Hub) VisitorData(data map[string]any) map[string]any {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.forVisitor(data, visitorData)
}

// changedForVisitor は、changed の知らせ event の、ビジターの窓に送る物（h.mu を持って呼ぶ）。
// 隠しページになった・隠しページでなくなったページを入れているフォルダ（ブック・バインダを含む）の行も、並びを直すために添える。
// 見せる所と見せない所の間を移った物の、中の物も添え（withMovedInside）、新しく見せる物にはアノテーションも添える（withAnnotationsOfShown）
func (h *Hub) changedForVisitor(event map[string]any) map[string]any {
	return h.forVisitor(h.withAnnotationsOfShown(h.withMovedInside(h.withHoldersOfFlipped(event))), visitorChanged)
}

// withMovedInside は、知らせ event がビジターの窓に見せない物を決める行（hidesFromVisitors）を書いた物なら、見せるかが変わった（前に渡したかと、今見せるかが違う）
// ページとフォルダの行（見せなくなった物は、消した行）を足した物（移した知らせには、移した物の行も中の物の行も載らない）
// （足す物が無ければ event のまま。h.mu を持って呼ぶ）
func (h *Hub) withMovedInside(event map[string]any) map[string]any {
	pages, _ := event["pages"].([]map[string]any)
	folders, _ := event["folders"].([]map[string]any)
	if !slices.ContainsFunc(folders, func(f map[string]any) bool {
		id, _ := f["id"].(string)
		return hidesFromVisitors(h.folders[id].role)
	}) {
		return event
	}
	named := map[string]bool{}
	for _, r := range slices.Concat(pages, folders) {
		if id, ok := r["id"].(string); ok {
			named[id] = true
		}
	}
	out := maps.Clone(event)
	add := func(rows []map[string]any, field, id string, r row) []map[string]any {
		sees := h.visitorSees(id)
		if sees == h.visitorHanded[id] {
			return rows
		}
		switch {
		case named[id]:
			return rows
		case sees:
			return append(rows, map[string]any{"id": id, field: r.body, "version": r.version})
		}
		return append(rows, map[string]any{"id": id, "removed": true})
	}
	pages, folders = slices.Clone(pages), slices.Clone(folders)
	for _, id := range slices.Sorted(maps.Keys(h.pages)) {
		pages = add(pages, "page", id, h.pages[id])
	}
	for _, id := range slices.Sorted(maps.Keys(h.folders)) {
		folders = add(folders, "folder", id, h.folders[id].row)
	}
	out["pages"], out["folders"] = pages, folders
	return out
}

// withAnnotationsOfShown は、知らせ event に、載っている行のうちビジターの窓に新しく見せる物（今見せて、前に渡していない物）のアノテーションの並びを足した物
// （h.mu を持って呼ぶ）。無い物にも空の並びを足す: 窓は、消えた行のアノテーションを持ち続け、見せない間に消えた事は知らされない
func (h *Hub) withAnnotationsOfShown(event map[string]any) map[string]any {
	out := maps.Clone(event)
	for _, k := range []struct {
		rows, annotations string
		held              map[string]json.RawMessage
	}{{"pages", "annotations", h.annotations}, {"folders", "bookAnnotations", h.bookAnnotations}} {
		rows, _ := event[k.rows].([]map[string]any)
		more := map[string]json.RawMessage{}
		for _, r := range rows {
			id, _ := r["id"].(string)
			if removed, _ := r["removed"].(bool); removed || !h.visitorSees(id) || h.visitorHanded[id] {
				continue
			}
			more[id] = json.RawMessage("[]")
			if list, ok := k.held[id]; ok {
				more[id] = list
			}
		}
		if len(more) == 0 {
			continue
		}
		written, _ := event[k.annotations].(map[string]json.RawMessage)
		maps.Copy(more, written) // この書き込みで変わった並びが勝つ
		out[k.annotations] = more
	}
	return out
}

// withHoldersOfFlipped は、知らせ event に、ビジターの窓に見せるかが変わるページ（前に渡したかと、今見せるかが違う物）を入れているフォルダの行を足した物
// （足す物が無ければ event のまま。h.mu を持って呼ぶ）
func (h *Hub) withHoldersOfFlipped(event map[string]any) map[string]any {
	pages, _ := event["pages"].([]map[string]any)
	folders, _ := event["folders"].([]map[string]any)
	named := map[string]bool{}
	for _, f := range folders {
		if id, ok := f["id"].(string); ok {
			named[id] = true
		}
	}
	var added []map[string]any
	for _, p := range pages {
		id, _ := p["id"].(string)
		holder, ok := h.folders[h.places[id]]
		if removed, _ := p["removed"].(bool); removed || !ok || named[h.places[id]] || h.visitorHanded[id] == h.visitorSees(id) {
			continue
		}
		named[h.places[id]] = true
		added = append(added, map[string]any{"id": h.places[id], "folder": holder.body, "version": holder.version})
	}
	if len(added) == 0 {
		return event
	}
	out := maps.Clone(event)
	out["folders"] = append(slices.Clone(folders), added...)
	return out
}

// forVisitor は、読み物か知らせ data の、trims に在る項目だけを、それぞれの削り方で削った物。
// 削れない形の項目は渡さず、常駐のログに書く（ほかの項目は渡す。h.mu を持って呼ぶ）
func (h *Hub) forVisitor(data map[string]any, trims visitorTrims) map[string]any {
	out := make(map[string]any, len(trims))
	for _, k := range slices.Sorted(maps.Keys(trims)) {
		v, ok := data[k]
		if !ok {
			continue
		}
		if v = trims[k](h, v); v == nil {
			fmt.Fprintln(os.Stderr, stamp(), "left out", k, "for visitor windows")
			continue
		}
		out[k] = v
	}
	return out
}

// visitorPlugin は、ビジターの窓に渡す追加プラグイン 1 つ: 画面を組むのに要る物だけ
type visitorPlugin struct {
	ID      string `json:"id"`
	Version string `json:"version"`
	Title   string `json:"title"`
	UI      string `json:"ui,omitempty"`
	CSS     string `json:"css,omitempty"`
}

// visitorPlugins は、画面に配る追加プラグインのうち、有効の物の、画面を組むのに要る物（ほかの形なら nil）
func (h *Hub) visitorPlugins(v any) any {
	plugins, ok := v.([]screenPlugin)
	if !ok {
		return nil
	}
	out := []visitorPlugin{}
	for _, p := range plugins {
		if !p.Disabled {
			out = append(out, visitorPlugin{ID: p.ID, Version: p.Version, Title: p.Title, UI: p.UI, CSS: p.CSS})
		}
	}
	return out
}

// visitorEnabledPlugins は、有効のプラグインの id と版の並び（どれも渡す。ほかの形なら nil）
func (h *Hub) visitorEnabledPlugins(v any) any {
	enabled, ok := v.([]EnabledPlugin)
	if !ok {
		return nil
	}
	out := make([]EnabledPlugin, len(enabled))
	for i, p := range enabled {
		out[i] = EnabledPlugin{ID: p.ID, Version: p.Version}
	}
	return out
}

// visitorClosures は、追加プラグインごとの依存先のうち、有効の物の行と依存先（ほかの形なら nil。h.mu を持って呼ぶ）
func (h *Hub) visitorClosures(v any) any {
	closures, ok := v.(map[string][]string)
	if !ok {
		return nil
	}
	disabled := func(id string) bool { return slices.Contains(h.disabled, id) }
	out := make(map[string][]string, len(closures))
	for id, deps := range closures {
		if !disabled(id) {
			out[id] = slices.DeleteFunc(slices.Clone(deps), disabled)
		}
	}
	return out
}

// hidesFromVisitors は、役 role の行が、ビジターの窓に見せない物を決める行（バックヤード・ゴミ箱・読めない物のフォルダ）か
func hidesFromVisitors(role string) bool {
	return role == storage.RoleBackyard || role == storage.RoleTrash || role == storage.RoleUnreadable
}

// loadVisitorShown は、ビジターの窓に見せない書庫の id と見せるアノテーションの種類を、一番上のフォルダの行と今の機能台帳から決め直す
// （決められなければ、どのバックヤード・ゴミ箱・読めない物のフォルダの中も、どのアノテーションも見せない）。
// 見せてよいと覚えたアセットも忘れる（見せない所へ移った物だけが指すアセットを返さない。h.mu を持って呼ぶ）
func (h *Hub) loadVisitorShown() error {
	h.visitorHidden, h.visitorAnnotationKinds, h.visitorAssets = nil, map[string]bool{}, nil
	rows := []json.RawMessage{}
	for _, id := range slices.Sorted(maps.Keys(h.folders)) {
		if f := h.folders[id]; hidesFromVisitors(f.role) {
			rows = append(rows, f.body)
		}
	}
	shown, err := h.engine.VisitorShown(rows)
	if err != nil {
		return err
	}
	h.visitorHidden = make(map[string]bool, len(shown.Hidden))
	for _, id := range shown.Hidden {
		h.visitorHidden[id] = true
	}
	for _, a := range shown.Annotations {
		h.visitorAnnotationKinds[a] = true
	}
	return nil
}

// visitorSees は、エントリかフォルダ id を、ビジターの窓に見せるか: 隠しページでなく、それ自身と上のフォルダが、見せないと決めた物でないか
// （決められていなければ、バックヤード・ゴミ箱・読めない物のフォルダの中は見せない。h.mu を持って呼ぶ）
func (h *Hub) visitorSees(id string) bool {
	if h.pages[id].hidden {
		return false
	}
	for _, at := range append([]string{id}, h.foldersAbove(id)...) {
		if h.catalogHidden[at] {
			return false
		}
		if h.visitorHidden == nil {
			if f, ok := h.folders[at]; ok && hidesFromVisitors(f.role) {
				return false
			}
		} else if h.visitorHidden[at] {
			return false
		}
	}
	return true
}

// broadcastAllAbout は、エントリ id についての知らせを、ビジターの窓も含めて全部のつながりに知らせる（ビジターの窓には、id を見せるときだけ。h.mu を持って呼ぶ）
func (h *Hub) broadcastAllAbout(id, name string, v any) {
	sees := h.visitorSees(id)
	for cid, c := range h.conns {
		if _, window := h.clients[cid]; window || sees {
			h.send(c, name, v)
		}
	}
}

// visitorRows は、ページかフォルダの行（読み物の storage.Page・storage.Folder の並びか、知らせの {id, page か folder, version} の並び）の、ビジターの窓に渡す物。
// 見せない行は除く。ただし、前にビジターの窓に渡した行（visitorHanded）が見せない所へ移ったか消えたなら、消した知らせにする（窓から消える）。
// 読めない物のフォルダの行は、並びから見せない物を除く（ほかの形なら nil。h.mu を持って呼ぶ）
func (h *Hub) visitorRows(v any) any {
	switch rows := v.(type) {
	case []storage.Page:
		out := slices.DeleteFunc(slices.Clone(rows), func(p storage.Page) bool { return !h.visitorSees(p.ID) })
		for _, p := range out {
			h.visitorHanded[p.ID] = true
		}
		return out
	case []storage.Folder:
		out := []storage.Folder{}
		for _, f := range rows {
			if h.visitorSees(f.ID) {
				h.visitorHanded[f.ID] = true
				out = append(out, storage.Folder{ID: f.ID, Body: h.visitorLineup(f.Body), Version: f.Version})
			}
		}
		return out
	case []map[string]any:
		out := make([]map[string]any, 0, len(rows))
		for _, r := range rows {
			id, _ := r["id"].(string)
			removed, _ := r["removed"].(bool)
			switch {
			case !removed && h.visitorSees(id):
				h.visitorHanded[id] = true
				if body, ok := r["folder"].(json.RawMessage); ok {
					r = map[string]any{"id": id, "folder": h.visitorLineup(body), "version": r["version"]}
				}
				out = append(out, r)
			case h.visitorHanded[id]:
				delete(h.visitorHanded, id)
				out = append(out, map[string]any{"id": id, "removed": true}) // 消した物に版は無い（rowNotice と同じ形）
			}
		}
		return out
	}
	return nil
}

// visitorLineup は、フォルダの行 body の、並びから見せない物を除いた行: バックヤードと読めない物のフォルダは見せない物の全部、ほかの役は見せないページ（隠しページ）を除く（読めない行はそのまま。h.mu を持って呼ぶ）
func (h *Hub) visitorLineup(body json.RawMessage) json.RawMessage {
	role := storage.RoleOf(body)
	every := hidesFromVisitors(role)
	var fields map[string]json.RawMessage
	var lineup []json.RawMessage
	if json.Unmarshal(body, &fields) != nil || json.Unmarshal(fields["lineup"], &lineup) != nil {
		return body
	}
	shown := slices.DeleteFunc(slices.Clone(lineup), func(e json.RawMessage) bool {
		kind, id, ok := entryRef(role, e)
		if every {
			return !ok || !h.visitorSees(id)
		}
		return ok && kind == storage.KindPage && !h.visitorSees(id)
	})
	if len(shown) == len(lineup) {
		return body
	}
	fields["lineup"], _ = json.Marshal(shown)
	out, err := json.Marshal(fields)
	if err != nil {
		return body
	}
	return out
}

// visitorUnreadable は、読めないブックの warning の並び（unreadableBooks）のうち、ビジターの窓に見せるブック（params の book）の物（ほかの形なら nil。h.mu を持って呼ぶ）
func (h *Hub) visitorUnreadable(v any) any {
	list, ok := v.([]map[string]any)
	if !ok {
		return nil
	}
	return slices.DeleteFunc(slices.Clone(list), func(w map[string]any) bool {
		params, _ := w["params"].(map[string]string)
		return !h.visitorSees(params["book"])
	})
}

// visitorIDs は、id の並びのうち、ビジターの窓に見せる物（ほかの形なら nil。h.mu を持って呼ぶ）
func (h *Hub) visitorIDs(v any) any {
	ids, ok := v.([]string)
	if !ok {
		return nil
	}
	return slices.DeleteFunc(slices.Clone(ids), func(id string) bool { return !h.visitorSees(id) })
}

// visitorByID は、ブック id → 触った時刻のうち、ビジターの窓に見せるブックの物（ほかの形なら nil。h.mu を持って呼ぶ）
func (h *Hub) visitorByID(v any) any {
	byID, ok := v.(map[string]string)
	if !ok {
		return nil
	}
	out := make(map[string]string, len(byID))
	for id, at := range byID {
		if h.visitorSees(id) {
			out[id] = at
		}
	}
	return out
}

// visitorAnnotations は、ページ id → アノテーションの並びのうち、ビジターの窓に見せるページの、見せる種類の物（ほかの形なら nil。h.mu を持って呼ぶ）
func (h *Hub) visitorAnnotations(v any) any {
	byPage, ok := v.(map[string]json.RawMessage)
	if !ok {
		return nil
	}
	out := make(map[string]json.RawMessage, len(byPage))
	for page, list := range byPage {
		if !h.visitorSees(page) {
			continue
		}
		shown, ok := h.visitorAnnotationsOf(list)
		if !ok {
			return nil
		}
		out[page] = shown
	}
	return out
}

// visitorAnnotationsOf は、1 ページのアノテーションの並び list のうち、ビジターの窓に見せる種類の物（読めなければ ok が false。h.mu を持って呼ぶ）
func (h *Hub) visitorAnnotationsOf(list json.RawMessage) (json.RawMessage, bool) {
	var all []json.RawMessage
	if json.Unmarshal(list, &all) != nil {
		return nil, false
	}
	shown := make([]json.RawMessage, 0, len(all))
	for _, a := range all {
		var head struct {
			Annotation string `json:"annotation"`
		}
		if json.Unmarshal(a, &head) == nil && h.visitorAnnotationKinds[head.Annotation] {
			shown = append(shown, a)
		}
	}
	if len(shown) == len(all) {
		return list, true
	}
	out, err := json.Marshal(shown)
	return out, err == nil
}

// visitorRecordAnnotations は、レコードのアノテーションの並び（[]engine.RecordAnnotations）のうち、ビジターの窓に見せる種類のレコードの、見せる種類の物
// （ほかの形か読めなければ nil。知らせでは、見せる物が無くなったレコードも空の並びで残す。h.mu を持って呼ぶ）
func (h *Hub) visitorRecordAnnotations(v any) any {
	list, ok := v.([]engine.RecordAnnotations)
	if !ok {
		return nil
	}
	out := make([]engine.RecordAnnotations, 0, len(list))
	for _, r := range list {
		if !h.kinds[r.Subject].Visitor {
			continue
		}
		shown, ok := h.visitorAnnotationsOf(r.Annotations)
		if !ok {
			return nil
		}
		out = append(out, engine.RecordAnnotations{Subject: r.Subject, ID: r.ID, Annotations: shown})
	}
	return out
}

// broadcastAnnotations は、ページ page のアノテーションの並び list を、ビジターの窓も含めて全部のつながりに知らせる
// （ビジターの窓には、見せるページなら、見せる種類の物だけ。h.mu を持って呼ぶ）
func (h *Hub) broadcastAnnotations(page string, list json.RawMessage) {
	shown, ok := json.RawMessage(nil), h.visitorSees(page)
	if ok {
		shown, ok = h.visitorAnnotationsOf(list)
	}
	for cid, c := range h.conns {
		if _, window := h.clients[cid]; window {
			h.send(c, "annotations", map[string]any{"page": page, "annotations": list})
		} else if ok {
			h.send(c, "annotations", map[string]any{"page": page, "annotations": shown})
		}
	}
}

// visitorSettings は、利用者の設定のうち、値をビジターの窓に渡す項目（削れなければ nil。h.mu を持って呼ぶ）
func (h *Hub) visitorSettings(v any) any {
	raw, ok := v.(json.RawMessage)
	if !ok {
		return nil
	}
	shown, err := h.engine.VisitorSettings(raw)
	if err != nil {
		return nil
	}
	return shown
}

// visitorRecords は、レコード（読み物の種類 → id → レコード、か、知らせの {subject, id, record} の並び）のうち、ビジターの窓に見せる種類の物（ほかの形なら nil。h.mu を持って呼ぶ）
func (h *Hub) visitorRecords(v any) any {
	switch records := v.(type) {
	case map[string]map[string]json.RawMessage:
		out := map[string]map[string]json.RawMessage{}
		for subject, table := range records {
			if h.kinds[subject].Visitor {
				out[subject] = table
			}
		}
		return out
	case []map[string]any:
		out := []map[string]any{}
		for _, r := range records {
			if subject, _ := r["subject"].(string); h.kinds[subject].Visitor {
				out = append(out, r)
			}
		}
		return out
	}
	return nil
}

// visitorCounters は、番号（種類 → 区切り → 番号）のうち、ビジターの窓に見せる種類の物（ほかの形なら nil。h.mu を持って呼ぶ）
func (h *Hub) visitorCounters(v any) any {
	counters, ok := v.(map[string]map[string]int64)
	if !ok {
		return nil
	}
	out := map[string]map[string]int64{}
	for subject, table := range counters {
		if h.kinds[subject].Visitor {
			out[subject] = table
		}
	}
	return out
}

// VisitorSeesAsset は、アセット id を、ビジターに返してよいか: ビジターの窓に見せるどれかのページか、値を渡す設定の項目か、見せる種類のレコードが指すか。
// 置き場に無い id は数えずに断り、覚えていない id でも、前に数えてから書き込みが無ければ数え直さない。
// 一度返してよいと分かった id は覚える（指す物を完全に消しても返す。見せない物を決め直すか〈loadVisitorShown〉、隠しページかが変わる〈applyWrites〉と忘れる）
func (h *Hub) VisitorSeesAsset(id string) (bool, error) {
	if !assetIDPattern.MatchString(id) {
		return false, nil
	}
	if has, err := h.store.HasAsset(id); err != nil || !has {
		return false, err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.visitorAssets[id] {
		return true, nil
	}
	changes, err := h.store.Changes()
	if err != nil {
		return false, err
	}
	if h.visitorAssets != nil && h.visitorAssetsChanges == changes {
		return false, nil
	}
	settings, err := h.engine.VisitorSettings(h.settings)
	if err != nil {
		return false, err
	}
	used, err := h.assetsInUse(h.pointingBodies(h.visitorSees, h.visitorSees, func(subject string) bool { return h.kinds[subject].Visitor }, h.visitorAnnotationsOf), settings)
	if err != nil {
		return false, err
	}
	if h.visitorAssets == nil {
		h.visitorAssets = map[string]bool{}
	}
	for _, u := range used.IDs {
		h.visitorAssets[u] = true
	}
	h.visitorAssetsChanges = changes
	return h.visitorAssets[id], nil
}
