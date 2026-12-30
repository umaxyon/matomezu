package server

// 読んだプロジェクトアーカイブの、中身だけで決まる確かめ（今の定義の形か・中身がそろっているか）。h.mu を持たずに、少しずつエンジンに渡して行う。
// 今の物とのぶつかりと、書く物の組み立ては archive_import.go が、この結果から h.mu の中で行う

import (
	"bytes"
	"encoding/json"
	"slices"

	"github.com/umaxyon/matomezu/internal/engine"
)

// stagedArchive は、読んで確かめたアーカイブ。レコードとページとフォルダの本文は、今の版に移し替えて直した後の物。エンジンには、本文を engine.Staged で引かせる
type stagedArchive struct {
	*archived
	root      engine.WorkKey
	before    json.RawMessage       // 元のレコードの、利用者が直す前の本文
	checked   []engine.StagedRecord // body.Records と同じ順の、索引キーの値と探す文字など（本文は body.Records に移す）
	bySubject map[string][]int      // 種類 → body.Records の何番目か
	byKey     map[string]int        // 種類と id（ArchiveRecord.key）→ body.Records の何番目か
	byValue   map[stagedValue][]int // 索引キーの値 → body.Records の何番目か
	found     engine.StagedFound
	assembled int64          // 確かめた機能台帳（engine.Assemblies）
	leftOut   *leftOutImages // 抜く画像（無ければ nil）
}

// leftOutImages は、この常駐が受けないので抜いて入れる画像: 枚数と、それを指すレコードかページのあるブックの題名（重ねない）。
// 同じ画像がもう置いてあれば、抜いても見えるので数えない
type leftOutImages struct {
	Count  int      `json:"count"`
	Places []string `json:"places"`
}

// stagedValue は、種類 subject の索引キー key の値 value（文字か数）
type stagedValue struct {
	subject, key string
	value        any
}

// key は、レコードを見分ける文字（種類と改行と id）
func (r ArchiveRecord) key() string { return r.Subject + "\n" + r.ID }

func (s *stagedArchive) Record(subject, id string) (json.RawMessage, bool) {
	i, ok := s.byKey[ArchiveRecord{Subject: subject, ID: id}.key()]
	if !ok {
		return nil, false
	}
	return s.body.Records[i].Body, true
}

func (s *stagedArchive) Has(subject, id string) bool {
	_, ok := s.byKey[ArchiveRecord{Subject: subject, ID: id}.key()]
	return ok
}

// Find は、索引キーの値が同じ物（同じと比べる条件の 1 つ目。無ければ種類の全部）
func (s *stagedArchive) Find(subject string, where json.RawMessage) map[string]json.RawMessage {
	out := map[string]json.RawMessage{}
	var conds []sourceCond
	if json.Unmarshal(where, &conds) != nil {
		return out
	}
	at := s.bySubject[subject]
	if i := slices.IndexFunc(conds, func(c sourceCond) bool { return c.Eq != nil }); i >= 0 {
		at = s.byValue[stagedValue{subject, conds[i].Key, conds[i].Eq}]
	}
	for _, i := range at {
		out[s.body.Records[i].ID] = s.body.Records[i].Body
	}
	return out
}

// stageArchive は、読んだアーカイブ a を、元のレコードのフィールドを edits で直して確かめる
func (h *Hub) stageArchive(a *archived, edits map[string]string, steps *archiveSteps) (*stagedArchive, error) {
	s := &stagedArchive{
		archived: a, root: a.manifest.Root, assembled: h.engine.Assemblies(),
		bySubject: map[string][]int{}, byKey: map[string]int{}, byValue: map[stagedValue][]int{},
		found: engine.StagedFound{Misfits: map[string]int{}, MissingPlugins: []string{}},
	}
	size := 0
	for i, r := range a.body.Records {
		s.byKey[r.key()] = i
		s.bySubject[r.Subject] = append(s.bySubject[r.Subject], i)
		size += len(r.Body)
	}
	for _, p := range a.body.Pages {
		size += len(p.Body)
	}
	done := steps.adder(workCheck, int64(size))
	if err := s.checkRecords(h.engine, edits, done); err != nil {
		return nil, err
	}
	if err := s.checkPages(h.engine, done); err != nil {
		return nil, err
	}
	found, err := h.engine.ArchiveStagedScope(s.forEngine(), s)
	if err != nil {
		return nil, err
	}
	s.found.Add(found)
	if s.leftOut, err = h.leftOutOf(s); err != nil {
		return nil, err
	}
	return s, steps.at(workScope, 1)
}

// leftOutOf は、確かめたアーカイブ s の抜く画像（無ければ nil）
func (h *Hub) leftOutOf(s *stagedArchive) (*leftOutImages, error) {
	var gone []string
	for _, id := range s.notTaken {
		here, err := h.store.Asset(id)
		if err != nil {
			return nil, err
		}
		if here == nil {
			gone = append(gone, id)
		}
	}
	if len(gone) == 0 {
		return nil, nil
	}
	// 指すかは種類とタイプが答える。本文に id の文字が無い物は聞かない
	written := func(body json.RawMessage) bool {
		return slices.ContainsFunc(gone, func(id string) bool { return bytes.Contains(body, []byte(id)) })
	}
	var records, pages, folders []engine.StagedRow
	for _, r := range s.body.Records {
		if written(r.Body) {
			records = append(records, engine.StagedRow(r))
		}
	}
	for _, p := range s.body.Pages {
		if written(p.Body) {
			pages = append(pages, engine.StagedRow{ID: p.ID, Body: p.Body})
		}
	}
	for _, f := range s.body.Folders {
		folders = append(folders, engine.StagedRow{ID: f.ID, Body: f.Body})
	}
	out := &leftOutImages{Count: len(gone), Places: []string{}}
	for _, part := range engine.PartsBySize(len(records), func(i int) int { return len(records[i].Body) }) {
		titles, err := h.engine.ArchiveBooksUsing(gone, s.body.Books, folders, records[part[0]:part[1]], nil)
		if err != nil {
			return nil, err
		}
		out.add(titles)
	}
	for _, part := range engine.PartsBySize(len(pages), func(i int) int { return len(pages[i].Body) }) {
		titles, err := h.engine.ArchiveBooksUsing(gone, s.body.Books, folders, nil, pages[part[0]:part[1]])
		if err != nil {
			return nil, err
		}
		out.add(titles)
	}
	return out, nil
}

// add は、まだ無い題名を足す
func (l *leftOutImages) add(titles []string) {
	for _, title := range titles {
		if !slices.Contains(l.Places, title) {
			l.Places = append(l.Places, title)
		}
	}
}

// checkRecords は、レコードを少しずつ確かめて、本文を今の版の物にする
func (s *stagedArchive) checkRecords(e *engine.Engine, edits map[string]string, done func(n int) error) error {
	records := s.body.Records
	s.checked = make([]engine.StagedRecord, 0, len(records))
	for _, part := range engine.PartsBySize(len(records), func(i int) int { return len(records[i].Body) }) {
		rows, size := make([]engine.StagedRow, 0, part[1]-part[0]), 0
		for _, r := range records[part[0]:part[1]] {
			rows = append(rows, engine.StagedRow(r))
			size += len(r.Body)
		}
		got, found, err := e.ArchiveStagedRecords(s.root, edits, rows, s)
		if err != nil {
			return err
		}
		s.found.Add(found)
		for i, r := range got {
			at := part[0] + i
			records[at].Body, records[at].DefVersion = r.Record, 0
			for key, value := range r.Keys {
				k := stagedValue{records[at].Subject, key, value}
				s.byValue[k] = append(s.byValue[k], at)
			}
			if len(r.Before) > 0 {
				s.before = r.Before
			}
			r.Record, r.Before = nil, nil
			s.checked = append(s.checked, r)
		}
		if err := done(size); err != nil {
			return err
		}
	}
	return nil
}

// checkPages は、ページを、それを入れているブックごとに少しずつ確かめて、ページとフォルダの本文をエンジンの書き方にする
// （常駐は、行を画面と同じ書き方で持つ。zip の書き方のままだと、中身が同じでも、次の書き込みで変わった物に見える）
func (s *stagedArchive) checkPages(e *engine.Engine, done func(n int) error) error {
	folders := make([]engine.StagedRow, 0, len(s.body.Folders))
	folderAt := map[string]int{}
	for i, f := range s.body.Folders {
		folderAt[f.ID] = i
		folders = append(folders, engine.StagedRow{ID: f.ID, Body: f.Body})
	}
	books, found, err := e.ArchiveStagedBooks(s.body.Books, folders)
	if err != nil {
		return err
	}
	for i, body := range books.Folders {
		s.body.Folders[i].Body = body
	}
	s.found.Add(found)
	// ブック 1 冊か、books.Rows のどのブックにも入っていないページ 1 枚の、ページとフォルダ（何番目か）
	type group struct{ pages, folders []int }
	pageAt := map[string]int{}
	for i, p := range s.body.Pages {
		pageAt[p.ID] = i
	}
	groups := make([]group, 0, len(books.Rows))
	grouped := map[int]bool{}
	for _, b := range books.Rows {
		var g group
		for _, id := range b.Pages {
			if at, ok := pageAt[id]; ok && !grouped[at] {
				grouped[at] = true
				g.pages = append(g.pages, at)
			}
		}
		for _, id := range b.Folders {
			if at, ok := folderAt[id]; ok {
				g.folders = append(g.folders, at)
			}
		}
		groups = append(groups, g)
	}
	for at := range s.body.Pages {
		if !grouped[at] {
			groups = append(groups, group{pages: []int{at}})
		}
	}
	size := func(i int) int {
		n := 0
		for _, at := range groups[i].pages {
			n += len(s.body.Pages[at].Body)
		}
		for _, at := range groups[i].folders {
			n += len(s.body.Folders[at].Body)
		}
		return n
	}
	for _, part := range engine.PartsBySize(len(groups), size) {
		var at []int
		var pages []engine.StagedRow
		var rows []json.RawMessage
		passed := 0
		for _, g := range groups[part[0]:part[1]] {
			for _, i := range g.pages {
				at = append(at, i)
				pages = append(pages, engine.StagedRow{ID: s.body.Pages[i].ID, Body: s.body.Pages[i].Body})
				passed += len(s.body.Pages[i].Body)
			}
			for _, i := range g.folders {
				rows = append(rows, s.body.Folders[i].Body)
			}
		}
		bodies, found, err := e.ArchiveStagedPages(pages, rows)
		if err != nil {
			return err
		}
		s.found.Add(found)
		for i, body := range bodies {
			s.body.Pages[at[i]].Body = body
		}
		if err := done(passed); err != nil {
			return err
		}
	}
	return nil
}

// forEngine は、エンジンに渡す形（本文は、フォルダと元のレコードの直す前の物だけ）
func (s *stagedArchive) forEngine() engine.StagedArchive {
	out := engine.StagedArchive{
		Root: s.root, RootBefore: s.before, Books: append([]engine.ArchiveBook{}, s.body.Books...), Assets: len(s.body.Assets),
		Records: make([]engine.WorkKey, 0, len(s.body.Records)), Outside: []engine.WorkKey{},
		Pages: make([]string, 0, len(s.body.Pages)), Folders: make([]engine.StagedRow, 0, len(s.body.Folders)),
		Counters: make([]string, 0, len(s.body.Counters)),
	}
	for i, r := range s.body.Records {
		key := engine.WorkKey{Subject: r.Subject, ID: r.ID}
		out.Records = append(out.Records, key)
		if s.checked[i].Outside {
			out.Outside = append(out.Outside, key)
		}
	}
	for _, p := range s.body.Pages {
		out.Pages = append(out.Pages, p.ID)
	}
	for _, f := range s.body.Folders {
		out.Folders = append(out.Folders, engine.StagedRow{ID: f.ID, Body: f.Body})
	}
	for _, c := range s.body.Counters {
		out.Counters = append(out.Counters, c.Scope)
	}
	return out
}
