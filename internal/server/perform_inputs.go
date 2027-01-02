package server

// アクションバルクを行う前に、エンジンへ渡す入力（要るページ・フォルダ・アノテーション・レコードの行）を組む。行うのは perform.go

import (
	"encoding/json"
	"fmt"
	"maps"
	"slices"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// performInputs は、バルク in.Actions を行う前に、エンジンへ渡すページ・フォルダ・アノテーション・レコード・番号の表を in に入れる（h.mu を持って呼ぶ）。
// アクションごとに要るブック（レコードが対象なら引数から答えた読むだけの物、宛先があればそのブック）の和と、そのアノテーションと、それらのブックから書庫の一番上までのフォルダを渡す。
// 宛先がブックに入っていないページなら、そのページ（バインダの中なら、そのバインダと中のページの全部）と、そのアノテーションと、そこから書庫ホームまでのフォルダを渡す。
// 一覧のアクション（宛先が無く、レコードが対象でない）か、宛先がブックの外のバインダのアクションか、0 番目でなく宛先が置き場所に無い（バルクの前のアクションが作ったページなど）アクションを含むなら、
// 全部のブックと、ブックに入っていないページとバインダの全部（ゴミ箱の中の物も）と、アノテーションの全部と、書庫ホーム・ゴミ箱・フォルダ・バックヤードの全部
// （バックヤードは、バックヤードにまだ無いブックを作って置くアクションのため）
func (h *Hub) performInputs(in *engine.Input) error {
	all := false
	names := 0     // 書庫からページメタだけを読むアクションの数（バルクの全部がそうなら、ページはページメタだけの行で渡す）
	yards := false // レコードが対象のアクションがある（フォローステップがバックヤードの中のブックを引くので、バックヤードの行も渡す）
	books := []string{}
	entries := []string{} // 宛先のページがブックに入っていないときの、渡すエントリ（そのページか、それを持つバインダ）
	named := []string{}   // 宛先がブックそのもののときの、そのブック（名前を変えうるので、隣のエントリの行も渡す）
	// 読めない物のフォルダに移ったブックは渡さない（書庫に入らないので、名指したアクションは無い物として断られる）
	add := func(id string) {
		if id != "" && !slices.Contains(books, id) && !h.inUnreadable(id) {
			books = append(books, id)
		}
	}
	// 読むだけの物: ブックか、ブックの中の物ならそのブック。ブックに入っていなければ、そのバインダか、そのページ（バインダの中なら、そのバインダ）
	addEntry := func(id string) {
		book := id
		if !h.hasBook(id) {
			book = h.bookOfEntry(id)
		}
		if book != "" {
			add(book)
			return
		}
		e := id
		if !h.binderNotInBook(id) {
			e = h.entryNotInBook(id)
		}
		if e != "" && !slices.Contains(entries, e) {
			entries = append(entries, e)
		}
	}
	for i, step := range in.Actions {
		needs, err := h.engine.ActionNeeds(step.Action, step.Args)
		if err != nil {
			return fmt.Errorf("%s: %w", step.Action, err)
		}
		// fill があれば、入れる id は行うまで分からないので、全部
		if len(step.Fill) > 0 {
			all = true
		}
		h.counterInputs(in, needs)
		if needs.Names {
			names++
		}
		switch {
		case needs.Subject != "":
			for _, id := range needs.Entries {
				addEntry(id)
			}
			h.recordInputs(in, needs, step.On)
			yards = true
		case needs.Names:
		case step.On == nil:
			all = true
		case step.On.Subject != "":
			// レコードのアノテーション: ブックは要らない（レコードとアノテーションは、エンジンが読み口から引く）
		default:
			// 宛先がページなら、そのページを持っているブック。ブックに入っていないページなら、そのページか、それを持つバインダ（entryNotInBook）。
			// 置き場所にあるが、ゴミ箱の中に在るページ（ゴミ箱の中のブックのページも）は、何も足さない。
			// 置き場所に無い宛先は、前のアクションが作った物でありうるので全部のブック。0 番目のアクションの宛先は前のアクションが作った物ではないので、何も足さない
			book := h.bookOn(step.On)
			_, known := h.pages[step.On.Page]
			switch {
			case book != "" && (step.On.Page != "" || h.hasBook(book)):
				add(book)
				if step.On.Page == "" && !slices.Contains(named, book) {
					named = append(named, book)
				}
			case step.On.Page != "" && known:
				if e := h.entryNotInBook(step.On.Page); e != "" && !slices.Contains(entries, e) {
					entries = append(entries, e)
				}
			case step.On.Page == "" && h.binderNotInBook(book):
				// 宛先がブックの外のバインダ（ブックが対象のアクションを、そのバインダに行う）なら、一覧のアクションと同じく全部
				// （行った後の書庫を、書庫が対象のアクションと同じ決まりで確かめる）
				all = true
			case i == 0:
			default:
				all = true
			}
		}
	}
	in.Annotations = map[string]json.RawMessage{}
	if names == len(in.Actions) {
		h.namesInputs(in)
		// 名前のほかに中身も読むと名乗った物は、ページメタだけの行を本物の行に替える
		h.addBookInputs(in, books)
		h.addEntryInputs(in, entries)
		return nil
	}
	all = all || names > 0
	if all {
		order := slices.DeleteFunc(slices.Clone(h.order), h.inUnreadable)
		in.Pages, in.Folders = h.rowsOf(append(order, h.entriesNotInBooks()...))
		in.Folders = append(append(in.Folders, h.openRows()...), h.backyardRows()...)
		for page, list := range h.annotations {
			if !h.inUnreadable(page) {
				in.Annotations[page] = list
			}
		}
		return nil
	}
	// 渡す物を指す参照エントリを持つブックも（指す物を消す・ブックに入れると、同じ書き込みでその参照エントリを外すため）
	for _, b := range h.referringBooks(append(slices.Clone(books), entries...)) {
		add(b)
	}
	needed := append(slices.Clone(books), entries...)
	in.Pages, in.Folders = h.rowsOf(needed)
	in.Folders = append(in.Folders, h.openRowsAbove(needed)...)
	// ブックやページだけが対象でも認可が直上のバックヤードを読めるようにする。
	if !yards {
		for _, id := range books {
			if h.folders[h.places[id]].role == storage.RoleBackyard {
				yards = true
				break
			}
		}
	}
	if yards {
		in.Folders = append(in.Folders, h.backyardRows()...)
	}
	// 宛先がブックそのものか、ブックに入っていないページなら、同じフォルダに直に入っている隣のエントリの行も
	// （名前の重なりを確かめるため。隣のブック・フォルダの中の行は渡さない）
	near := h.neighborRows(append(slices.Clone(named), entries...), needed)
	in.Pages = append(in.Pages, near.pages...)
	in.Folders = append(in.Folders, near.folders...)
	in.MetaPages, in.MetaFolders = near.metaPages, near.metaFolders
	for _, id := range books {
		maps.Copy(in.Annotations, h.annotationsIn(id))
	}
	for _, id := range entries {
		pages := []string{id}
		if binder, ok := h.folders[id]; ok {
			pages = binder.contained() // バインダ背景のページのアノテーションも渡す
		}
		for _, page := range pages {
			if list, ok := h.annotations[page]; ok {
				in.Annotations[page] = list
			}
		}
	}
	return nil
}

// namesInputs は、書庫から名前だけを読むアクションだけのバルクに、エンジンへ渡す書庫を in に入れる（h.mu を持って呼ぶ）: 全部のブックと、ブックに入っていないページとバインダの全部の、
// 名前を見るためだけの行（metaRowsOf。ゴミ箱の中の物も）と、書庫ホーム・ゴミ箱・フォルダ・バックヤードの全部の行。ページの中身とアノテーションは渡さない
func (h *Hub) namesInputs(in *engine.Input) {
	order := slices.DeleteFunc(slices.Clone(h.order), h.inUnreadable)
	in.MetaPages, in.MetaFolders = h.metaRowsOf(append(order, h.entriesNotInBooks()...))
	in.Folders = append(h.openRows(), h.backyardRows()...)
}

// metaRowsOf は、ブック・バインダ・ページ ids の、名前を見るためだけの行（rowsOf と同じ行の、ページをページメタだけの行にした物）。
// ブックごと読めないブックは、渡さない（本物の行で渡しても、エンジンが書庫の表から外す。h.mu を持って呼ぶ）
func (h *Hub) metaRowsOf(ids []string) (pages, folders []json.RawMessage) {
	shown := slices.DeleteFunc(slices.Clone(ids), func(id string) bool { return h.bookWarnings[id].Unreadable })
	return h.rowsOfWith(shown, h.pageMeta)
}

// addNeededInputs は、エンジンが needs-rows で答えた物 ids（ブックか、参照エントリの指す先）の行を in に足す（指す先は referredEntry で決めた物）。
// 1 つも足せなければ偽（h.mu を持って呼ぶ）
func (h *Hub) addNeededInputs(in *engine.Input, ids []string) bool {
	books := []string{}
	entries := []string{}
	for _, id := range ids {
		e, isBook := id, h.hasBook(id)
		if !isBook {
			e, isBook = h.referredEntry(id)
		}
		switch {
		case e == "" || h.inUnreadable(e):
		case isBook:
			books = append(books, e)
		default:
			entries = append(entries, e)
		}
	}
	if len(books) == 0 && len(entries) == 0 {
		return false
	}
	h.addBookInputs(in, books)
	h.addEntryInputs(in, entries)
	return true
}

// addEntryInputs は、エンジンに渡す in に、ブックに入っていないエントリ entries の行（バインダなら中のページも）を足す（h.mu を持って呼ぶ）
func (h *Hub) addEntryInputs(in *engine.Input, entries []string) {
	pages, folders := h.rowsOf(entries)
	in.Pages = append(in.Pages, pages...)
	in.Folders = append(in.Folders, folders...)
	for _, id := range entries {
		dropMetaRows(in, append(h.rowsUnder(id), id))
	}
}

// dropMetaRows は、in の名前を見るためだけの行から、id が ids の物を外す（その物の本物の行を渡すとき）
func dropMetaRows(in *engine.Input, ids []string) {
	drop := func(rows []json.RawMessage) []json.RawMessage {
		return slices.DeleteFunc(rows, func(r json.RawMessage) bool {
			var head struct {
				ID string `json:"id"`
			}
			return json.Unmarshal(r, &head) == nil && slices.Contains(ids, head.ID)
		})
	}
	in.MetaPages, in.MetaFolders = drop(in.MetaPages), drop(in.MetaFolders)
}

// addBookInputs は、エンジンに渡す in に、ブック books の行（中の物も）とそのページのアノテーションを足す（h.mu を持って呼ぶ）
func (h *Hub) addBookInputs(in *engine.Input, books []string) {
	for _, id := range books {
		if !h.hasBook(id) || h.inUnreadable(id) {
			continue
		}
		pages, folders := h.rowsOf([]string{id})
		in.Pages = append(in.Pages, pages...)
		in.Folders = append(in.Folders, folders...)
		dropMetaRows(in, h.rowsUnder(id)) // 隣のブックとして名前を見るためだけに渡していたなら、その行は本物の行に替える
		maps.Copy(in.Annotations, h.annotationsIn(id))
	}
}
