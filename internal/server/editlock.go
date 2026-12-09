package server

// 編集ロック: 窓は、利用者が直している物（伝言など）の id を、その物のあるページかブックごとに常駐に知らせる（POST /api/view の editLocks）。
// 直しているレコード（recordLocks）と、直しているレコードのアノテーション（recordNoteLocks。レコードの伝言など）と、直しているブックのアノテーション（bookNoteLocks）も同じように知らせる。
// AI のアクション（と、利用者でも編集ロックで断るアクション）が、どこかの窓が知らせた物を変えるか消すなら、何も変えずに断る（being-edited）。
// 断るかはエンジンが決め（engine.Input の Watched を、どのアクションにも渡す）、ここは窓の知らせをまとめるだけ。窓が離れたら、その窓の分は消える

import "slices"

// Locks は、窓が知らせた、利用者が直している物
type Locks struct {
	Edit        map[string][]string            // ページかブックの id → その中の物の id の並び
	Records     map[string][]string            // 対象の種類の id → レコードの id の並び
	RecordNotes map[string]map[string][]string // 対象の種類の id → レコードの id → アノテーションの id の並び
	BookNotes   map[string][]string            // ブックかブックの外のバインダの id → アノテーションの id の並び
}

// watched は、どこかの窓で利用者が直している物（ページかブックの id → その中の物の id。無ければ nil。h.mu を持って呼ぶ）
func (h *Hub) watched() map[string][]string {
	var all map[string][]string
	for _, c := range h.clients {
		for within, ids := range c.editLocks {
			if all == nil {
				all = map[string][]string{}
			}
			for _, id := range ids {
				if !slices.Contains(all[within], id) {
					all[within] = append(all[within], id)
				}
			}
		}
	}
	return all
}

// watchedRecords は、どこかの窓で利用者が直しているレコード（対象の種類の id → レコードの id。無ければ nil。h.mu を持って呼ぶ）
func (h *Hub) watchedRecords() map[string][]string {
	return h.watchedOf(func(c *client) map[string][]string { return c.recordLocks })
}

// watchedBookNotes は、どこかの窓で利用者が直しているブックのアノテーション（ブックかブックの外のバインダの id → アノテーションの id。無ければ nil。h.mu を持って呼ぶ）
func (h *Hub) watchedBookNotes() map[string][]string {
	return h.watchedOf(func(c *client) map[string][]string { return c.bookNoteLocks })
}

// watchedOf は、窓ごとの locksOf（id → 物の id の並び）を全部の窓で合わせた物（無ければ nil。h.mu を持って呼ぶ）
func (h *Hub) watchedOf(locksOf func(c *client) map[string][]string) map[string][]string {
	var all map[string][]string
	for _, c := range h.clients {
		for subject, ids := range locksOf(c) {
			if all == nil {
				all = map[string][]string{}
			}
			for _, id := range ids {
				if !slices.Contains(all[subject], id) {
					all[subject] = append(all[subject], id)
				}
			}
		}
	}
	return all
}

// watchedRecordNotes は、どこかの窓で利用者が直しているレコードのアノテーション（対象の種類の id → レコードの id → アノテーションの id。無ければ nil。h.mu を持って呼ぶ）
func (h *Hub) watchedRecordNotes() map[string]map[string][]string {
	var all map[string]map[string][]string
	for _, c := range h.clients {
		for subject, records := range c.recordNoteLocks {
			for record, ids := range records {
				if all == nil {
					all = map[string]map[string][]string{}
				}
				if all[subject] == nil {
					all[subject] = map[string][]string{}
				}
				for _, id := range ids {
					if !slices.Contains(all[subject][record], id) {
						all[subject][record] = append(all[subject][record], id)
					}
				}
			}
		}
	}
	return all
}
