package engine

// アーカイブの範囲: 元のレコードと、それを完全に消すと同じ書き込みで一緒に消える物（core/archive.ts の archiveScope）

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
)

// ErrNotArchived は、種類がアーカイブの元にならないこと（定義が archive を書いていない）
var ErrNotArchived = errors.New("an archive is not made of the records of this subject")

// ArchiveScope は、アーカイブに入る物の id: レコード（元のレコードが先）・バックヤードのブック（印・並びの workKey・ブックの id）・ブックの中のページとフォルダ（ブックそれ自身も Folders に入る）
type ArchiveScope struct {
	Records []WorkKey     `json:"records"`
	Books   []ArchiveBook `json:"books"`
	Pages   []string      `json:"pages"`
	Folders []string      `json:"folders"`
}

// ArchiveBook は、アーカイブに入るバックヤードのブック 1 つ（印 Backyard の並びの、WorkKey を持つブック Book）
type ArchiveBook struct {
	Backyard string  `json:"backyard"`
	WorkKey  WorkKey `json:"workKey"`
	Book     string  `json:"book"`
}

// ArchiveScope は、フォルダの行の全部 folders から、種類 subject の id のレコードのアーカイブの範囲を組む（src からレコードを引く）。元のレコードが無ければ found が false。種類がアーカイブの元にならなければ ErrNotArchived
func (e *Engine) ArchiveScope(folders []json.RawMessage, subject, id string, src Source) (out ArchiveScope, found bool, err error) {
	f, err := json.Marshal(append([]json.RawMessage{}, folders...))
	if err != nil {
		return out, false, err
	}
	defer e.lock(&err)()
	e.source = src
	defer func() { e.source = nil }()
	var got struct {
		ArchiveScope
		None        bool `json:"none"`
		NotArchived bool `json:"notArchived"`
	}
	if err = json.Unmarshal([]byte(e.archiveScope(string(f), subject, id)), &got); err != nil {
		return out, false, err
	}
	if got.NotArchived {
		return out, false, ErrNotArchived
	}
	return got.ArchiveScope, !got.None, nil
}

// Staged は、読んだアーカイブのレコードをエンジンが引く口: 確かめた 1 件・索引キーの条件 where（engine.js が渡す JSON の並び）に合うかもしれない物（id → 本文。絞るのはエンジン）・
// レコードがアーカイブに在るか
type Staged interface {
	Record(subject, id string) (json.RawMessage, bool)
	Find(subject string, where json.RawMessage) map[string]json.RawMessage
	Has(subject, id string) bool
}

// StagedRow は、読んだアーカイブのレコード 1 件か、ページかフォルダの行 1 つ（Subject と DefVersion はレコードだけ。DefVersion は書いた対象の定義の版で、版 1 は書かない）
type StagedRow struct {
	Subject    string          `json:"subject,omitempty"`
	ID         string          `json:"id"`
	Body       json.RawMessage `json:"body"`
	DefVersion int             `json:"defVersion,omitempty"`
}

// StagedFound は、アーカイブの中身だけで決まる確かめの結果: 今の定義に合わない物の種類 → 数と、定義が無い種類の、入っていないプラグインの id
type StagedFound struct {
	Misfits        map[string]int `json:"misfits"`
	MissingPlugins []string       `json:"missingPlugins"`
}

// Add は、別の一部の確かめの結果 more を足す
func (f *StagedFound) Add(more StagedFound) {
	if f.Misfits == nil {
		f.Misfits = map[string]int{}
	}
	for kind, n := range more.Misfits {
		f.Misfits[kind] += n
	}
	for _, id := range more.MissingPlugins {
		if !slices.Contains(f.MissingPlugins, id) {
			f.MissingPlugins = append(f.MissingPlugins, id)
		}
	}
}

// StagedRecord は、確かめたレコード 1 件: 今の版に移し替えて直した本文・索引キーの値・探す文字と、元のレコードの直す前の本文 Before、アーカイブに無いレコードを指すか Outside
type StagedRecord struct {
	Record  json.RawMessage `json:"record"`
	Keys    map[string]any  `json:"keys,omitempty"`
	Search  *SearchText     `json:"search,omitempty"`
	Before  json.RawMessage `json:"before,omitempty"`
	Outside bool            `json:"outside"`
}

// ArchiveStagedRecords は、読んだレコードの一部 rows を確かめる（core/archive-import.ts の stagedRecords。元のレコード root は edits で直す）。
// 返すのは rows と同じ順。呼ぶ側が、全部を何回かに分けて渡す（一度に渡すと、エンジンのメモリが本文の何倍も要る）
func (e *Engine) ArchiveStagedRecords(root WorkKey, edits map[string]string, rows []StagedRow, staged Staged) (out []StagedRecord, found StagedFound, err error) {
	if edits == nil {
		edits = map[string]string{}
	}
	var got struct {
		StagedFound
		Rows []StagedRecord `json:"rows"`
	}
	err = e.archiveCall(map[string]any{"root": root, "edits": edits, "rows": rows}, nil, staged, &e.stagedRecords, &got)
	if err == nil && len(got.Rows) != len(rows) {
		err = fmt.Errorf("engine: checked %d records of %d", len(got.Rows), len(rows))
	}
	return got.Rows, got.StagedFound, err
}

// ArchiveStagedPages は、読んだページの一部 pages と、それを入れているフォルダの行 folders（ブックごとに全部）を確かめる（core/archive-import.ts の stagedPages）。
// bodies は、pages の本文を engine.js の書き方にした物（同じ順）。呼ぶ側が、全部を何回かに分けて渡す
func (e *Engine) ArchiveStagedPages(pages []StagedRow, folders []json.RawMessage) (bodies []json.RawMessage, found StagedFound, err error) {
	var got struct {
		StagedFound
		Bodies []json.RawMessage `json:"bodies"`
	}
	in := map[string]any{"pages": append([]StagedRow{}, pages...), "folders": append([]json.RawMessage{}, folders...)}
	err = e.archiveCall(in, nil, nil, &e.stagedPages, &got)
	if err == nil && len(got.Bodies) != len(pages) {
		err = fmt.Errorf("engine: checked %d pages of %d", len(got.Bodies), len(pages))
	}
	return got.Bodies, got.StagedFound, err
}

// StagedBooks は、読んだアーカイブのブックごとの、中のページとフォルダ（ブックそれ自身も）の id（Rows。前のブックに在った物を持つブックの分は空）と、フォルダの本文を engine.js の書き方にした物（同じ順）
type StagedBooks struct {
	Rows []struct {
		Pages   []string `json:"pages"`
		Folders []string `json:"folders"`
	} `json:"rows"`
	Folders []json.RawMessage `json:"folders"`
}

// ArchiveStagedBooks は、読んだアーカイブのブック books の中の物を、フォルダの行の全部 folders から辿って確かめる（core/archive-import.ts の stagedBooks）
func (e *Engine) ArchiveStagedBooks(books []ArchiveBook, folders []StagedRow) (out StagedBooks, found StagedFound, err error) {
	var got struct {
		StagedFound
		StagedBooks
	}
	in := map[string]any{"books": append([]ArchiveBook{}, books...), "folders": append([]StagedRow{}, folders...)}
	err = e.archiveCall(in, nil, nil, &e.stagedBooks, &got)
	out = got.StagedBooks
	if err == nil && (len(out.Folders) != len(folders) || len(out.Rows) != len(books)) {
		err = fmt.Errorf("engine: checked %d folders of %d and %d books of %d", len(out.Folders), len(folders), len(out.Rows), len(books))
	}
	return out, got.StagedFound, err
}

// ArchiveBooksUsing は、読んで確かめたアーカイブのレコード records とページ pages のうち、アセット assets のどれかを指す物のあるブックの題名
// （books の順。core/archive-import.ts の booksUsingAssets）。呼ぶ側が、指しうる物だけを渡す
func (e *Engine) ArchiveBooksUsing(assets []string, books []ArchiveBook, folders, records, pages []StagedRow) (titles []string, err error) {
	in := map[string]any{
		"assets": assets, "books": append([]ArchiveBook{}, books...), "folders": append([]StagedRow{}, folders...),
		"records": append([]StagedRow{}, records...), "pages": append([]StagedRow{}, pages...),
	}
	err = e.archiveCall(in, nil, nil, &e.booksUsing, &titles)
	return titles, err
}

// StagedArchive は、読んで確かめたアーカイブ（core/archive-import.ts の StagedArchive。レコードの本文は Staged から引く）
type StagedArchive struct {
	Root       WorkKey         `json:"root"`
	RootBefore json.RawMessage `json:"rootBefore,omitempty"`
	Records    []WorkKey       `json:"records"`
	Outside    []WorkKey       `json:"outside"`
	Books      []ArchiveBook   `json:"books"`
	Pages      []string        `json:"pages"`
	Folders    []StagedRow     `json:"folders"`
	Counters   []string        `json:"counters"` // 番号の区切り（レコードの id）
	Assets     int             `json:"assets"`
}

// ArchiveStagedScope は、アーカイブ a の中身が、中身だけで組んだ元のレコードのアーカイブの範囲と同じかを確かめる（core/archive-import.ts の stagedScope）
func (e *Engine) ArchiveStagedScope(a StagedArchive, staged Staged) (found StagedFound, err error) {
	err = e.archiveCall(a, nil, staged, &e.stagedScope, &found)
	return found, err
}

// ArchiveImportInput は、インポートの下見と、書く物を組むのに渡す物: 今のフォルダの行の全部・確かめたアーカイブと、その結果・利用者が入れ替えると決めたか（下見では使わない）
type ArchiveImportInput struct {
	Folders []json.RawMessage `json:"folders"`
	Archive StagedArchive     `json:"archive"`
	Found   StagedFound       `json:"found"`
	Replace bool              `json:"replace"`
}

// ArchivePreview は、確かめたアーカイブを今の物（src から引く）で確かめた下見（core/archive-import.ts の形のまま）と、入れ替えるときの、今の元のレコードのアーカイブの範囲 now
func (e *Engine) ArchivePreview(in ArchiveImportInput, src Source, staged Staged) (preview json.RawMessage, now ArchiveScope, err error) {
	var got struct {
		Preview json.RawMessage `json:"preview"`
		Now     ArchiveScope    `json:"now"`
	}
	err = e.archiveCall(in, src, staged, &e.archivePreview, &got)
	return got.Preview, got.Now, err
}

// ArchiveImport は、インポートで書く物のうち、アーカイブの物をそのまま入れるのでない物（core/archive-import.ts の ImportWrites。レコードには索引キーの値と探す文字が付く）。
// Now は、入れ替えるときの、今の元のレコードのアーカイブの範囲
type ArchiveImport struct {
	Records   []RecordChange `json:"records"`
	GonePages []string       `json:"gonePages"`
	Folders   []RowChange    `json:"folders"`
	LeftOut   struct {
		Pages   []string `json:"pages"`
		Folders []string `json:"folders"`
	} `json:"leftOut"`
	Books []string     `json:"books"`
	Now   ArchiveScope `json:"now"`
}

// ArchiveImport は、下見と同じ物 in（と Replace）で、確かめたアーカイブを今の物に入れるのに書く物を組む（何も書かない）。
// 確かめ直して入れられなければ ok が false
func (e *Engine) ArchiveImport(in ArchiveImportInput, src Source, staged Staged) (out ArchiveImport, ok bool, err error) {
	var got struct {
		ArchiveImport
		NotImportable bool `json:"notImportable"`
	}
	err = e.archiveCall(in, src, staged, &e.archiveImport, &got)
	return got.ArchiveImport, err == nil && !got.NotImportable, err
}

// archiveCall は、engine.js の口 call を in（JSON にする）で呼び、答えを out に読む。その間だけ、今の物の口 src と、アーカイブの口 staged から引ける
func (e *Engine) archiveCall(in any, src Source, staged Staged, call *func(string) string, out any) (err error) {
	b, err := json.Marshal(in)
	if err != nil {
		return err
	}
	defer e.lock(&err)()
	e.source, e.staged = src, staged
	defer func() { e.source, e.staged = nil, nil }()
	return json.Unmarshal([]byte((*call)(string(b))), out)
}

// setStagedReads は、engine.js がアーカイブを確かめる間に使う口を vm に置く（確かめていない間は、何も無いと答える）
func (e *Engine) setStagedReads() error {
	for name, f := range map[string]any{
		"matomezuStagedRecord": func(subject, id string) string {
			if e.staged == nil {
				return ""
			}
			body, _ := e.staged.Record(subject, id)
			return string(body)
		},
		"matomezuStagedFind": func(subject, where string) string {
			if e.staged == nil {
				return ""
			}
			b, err := json.Marshal(e.staged.Find(subject, json.RawMessage(where)))
			if err != nil {
				return ""
			}
			return string(b)
		},
		"matomezuStagedHas": func(subject, id string) bool { return e.staged != nil && e.staged.Has(subject, id) },
	} {
		if err := e.vm.Set(name, f); err != nil {
			return err
		}
	}
	return nil
}
