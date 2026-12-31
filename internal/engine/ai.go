package engine

import (
	"encoding/json"
)

// AIPlaced は、ブックのページの id ごとの、形の描いた位置と大きさ（{id, x, y, w, h} の並び。紙の上の左上から）を返す。
// プレゼンテーションが答えないブック・読めないブックなら null（JSON の null）
func (e *Engine) AIPlaced(book json.RawMessage) (out json.RawMessage, err error) {
	defer e.lockTimed(&err)()
	return json.RawMessage(e.placed(string(book))), nil
}

// AIPageLook は、ページ 1 枚（ブックの中のページでも、ブックの外のページでも）の、AI に見せる描いた結果を返す（read_page の答えに足す項目の JSON のオブジェクト。
// 形の描いた位置と大きさ placed、文字が全部は出ない物 truncated、語の途中で折り返した所 brokenWords、重なった物 overlaps、描いた色 colors。形はエンジンが決め、ホストはそのまま足す）。part が PartBackground なら、背景の形の分（placed と truncated と brokenWords）。
// settings は利用者の設定（文字の色の上書きを読む）。at はページの在る所（形が描くのに使うほかのページを at.Src から引く）。ids が nil でなければ、その id の物だけにする（read_page で物を指したとき）
func (e *Engine) AIPageLook(page, settings json.RawMessage, ids []string, at PageWhere, part PagePart) (out json.RawMessage, err error) {
	defer e.lockTimed(&err)()
	within := ""
	if ids != nil {
		b, _ := json.Marshal(ids)
		within = string(b)
	}
	shown, err := e.withWhere(at, func(string) string { return e.pageLook(string(page), string(settings), within, string(part)) })
	return json.RawMessage(shown), err
}

// PagePart は、AI に読ませるページの部分
type PagePart string

const (
	PartPage       PagePart = "page"       // ページそのもの（read_page。バインダ背景のページも）
	PartBackground PagePart = "background" // ページの背景の形だけ（read_background でページを指したとき）。背景を持たないタイプのページは無い物として答える
)

// PageWhere は、AI に見せるページの在る所: ページを持つブックの id（ブックの外のページなら空）と、そのブックが直に在るバックヤードの行（無ければ空）と、レコードを引く口。
// バックヤードに直に在るブックのページの、ビューが描く物（drawn。リリースノートの行など）を、エンジンがバックヤードの行の workKey とレコードから引くのに使う
type PageWhere struct {
	Book      string
	Backyards []json.RawMessage
	Src       Source
}

// withWhere は、在る所 at の読み口を置き、バックヤードの行を JSON にして f を呼ぶ（e.mu を持って呼ぶ）
func (e *Engine) withWhere(at PageWhere, f func(backyards string) string) (string, error) {
	rows, err := json.Marshal(append([]json.RawMessage{}, at.Backyards...))
	if err != nil {
		return "", err
	}
	e.source = at.Src
	defer func() { e.source = nil }()
	return f(string(rows)), nil
}

// AIPage は、AI に見せるページ（read_page の page）を返す。背景を持つタイプのページは、背景の形（slide）の図形の情報を見せず、背景の文字だけを background に入れる。
// 在る所 at のブックがバックヤードに直に在り、タイプがビューの描く物を答えれば、それを drawn に置く。ほかのページと、読めないページは、渡したまま返す。
// part が PartBackground なら、背景の形だけのページ（id・タイプ・題・紙と slide）。背景を持たないタイプのページと、読めないページは null
func (e *Engine) AIPage(page json.RawMessage, at PageWhere, part PagePart) (out json.RawMessage, err error) {
	defer e.lockTimed(&err)()
	shown, err := e.withWhere(at, func(backyards string) string { return e.aiPage(string(page), at.Book, backyards, string(part)) })
	return json.RawMessage(shown), err
}

// AIBinderBackground は、AI に見せるバインダ背景のページ page（read_book のバインダの background）: id と、形の数（shapes）と、形が持つ名前（texts）だけ。読めないページは null
func (e *Engine) AIBinderBackground(page json.RawMessage) (out json.RawMessage, err error) {
	defer e.lockTimed(&err)()
	return json.RawMessage(e.aiBinderBg(string(page))), nil
}

// AIBackgroundIDs は、ページ page の背景の形の id（重ねの順）。背景を持たないタイプのページと、読めないページは ok が偽
func (e *Engine) AIBackgroundIDs(page json.RawMessage) (ids []string, ok bool, err error) {
	defer e.lockTimed(&err)()
	var got *[]string
	if err := json.Unmarshal([]byte(e.backgroundIDs(string(page))), &got); err != nil {
		return nil, false, err
	}
	if got == nil {
		return nil, false, nil
	}
	return *got, true, nil
}

// WarningLines は、窓が見つけて送ってきた warning（{code, plugin, params} の並び）を、warning の表の 1 行ずつにする。
// 表に無い番号・形の合わないものは捨てる（窓が作った文は使わない）
func (e *Engine) WarningLines(warnings json.RawMessage) (out []Warning, err error) {
	defer e.lock(&err)()
	if err := json.Unmarshal([]byte(e.lines(string(warnings))), &out); err != nil {
		return nil, err
	}
	return out, nil
}

// AISettings は AI が読む設定（MCP 公開ツールの read_settings）: 残した設定 settings から、利用者だけが変える項目と機能台帳に無い項目を除き、
// 値が無いか形に合わない項目は既定にしたもの（項目の id → 値）
func (e *Engine) AISettings(settings json.RawMessage) (out json.RawMessage, err error) {
	if len(settings) == 0 {
		settings = json.RawMessage("null")
	}
	defer e.lock(&err)()
	return json.RawMessage(e.settings(string(settings))), nil
}

// VisitorSettings は、ビジターの窓に渡す設定: 残した設定 settings のうち、ビジターの窓に値を渡す項目（定義が名乗る）の値だけ（項目の id → 値）
func (e *Engine) VisitorSettings(settings json.RawMessage) (out json.RawMessage, err error) {
	if len(settings) == 0 || string(settings) == "null" {
		settings = json.RawMessage("{}")
	}
	defer e.lock(&err)()
	return json.RawMessage(e.visitorSet(string(settings))), nil
}

// VisitorShown は、常駐がビジターの窓に渡す前に削るのに使う物
type VisitorShown struct {
	Hidden      []string `json:"hidden"`      // ビジターの窓に見せない書庫の id（中を見せると名乗らないバックヤードの行と、そこからゴミ箱か読めない物のフォルダへ移った物）
	Annotations []string `json:"annotations"` // 見せるアノテーションの種類の id
}

// VisitorShown は、一番上のフォルダの行 rows（バックヤード・ゴミ箱・読めない物のフォルダ）と今の機能台帳から決めた、ビジターの窓に渡す前に削るのに使う物
func (e *Engine) VisitorShown(rows []json.RawMessage) (shown VisitorShown, err error) {
	defer e.lockTimed(&err)()
	in, err := json.Marshal(rows)
	if err != nil {
		return shown, err
	}
	err = json.Unmarshal([]byte(e.visitorShown(string(in))), &shown)
	return shown, err
}

// AIPageOutline は、AI の read_page の目次（outline）: AI に見せるページ（AIPage。背景は名前だけ）の items を、物ごとの id・item・size（JSON にしたときの文字数）にした物（ほかの項目はそのまま。ページの形は core が読む）。
// ビューが描く物があれば、drawn をその目次にする。slide（形だけの並び）も目次にする。part が PartBackground なら、背景の形の目次（背景を持たないタイプのページは null）
func (e *Engine) AIPageOutline(page json.RawMessage, at PageWhere, part PagePart) (out json.RawMessage, err error) {
	defer e.lockTimed(&err)()
	shown, err := e.withWhere(at, func(backyards string) string { return e.pageOutline(string(page), at.Book, backyards, string(part)) })
	return json.RawMessage(shown), err
}

// AIItem は、ページ（JSON）の中の、どの深さの形も、つなぐものも、id で探した物（item）と、その物と子の形の id の全部（ids）。ビューが描く物の id なら、その 1 つ。無ければ found が偽（core の探し方で探す）。part が PartBackground なら、背景の形から探す
func (e *Engine) AIItem(page json.RawMessage, id string, at PageWhere, part PagePart) (item json.RawMessage, ids []string, found bool, err error) {
	defer e.lockTimed(&err)()
	var got *struct {
		Item json.RawMessage `json:"item"`
		IDs  []string        `json:"ids"`
	}
	answer, err := e.withWhere(at, func(backyards string) string { return e.item(string(page), id, at.Book, backyards, string(part)) })
	if err != nil {
		return nil, nil, false, err
	}
	if err := json.Unmarshal([]byte(answer), &got); err != nil {
		return nil, nil, false, err
	}
	if got == nil {
		return nil, nil, false, nil
	}
	return got.Item, got.IDs, true, nil
}
