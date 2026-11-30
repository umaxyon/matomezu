package engine

import (
	"encoding/json"
	"fmt"
)

// BookWarning は warning のあるブック: ブックの id・warning の番号・warning の 1 行と、ブックごと読めないか（エンジンが決める。
// ブックごと読めない W005 形に合わない・W006 決まりを守らない・読めないページを持つ W027〜W029、読めるが機能台帳に無い物を持つ W007 など。1 冊に 1 つ）
type BookWarning struct {
	Book       string `json:"book"`
	Code       string `json:"code"`
	Warning    string `json:"warning"`
	Unreadable bool   `json:"unreadable"`
	// warning の文に埋める値（book・title と、読めないページを持つなら page など。画面に warning の形で渡す）
	Params map[string]string `json:"params"`
}

// CheckBooks は、置き場所から読んだままのページの行 pages とフォルダの行 folders から組んだブック（folders のうちブックの物）を今の機能台帳で確かめ、
// warning のあるものを返す（データには手を付けない）。行には Perform と同じ行の鍵を付けて渡すので、エンジンは前に受けた同じ行から組んだブックを確かめ直さない
func (e *Engine) CheckBooks(pages, folders []json.RawMessage) (out []BookWarning, err error) {
	rows := struct {
		Pages      []json.RawMessage `json:"pages"`
		Folders    []json.RawMessage `json:"folders"`
		PageKeys   []string          `json:"pageKeys"`
		FolderKeys []string          `json:"folderKeys"`
	}{append([]json.RawMessage{}, pages...), append([]json.RawMessage{}, folders...), rowKeys(pages), rowKeys(folders)}
	b, err := json.Marshal(rows)
	if err != nil {
		return nil, err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("engine: %v", r)
		}
	}()
	err = json.Unmarshal([]byte(e.check(string(b))), &out)
	return out, err
}

// CheckOutsidePages はブックの外のページを今の機能台帳で確かめ、読めるが機能台帳に無い物を持つページの id → warning（W007）の 1 行を返す（データには手を付けない）
func (e *Engine) CheckOutsidePages(pages []json.RawMessage) (out map[string]string, err error) {
	err = e.checked(pages, func(s string) string { return e.checkOutside(s) }, &out)
	return out, err
}

// checked は、本文の並び bodies をエンジンの確かめ check に渡し、答えを out に読む
func (e *Engine) checked(bodies []json.RawMessage, check func(string) string, out any) (err error) {
	b, err := json.Marshal(bodies)
	if err != nil {
		return err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("engine: %v", r)
		}
	}()
	return json.Unmarshal([]byte(check(string(b))), out)
}

// CheckLibrary は、フォルダの行の全部（書庫ホーム・ゴミ箱・フォルダ・ブック・バインダ）とページの行の id の全部 pages が木の決まりを守るかを確かめ、破れていれば warning（W030）の 1 行を、守っていれば空の文字列を返す
// （データには手を付けない）
func (e *Engine) CheckLibrary(folders []json.RawMessage, pages []string) (line string, err error) {
	b, err := json.Marshal(folders)
	if err != nil {
		return "", err
	}
	// ページが 1 枚も無いときも、空の並びとして渡す（nil のままだと JSON の null になる）
	ids, err := json.Marshal(append([]string{}, pages...))
	if err != nil {
		return "", err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("engine: %v", r)
		}
	}()
	return e.checkTree(string(b), string(ids)), nil
}

// SystemFolderTitles は、今の機能台帳のシステムフォルダの定義の id → AI に見せる名前（英語）
func (e *Engine) SystemFolderTitles() (titles map[string]string, err error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("engine: %v", r)
		}
	}()
	err = json.Unmarshal([]byte(e.sysFolders()), &titles)
	return titles, err
}

// Moved は、読めない物のフォルダへ移した物 1 つ（id と、理由の warning の番号と、無いタイプ。タイプは W027 のときだけ）
type Moved struct {
	ID   string `json:"id"`
	Code string `json:"code"`
	Type string `json:"type,omitempty"`
}

// Numbered は、名前が重なって番号を付けた物 1 つ（id と、付けた名前）
type Numbered struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}

// Added は、書庫を整えて足したシステムフォルダ 1 つ: 行の id と印（定義の id）
type Added struct {
	ID           string `json:"id"`
	SystemFolder string `json:"systemFolder"`
}

// Settled は、書庫を整えた結果: 書く行の変わり（Pages・Folders）と、移した物・戻した物・消した物の id・足したシステムフォルダ・名前に番号を付けた物と、
// そのあとの warning W032 の 1 行（読めない物が無ければ空）。Broken なら、読めない物のフォルダの行が形に合わないか、足すシステムフォルダの id が振れず、何も書かない
type Settled struct {
	Broken   bool        `json:"broken,omitempty"`
	Pages    []RowChange `json:"pages,omitempty"`
	Folders  []RowChange `json:"folders,omitempty"`
	Moved    []Moved     `json:"moved,omitempty"`
	Returned []string    `json:"returned,omitempty"`
	Purged   []string    `json:"purged,omitempty"` // 戻す先のバックヤードに同じ workKey の物が在って、戻さずに完全に消した物
	Added    []Added     `json:"added,omitempty"`
	Numbered []Numbered  `json:"numbered,omitempty"`
	Warning  string      `json:"warning,omitempty"`
	// 完全に消えるページ・フォルダに結び付くレコード（対象の定義の boundEntry）を消す変わり。行の変わりと同じ書き込みで書く
	Records []RecordChange `json:"records,omitempty"`
}

// SettleLibrary は、置き場所の行の全部（pages・folders）で、書庫を今の機能台帳に合わせて整える行の変わり: 読めない物を読めない物のフォルダへ移し、読めるようになった物を在った所へ戻し、
// 足りないシステムフォルダを足して、名前の重なりに番号を付ける
// （名前は利用者の設定 settings の言語で比べる。移した時刻は now。core/unreadable.ts の settleLibrary）。
// src はレコードを引く口（バックヤードに戻す物の workKey が指すレコードが在るかを見る。nil なら見ない）
func (e *Engine) SettleLibrary(pages, folders []json.RawMessage, settings json.RawMessage, now string, src Source) (out Settled, err error) {
	p, err := json.Marshal(append([]json.RawMessage{}, pages...))
	if err != nil {
		return out, err
	}
	f, err := json.Marshal(append([]json.RawMessage{}, folders...))
	if err != nil {
		return out, err
	}
	if len(settings) == 0 {
		settings = json.RawMessage("{}")
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	e.source = src
	defer func() { e.source = nil }()
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("engine: %v", r)
		}
	}()
	err = json.Unmarshal([]byte(e.settle(string(p), string(f), string(settings), now)), &out)
	return out, err
}

// SettleFailed は、書庫を整えるのに失敗した訳 reason（"engine"・"broken"・"write"）の warning W033 の 1 行
func (e *Engine) SettleFailed(reason string) (line string, err error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("engine: %v", r)
		}
	}()
	return e.settleFail(reason), nil
}

// MovedIfOff は、利用者の設定 settings で無効の追加プラグインに加えて ids も無効にしたら、読めない物のフォルダへ移る物（移す順。書かない）。
// 今の組は替えずに別に組み、SettleLibrary と同じ決め方で決める。broken なら、読めない物のフォルダの行が形に合わない（何も移らない）
func (e *Engine) MovedIfOff(ids []string, pages, folders []json.RawMessage, settings json.RawMessage, now string) (moved []MovedUnit, broken bool, err error) {
	if ids == nil {
		ids = []string{}
	}
	i, err := json.Marshal(ids)
	if err != nil {
		return nil, false, err
	}
	p, err := json.Marshal(append([]json.RawMessage{}, pages...))
	if err != nil {
		return nil, false, err
	}
	f, err := json.Marshal(append([]json.RawMessage{}, folders...))
	if err != nil {
		return nil, false, err
	}
	if len(settings) == 0 {
		settings = json.RawMessage("{}")
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("engine: %v", r)
		}
	}()
	var got struct {
		Broken bool        `json:"broken"`
		Moved  []MovedUnit `json:"moved"`
	}
	if err = json.Unmarshal([]byte(e.movedIfOff(string(i), string(p), string(f), string(settings), now)), &got); err != nil {
		return nil, false, err
	}
	return got.Moved, got.Broken, nil
}

// PluginProblems は、プラグインごとの問題（設定の追加プラグインの行に出す物）: 読めない物のフォルダの直下の物のうち、そのプラグインの定義のせいで読めない物の数と、
// 定義の warning のあるプラグインの id。pages・folders は置き場所の行の全部
func (e *Engine) PluginProblems(pages, folders []json.RawMessage) (out PluginProblems, err error) {
	p, err := json.Marshal(append([]json.RawMessage{}, pages...))
	if err != nil {
		return out, err
	}
	f, err := json.Marshal(append([]json.RawMessage{}, folders...))
	if err != nil {
		return out, err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("engine: %v", r)
		}
	}()
	err = json.Unmarshal([]byte(e.problems(string(p), string(f))), &out)
	return out, err
}

// PluginProblems は、エンジンが答えるプラグインごとの問題（Engine.PluginProblems）
type PluginProblems struct {
	Unreadable []UnreadableOwned `json:"unreadable"`
	Warned     []string          `json:"warned"`
}

// UnreadableOwned は、プラグイン Plugin の定義のせいで読めない、読めない物のフォルダの直下の物の数 Count（Pages は全部がページか）
type UnreadableOwned struct {
	Plugin string `json:"plugin"`
	Count  int    `json:"count"`
	Pages  bool   `json:"pages"`
}

// MovedUnit は、読めない物のフォルダへ移る物 1 つ: エントリの種類と id、在った所 Holder（それを並びに持つフォルダの id）、訳の番号、無いタイプ（W027 のとき）
type MovedUnit struct {
	ID     string `json:"id"`
	Kind   string `json:"kind"`
	Holder string `json:"holder"`
	Code   string `json:"code"`
	Type   string `json:"type,omitempty"`
}

// PurgedRows は、読めない物のフォルダの直下の物 id を完全に消す行の変わり（その中の物の行も。ほかのフォルダも持つ行は消さない）と、そのあとの warning W032 の 1 行。
// 直下に無ければ found が false（core/unreadable.ts の purgedRows）
// src はレコードを引く口（消えるエントリに結び付くレコードを引く。nil なら引かない）
func (e *Engine) PurgedRows(pages, folders []json.RawMessage, id string, src Source) (out Settled, found bool, err error) {
	p, err := json.Marshal(append([]json.RawMessage{}, pages...))
	if err != nil {
		return out, false, err
	}
	f, err := json.Marshal(append([]json.RawMessage{}, folders...))
	if err != nil {
		return out, false, err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	e.source = src
	defer func() { e.source = nil }()
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("engine: %v", r)
		}
	}()
	var got struct {
		Settled
		None bool `json:"none"`
	}
	if err = json.Unmarshal([]byte(e.purge(string(p), string(f), id)), &got); err != nil {
		return out, false, err
	}
	return got.Settled, !got.None, nil
}

// AssetsInUse は、ページの行の全部 pages が指すアセットの id（Ids）と、全部のページで答えられたか（Sure。答えられないページがあれば false で、消してはいけない）
type AssetsInUse struct {
	IDs  []string `json:"ids"`
	Sure bool     `json:"sure"`
}

// PageUsers は、頼んだページの id → それを使っている見える所のページの id の並び（Users。使われていないページは載せない）と、全部のページで答えられたか（Sure）
type PageUsers struct {
	Users map[string][]string `json:"users"`
	Sure  bool                `json:"sure"`
}

// PageUsers は、書庫の行の全部 pages・folders から、ページ targets のそれぞれを使っているページ（スクラップで指しているページ。core/page-users.ts）
func (e *Engine) PageUsers(pages, folders []json.RawMessage, targets []string) (out PageUsers, err error) {
	f, err := json.Marshal(folders)
	if err != nil {
		return out, err
	}
	t, err := json.Marshal(targets)
	if err != nil {
		return out, err
	}
	err = e.checked(pages, func(p string) string { return e.pageUsers(p, string(f), string(t)) }, &out)
	return out, err
}

// AssetPages は、ページの行の全部 pages のうち、アセット asset を指すページの id（並びの順。core/assets.ts の pagesUsingAsset）
func (e *Engine) AssetPages(pages []json.RawMessage, asset string) (ids []string, err error) {
	err = e.checked(pages, func(s string) string { return e.assetPages(s, asset) }, &ids)
	return ids, err
}

// AssetsInUse は、ページの行の全部 pages が指すアセット（ページのタイプが答える。core/assets.ts）
func (e *Engine) AssetsInUse(pages []json.RawMessage) (out AssetsInUse, err error) {
	err = e.checked(pages, func(s string) string { return e.assetsInUse(s) }, &out)
	return out, err
}
