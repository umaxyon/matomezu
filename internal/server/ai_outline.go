package server

// AI がブックを読む口の、ブックの目次とページの範囲。大きいブックを 1 回で返すと MCP の上限を超えるので、ブックはページの目次（id・題名・タイプ・大きさ）で、
// ページは 1 つの物（子の形ごと）で絞って読める。ここで知るブックの形は、並び（lineup。lineup.go）だけ。ページの目次（AIPageOutline）と、物を id で探すの（AIItem）は、engine が core の読み方で行う。
//
//	GET /api/ai/books/{id}?outline=1                     {"id", "book": ブックの本文のうち lineup のページを {"kind", "id", "title", "type", "size"}にし、参照エントリに指す先の title・type・visible を添えた物, "version", "annotations"}
//	GET /api/ai/pages/{page}?outline=1        ページの items を [{"id", "item", "size"}] にした物（size は文字数。engine の AIPageOutline）
//	GET /api/ai/pages/{page}?item=<物の id>   {"book", "folder", "page": ページの id, "item": その物（子の形も）, "version", "annotations": その物と子の形に立つもの} と、プレゼンテーションが答えるなら placed・truncated・brokenWords・overlaps・colors（その物と子の形の分。overlaps はその物か子の形が入る組）

import (
	"encoding/json"

	"github.com/umaxyon/matomezu/internal/storage"
)

// outlinedPage は、目次のページ（エントリの形のまま、中身の代わりに大きさと、そのページの版）
type outlinedPage struct {
	Kind    string `json:"kind"`
	ID      string `json:"id"`
	Title   string `json:"title"`
	Type    string `json:"type"`
	Size    int    `json:"size"`
	Version int64  `json:"version"`
}

// Referred は、参照エントリの指す先の名前とタイプ（バインダは入れるページのタイプ）と、画面に見えるか（ゴミ箱・読めない物のフォルダの中か、隠しページなら見えない）。指す先が表に無ければ ok が偽
type Referred struct {
	Title   string
	Type    string
	Visible bool
	Pages   []ReferredPage // バインダなら、中のページ（並びの順。隠しページは除く）
}

// ReferredPage は、参照エントリが指すバインダの中のページ 1 つ（read_page で読む id と名前）
type ReferredPage struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}

// outlinedReference は、目次の参照エントリ（指す先の id に、指す先の名前・タイプを添え、見えないときは visible を偽にした物）
type outlinedReference struct {
	Kind    string          `json:"kind"`
	ID      string          `json:"id"`
	Of      json.RawMessage `json:"of"`
	Title   string          `json:"title,omitempty"`
	Type    string          `json:"type,omitempty"`
	Visible bool            `json:"visible"`
	Pages   []ReferredPage  `json:"pages,omitempty"`
}

// outlineBook は、ブックの本文の並び（lineup）の、ページを kind・id・title・type・size・version にした物（バインダは kind・id・title・pageType と中の並び。
// 参照エントリは、指す先の名前・タイプと見えるかを添えた物。ほかの項目はそのまま）。version は、ページの id からその版を答え、referred は、参照エントリの指す先を答え、size は、ページの AI が read_page で読む形の文字数を答え、background は、バインダのバインダ背景のページを AI に見せる形にする
func outlineBook(
	body json.RawMessage,
	version func(page string) int64,
	referred func(kind, id string) (Referred, bool),
	size func(page json.RawMessage) int,
	background func(page json.RawMessage) (json.RawMessage, error),
) json.RawMessage {
	lineup := lineupOf(body)
	if lineup == nil {
		return body
	}
	outlined, err := mapLineup(lineup, func(p json.RawMessage) (json.RawMessage, error) {
		var page outlinedPage
		_ = json.Unmarshal(p, &page)
		page.Size = size(p)
		page.Version = version(page.ID)
		return json.Marshal(page)
	}, background, nil)
	if err != nil {
		return body
	}
	for i, e := range outlined {
		if kindOf(e) == storage.KindReference {
			outlined[i] = outlineReference(e, referred)
		}
	}
	out, err := withLineup(body, outlined)
	if err != nil {
		return body
	}
	return out
}

// outlineReference は、参照エントリ e に指す先の名前・タイプと見えるかを添えた物（形が読めなければ e のまま）。
// 指す先がゴミ箱・読めない物のフォルダの中など見えない所に居れば、見えない事だけを添える（そこの物の名前とタイプは AI に出さない）
func outlineReference(e json.RawMessage, referred func(kind, id string) (Referred, bool)) json.RawMessage {
	var ref outlinedReference
	var of struct {
		Kind string `json:"kind"`
		ID   string `json:"id"`
	}
	if json.Unmarshal(e, &ref) != nil || json.Unmarshal(ref.Of, &of) != nil {
		return e
	}
	if found, ok := referred(of.Kind, of.ID); ok && found.Visible {
		ref.Title, ref.Type, ref.Visible, ref.Pages = found.Title, found.Type, true, found.Pages
	}
	out, err := json.Marshal(ref)
	if err != nil {
		return e
	}
	return out
}
