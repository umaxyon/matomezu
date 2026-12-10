package server

// ブック（本文）の並び（lineup）を歩く口。エントリは、ページ（"kind": "page"）か、1 つのタイプのページだけを入れるバインダ（"kind": "binder"。中の並びも lineup）。
// サーバーがブックの本文の中のページを読む・替えるのは、ここを通す（バインダの中のページも、並びの順に歩く）

import (
	"encoding/json"

	"github.com/umaxyon/matomezu/internal/storage"
)

// binderEntry は、並びのバインダ（フィールドの順は保存の形と同じ）
type binderEntry struct {
	Kind       string            `json:"kind"`
	ID         string            `json:"id"`
	Title      string            `json:"title"`
	PageType   string            `json:"pageType"`
	Lineup     []json.RawMessage `json:"lineup"`
	Background json.RawMessage   `json:"background,omitempty"` // バインダ背景のページ（並びの外。無ければ無い）
}


// kindOf は、エントリの kind（読めなければ空）
func kindOf(entry json.RawMessage) string {
	var head struct {
		Kind string `json:"kind"`
	}
	_ = json.Unmarshal(entry, &head)
	return head.Kind
}

// lineupOf は、ブックの本文の並び（読めなければ nil）
func lineupOf(body json.RawMessage) []json.RawMessage {
	var book struct {
		Lineup []json.RawMessage `json:"lineup"`
	}
	if json.Unmarshal(body, &book) != nil {
		return nil
	}
	return book.Lineup
}

// pagesOfBook は、ブックの本文のページ（バインダの中も、並びの順に）
func pagesOfBook(body json.RawMessage) []json.RawMessage {
	out := []json.RawMessage{}
	for _, e := range lineupOf(body) {
		switch kindOf(e) {
		case storage.KindPage:
			out = append(out, e)
		case storage.KindBinder:
			var f binderEntry
			if json.Unmarshal(e, &f) == nil {
				out = append(out, f.Lineup...)
			}
		}
	}
	return out
}

// pageIDs は、ブックの本文のページの id（バインダの中も、並びの順に。id を読めないページは飛ばす）
func pageIDs(body json.RawMessage) []string {
	out := []string{}
	for _, p := range pagesOfBook(body) {
		var head struct {
			ID string `json:"id"`
		}
		if json.Unmarshal(p, &head) == nil && head.ID != "" {
			out = append(out, head.ID)
		}
	}
	return out
}

// mapLineup は、並び entries の要素を替えた並び: ページは page で、バインダは中の並びのページを page で替えてから binder で替える（バインダのバインダ背景は background で替える。AI に見せる並びを作る）
// （binder が nil ならバインダはそのまま）。読めない要素はそのまま残す
func mapLineup(
	entries []json.RawMessage,
	page func(json.RawMessage) (json.RawMessage, error),
	background func(json.RawMessage) (json.RawMessage, error),
	binder func(binderEntry) (json.RawMessage, error),
) ([]json.RawMessage, error) {
	out := make([]json.RawMessage, 0, len(entries))
	for _, e := range entries {
		switch kindOf(e) {
		case storage.KindPage:
			p, err := page(e)
			if err != nil {
				return nil, err
			}
			out = append(out, p)
		case storage.KindBinder:
			var f binderEntry
			if json.Unmarshal(e, &f) != nil {
				out = append(out, e)
				continue
			}
			inner, err := mapLineup(f.Lineup, page, nil, nil)
			if err != nil {
				return nil, err
			}
			f.Lineup = inner
			if f.Background != nil && background != nil {
				if f.Background, err = background(f.Background); err != nil {
					return nil, err
				}
			}
			if binder != nil {
				made, err := binder(f)
				if err != nil {
					return nil, err
				}
				out = append(out, made)
				continue
			}
			raw, err := json.Marshal(f)
			if err != nil {
				return nil, err
			}
			out = append(out, raw)
		default:
			out = append(out, e)
		}
	}
	return out, nil
}

// withLineup は、ブックの本文の並びを lineup に替えた本文（読めない本文は、そのまま）
func withLineup(body json.RawMessage, lineup []json.RawMessage) (json.RawMessage, error) {
	var book map[string]json.RawMessage
	if json.Unmarshal(body, &book) != nil {
		return body, nil
	}
	raw, err := json.Marshal(lineup)
	if err != nil {
		return nil, err
	}
	book["lineup"] = raw
	return json.Marshal(book)
}

// shownLineup は、並び entries から、見せない物 unseen（ページの id を受ける）のページを除いた並び（バインダの中のページも除き、バインダは残す）と、除いた物が在るか。
// 除く物が無ければ entries のまま。読めない要素はそのまま残す
func shownLineup(entries []json.RawMessage, unseen func(id string) bool) ([]json.RawMessage, bool) {
	out := make([]json.RawMessage, 0, len(entries))
	changed := false
	for _, e := range entries {
		kept, dropped := shownEntry(e, unseen)
		changed = changed || dropped
		if kept != nil {
			out = append(out, kept)
		}
	}
	if !changed {
		return entries, false
	}
	return out, true
}

// shownEntry は、並びの要素 e の見せる形（除くページなら nil）と、e から変えたか
func shownEntry(e json.RawMessage, unseen func(id string) bool) (json.RawMessage, bool) {
	var head struct {
		Kind string `json:"kind"`
		ID   string `json:"id"`
	}
	if json.Unmarshal(e, &head) != nil {
		return e, false
	}
	switch head.Kind {
	case storage.KindPage:
		if unseen(head.ID) {
			return nil, true
		}
	case storage.KindBinder:
		var f binderEntry
		if json.Unmarshal(e, &f) != nil {
			return e, false
		}
		inner, changed := shownLineup(f.Lineup, unseen)
		if !changed {
			return e, false
		}
		f.Lineup = inner
		raw, err := json.Marshal(f)
		if err != nil {
			return e, false
		}
		return raw, true
	}
	return e, false
}

// shownBody は、ブックの本文 body の並びを shownLineup にした本文（除く物が無いか、読めない本文は、そのまま）
func shownBody(body json.RawMessage, unseen func(id string) bool) json.RawMessage {
	shown, changed := shownLineup(lineupOf(body), unseen)
	if !changed {
		return body
	}
	out, err := withLineup(body, shown)
	if err != nil {
		return body
	}
	return out
}
