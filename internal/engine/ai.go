package engine

import (
	"encoding/json"
	"fmt"
)

// AIPlaced は、ブックのページの id ごとの、形の描いた位置と大きさ（{id, x, y, w, h} の並び。紙の上の左上から）を返す。
// プレゼンテーションが答えないブック・読めないブックなら null（JSON の null）
func (e *Engine) AIPlaced(book json.RawMessage) (out json.RawMessage, err error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("engine: %v", r)
		}
	}()
	return json.RawMessage(e.placed(string(book))), nil
}

// AIPagePlaced は、ページ 1 枚（ブックの中のページでも、ブックの外のページでも）の、形の描いた位置と大きさ（{id, x, y, w, h} の並び。紙の上の左上から）を返す。
// プレゼンテーションが答えないページ・読めないページなら null（JSON の null）
func (e *Engine) AIPagePlaced(page json.RawMessage) (out json.RawMessage, err error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("engine: %v", r)
		}
	}()
	return json.RawMessage(e.pagePlaced(string(page))), nil
}

// AIPage は、AI に見せるページ（read_page の page）を返す。背景を持つタイプのページは、背景の形（slide）の図形の情報を見せず、背景の文字だけを background に入れる。
// ほかのページと、読めないページは、渡したまま返す
func (e *Engine) AIPage(page json.RawMessage) (out json.RawMessage, err error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("engine: %v", r)
		}
	}()
	return json.RawMessage(e.aiPage(string(page))), nil
}

// WarningLines は、窓が見つけて送ってきた warning（{code, plugin, params} の並び）を、warning の表の 1 行ずつにする。
// 表に無い番号・形の合わないものは捨てる（窓が作った文は使わない）
func (e *Engine) WarningLines(warnings json.RawMessage) (out []string, err error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("engine: %v", r)
		}
	}()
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
	e.mu.Lock()
	defer e.mu.Unlock()
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("engine: %v", r)
		}
	}()
	return json.RawMessage(e.settings(string(settings))), nil
}

// VisitorSettings は、ビジターの窓に渡す設定: 残した設定 settings のうち、ビジターの窓に値を渡す項目（定義が名乗る）の値だけ（項目の id → 値）
func (e *Engine) VisitorSettings(settings json.RawMessage) (out json.RawMessage, err error) {
	if len(settings) == 0 || string(settings) == "null" {
		settings = json.RawMessage("{}")
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("engine: %v", r)
		}
	}()
	return json.RawMessage(e.visitorSet(string(settings))), nil
}

// VisitorShown は、常駐がビジターの窓に渡す前に削るのに使う物
type VisitorShown struct {
	Hidden      []string `json:"hidden"`      // ビジターの窓に見せない書庫の id（中を見せると名乗らないバックヤードの行と、そこからゴミ箱か読めない物のフォルダへ移った物）
	Annotations []string `json:"annotations"` // 見せるアノテーションの種類の id
}

// VisitorShown は、一番上のフォルダの行 rows（バックヤード・ゴミ箱・読めない物のフォルダ）と今の機能台帳から決めた、ビジターの窓に渡す前に削るのに使う物
func (e *Engine) VisitorShown(rows []json.RawMessage) (shown VisitorShown, err error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("engine: %v", r)
		}
	}()
	in, err := json.Marshal(rows)
	if err != nil {
		return shown, err
	}
	err = json.Unmarshal([]byte(e.visitorShown(string(in))), &shown)
	return shown, err
}

// AIPageOutline は、AI の read_page の目次（outline）: AI に見せるページ（AIPage。背景は名前だけ）の items を、物ごとの id・item・size（JSON にしたときの文字数）にした物（ほかの項目はそのまま。ページの形は core が読む）
func (e *Engine) AIPageOutline(page json.RawMessage) (out json.RawMessage, err error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("engine: %v", r)
		}
	}()
	return json.RawMessage(e.pageOutline(string(page))), nil
}

// AIItem は、ページ（JSON）の中の、どの深さの形も、つなぐものも、id で探した物（item）と、その物と子の形の id の全部（ids）。無ければ found が偽（core の探し方で探す）
func (e *Engine) AIItem(page json.RawMessage, id string) (item json.RawMessage, ids []string, found bool, err error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("engine: %v", r)
		}
	}()
	var got *struct {
		Item json.RawMessage `json:"item"`
		IDs  []string        `json:"ids"`
	}
	if err := json.Unmarshal([]byte(e.item(string(page), id)), &got); err != nil {
		return nil, nil, false, err
	}
	if got == nil {
		return nil, nil, false, nil
	}
	return got.Item, got.IDs, true, nil
}
