package server

// 送り先の AI を起こす知らせ: 窓のアクションで、送り先を持つアノテーション（伝言・マーク）が新しく AI の応えを待つようになったら（付けた・再送した）、
// 送り先のワークルームに入っている AI に、利用者の頼みとして知らせる（1 回の書き込みで、送り先ごとに 1 つ。どの AI にもの物では、誰も起こさない）。
// 届ける前に、どれも知らせた時の値のままでなくなったら（読まれた・変わった・消えた）、役目を終えた物として捨てる

import (
	"bytes"
	"encoding/json"
	"slices"
	"strconv"
	"strings"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// awaitedRef は、知らせたアノテーション 1 つ: 付いているページか、付いているレコード（record。ほかに付いた物は無い）か、付いているブックかブックの外のバインダ（book。ほかに付いた物は空）と、知らせた時の値
type awaitedRef struct {
	page   string
	record *storage.RecordKey
	book   string
	body   json.RawMessage
}

// wakeOnAwaited は、送り先の AI の応えを新しく待つようになった物 awaited を、送り先のワークルームごとに 1 つの知らせにして、そこに入っている AI のキューに入れる（h.mu を持って呼ぶ）
func (h *Hub) wakeOnAwaited(awaited []engine.Awaited) {
	if len(awaited) == 0 {
		return
	}
	rooms := map[string][]awaitedRef{}
	order := []string{}
	for _, a := range awaited {
		if _, ok := rooms[a.Workroom]; !ok {
			order = append(order, a.Workroom)
		}
		ref := awaitedRef{page: a.Page, book: a.Book, body: a.Annotation}
		if a.Record != nil {
			ref.record = &storage.RecordKey{Subject: a.Record.Subject, Record: a.Record.ID}
		}
		rooms[a.Workroom] = append(rooms[a.Workroom], ref)
	}
	occupants := map[string]string{}
	for _, body := range h.recordsOfRole("participants") {
		var r participantRecord
		if json.Unmarshal(body, &r) == nil && r.State == stateJoined && r.Workroom != "" {
			occupants[r.Workroom] = r.ID
		}
	}
	for _, room := range order {
		id, ok := occupants[room]
		if !ok {
			continue
		}
		refs := rooms[room]
		count := "1 note/mark"
		if len(refs) > 1 {
			count = strconv.Itoa(len(refs)) + " notes/marks"
		}
		line := userPayloadHead() + " " + count + ". Answer each as its kind says (see actions). " + awaitedWhere(refs)
		// 読み先の id はキューに入れるときに短くする。参加の知らせの字数で途中を切らず、改行だけつぶす
		line = strings.Join(strings.Fields(line), " ")
		h.enqueueWake(wakeItem{participant: id, kind: wakeAwaiting, line: line + h.noticeSuffixHeld("note", "", id), asUser: true, awaited: refs})
	}
}

// awaitedWhere は、知らせる物 refs をどこで読むか（ページの物は view の awaiting、レコードの物は read_records でそのレコードを読み、
// ブックそのものの物は read_book、ブックの外のバインダそのものの物は read_folder でそれを読む。AI に返す英語の文）
func awaitedWhere(refs []awaitedRef) string {
	onRecords, onBooks, onPages := []string{}, []string{}, false
	for _, ref := range refs {
		switch {
		case ref.record != nil:
			r := ref.record.Subject + " " + idInText(ref.record.Record)
			if !slices.Contains(onRecords, r) {
				onRecords = append(onRecords, r)
			}
		case ref.book != "":
			if b := idInText(ref.book); !slices.Contains(onBooks, b) {
				onBooks = append(onBooks, b)
			}
		default:
			onPages = true
		}
	}
	parts := []string{}
	if onPages {
		parts = append(parts, "view → awaiting")
	}
	if len(onRecords) > 0 {
		parts = append(parts, "read_records("+strings.Join(onRecords, ", ")+")")
	}
	if len(onBooks) > 0 {
		parts = append(parts, "read_book or read_folder (binder) → bookAnnotations ("+strings.Join(onBooks, ", ")+")")
	}
	return strings.Join(parts, "; ")
}

// awaitedGone は、知らせたアノテーション refs のどれも、知らせた時の値のままでページ（レコード）に無いか（h.mu を持って呼ぶ）
func (h *Hub) awaitedGone(refs []awaitedRef) bool {
	for _, ref := range refs {
		held := h.annotations[ref.page]
		if ref.record != nil {
			held = h.recordAnnotations[*ref.record]
		} else if ref.book != "" {
			held = h.bookAnnotations[ref.book]
		}
		var list []json.RawMessage
		if json.Unmarshal(held, &list) != nil {
			continue
		}
		for _, a := range list {
			if sameJSON(a, ref.body) {
				return false
			}
		}
	}
	return true
}

// sameJSON は、JSON の値 a と b が、空白を除いて同じ書き方か
func sameJSON(a, b json.RawMessage) bool {
	var ca, cb bytes.Buffer
	if json.Compact(&ca, a) != nil || json.Compact(&cb, b) != nil {
		return false
	}
	return bytes.Equal(ca.Bytes(), cb.Bytes())
}
