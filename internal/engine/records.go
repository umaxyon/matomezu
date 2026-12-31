package engine

import (
	"cmp"
	"encoding/json"
	"maps"
	"slices"
)

// SearchText は、レコード 1 件の、横断検索に使う文字（題と本文。どちらも空でありうる）
type SearchText struct {
	Title string `json:"title"`
	Body  string `json:"body"`
}

// KeySpec は索引キー 1 つの宣言（名前と、値の型 text か number）、Kind はレコードの種類 1 つとその索引キーの宣言
type KeySpec struct {
	Name string `json:"name"`
	Type string `json:"type"`
}

type Kind struct {
	Subject string    `json:"subject"`
	Keys    []KeySpec `json:"keys"`
	Version int       `json:"version"` // 対象の定義の版
	Search  bool      `json:"search"`  // 横断検索できる種類か（searchTexts を書いた種類）
	AI      bool      `json:"ai"`      // AI に見せる種類か（read_records）
	Visitor bool      `json:"visitor"` // ビジターの窓に見せる種類か（書かない種類のレコードは、常駐がビジターの窓に渡さない）
	// 書庫のエントリに結び付く種類の、そのエントリの id を値に持つ索引キーの名前（結び付かない種類は空）
	BoundEntry string `json:"entryKey,omitempty"`
	// 後読みフィールドの宣言（heldLater。書かない種類には無い。窓が中身を持たないレコードからは、これを抜いて渡す）
	HeldLater  *HeldLater `json:"heldLater,omitempty"`
	PageCopies bool       `json:"pageCopies,omitempty"` // ページの写しを持つ種類か（種類を伝えたあとに、写しの中の物の定義の版を合わせる。MatchPageCopies）
	AIList     *AIList    `json:"aiList,omitempty"`     // 一覧の既定の並びと件数（索引キーで探す種類だけ）
	// 一覧の既定の目次に載せない物がある種類の、載せない物の説明（read_records の unlisted を受ける種類）と、載せない物を分ける索引キー（値がある物が載せない物）
	AIUnlisted    string `json:"aiUnlisted,omitempty"`
	AIUnlistedKey string `json:"aiUnlistedKey,omitempty"`
	// 索引キーで探す種類の、載せない物だけの一覧（unlisted: only）の並びと件数（無ければ AIList の物）
	AIUnlistedList *AIList `json:"aiUnlistedList,omitempty"`
}

// HeldLater は後読みフィールドの宣言: レコードの一番上のフィールドの名前と、このフィールドが在るレコードだけで抜く OnlyWith（空ならいつも）
type HeldLater struct {
	Fields   []string `json:"fields"`
	OnlyWith string   `json:"onlyWith,omitempty"`
}

// AIList は、AI に見せる一覧の既定の並び（索引キー Key の asc か desc）と件数
type AIList struct {
	Order struct {
		Key string `json:"key"`
		Dir string `json:"dir"`
	} `json:"order"`
	Limit int `json:"limit"`
}

// Kinds は、今の機能台帳のレコードの種類と、索引キーの宣言
func (e *Engine) Kinds() (kinds []Kind, err error) {
	defer e.lock(&err)()
	err = json.Unmarshal([]byte(e.kinds()), &kinds)
	return kinds, err
}

// AIRows は、AI に見せる種類 kind のレコードの並び records の、一覧の行（受けた順のまま。id・種類が添えるフィールド・題 brief）。AI に見せない種類なら ok が false。
// 題が引く指す先のレコードは src から引く（呼ぶ側が置き場所を止めておく）
func (e *Engine) AIRows(kind string, records []json.RawMessage, src Source) (rows []json.RawMessage, ok bool, err error) {
	b, err := json.Marshal(records)
	if err != nil {
		return nil, false, err
	}
	defer e.lock(&err)()
	e.source = src
	defer func() { e.source = nil }()
	out := e.aiRows(kind, string(b))
	if out == "null" {
		return nil, false, nil
	}
	err = json.Unmarshal([]byte(out), &rows)
	return rows, err == nil, err
}

// AIFulls は、種類 kind のレコード records の、read_records の全文（id・ids）で AI に返す中身（対象の定義の aiFull。受けた順のまま）。
// aiFull を書かない種類なら records をそのまま返す。src は aiFull が指す先を読む読み口
func (e *Engine) AIFulls(kind string, records []json.RawMessage, src Source) (fulls []json.RawMessage, err error) {
	if len(records) == 0 {
		return records, nil
	}
	b, err := json.Marshal(records)
	if err != nil {
		return nil, err
	}
	defer e.lock(&err)()
	e.source = src
	defer func() { e.source = nil }()
	out := e.aiFulls(kind, string(b))
	if out == "null" {
		return records, nil
	}
	err = json.Unmarshal([]byte(out), &fulls)
	return fulls, err
}

// KeysOf は、種類 subject のレコード records（id → レコード）の索引キーの値（id → 名前 → 値）
// レコードは、大きさで分けて渡す（recordsInParts）
func (e *Engine) KeysOf(subject string, records map[string]json.RawMessage) (map[string]map[string]any, error) {
	keys := make(map[string]map[string]any, len(records))
	err := recordsInParts(records, func(part map[string]json.RawMessage) error {
		got, err := e.keysOfPart(subject, part)
		maps.Copy(keys, got)
		return err
	})
	return keys, err
}

// recordsInParts は、レコード records（id → レコード）を、id の順に PartsBySize で分けて ask に渡す
// （一度に渡すと、エンジンのメモリが本文の何倍も要る。レコードが無ければ呼ばない。ask が error を返せば、そこでやめる）
func recordsInParts(records map[string]json.RawMessage, ask func(part map[string]json.RawMessage) error) error {
	ids := slices.Sorted(maps.Keys(records))
	for _, p := range PartsBySize(len(ids), func(i int) int { return len(records[ids[i]]) }) {
		part := make(map[string]json.RawMessage, p[1]-p[0])
		for _, id := range ids[p[0]:p[1]] {
			part[id] = records[id]
		}
		if err := ask(part); err != nil {
			return err
		}
	}
	return nil
}

// AddMigrated は、移し替えた数 counts に more を、プラグインごとに足した並び（無いプラグインは後ろに足す）
func AddMigrated(counts, more []Migrated) []Migrated {
	for _, m := range more {
		i := slices.IndexFunc(counts, func(c Migrated) bool { return c.Plugin == m.Plugin })
		if i < 0 {
			counts = append(counts, m)
			continue
		}
		counts[i].Pages += m.Pages
		counts[i].Records += m.Records
	}
	return counts
}

// sortMigrated は、移し替えた数を多い順（同じ数ならプラグインの id の順）に並べる
func sortMigrated(counts []Migrated) {
	slices.SortFunc(counts, func(a, b Migrated) int {
		return cmp.Or(cmp.Compare(b.Pages+b.Records, a.Pages+a.Records), cmp.Compare(a.Plugin, b.Plugin))
	})
}

// keysOfPart は KeysOf の、1 回で渡す分
func (e *Engine) keysOfPart(subject string, records map[string]json.RawMessage) (keys map[string]map[string]any, err error) {
	b, err := json.Marshal(records)
	if err != nil {
		return nil, err
	}
	defer e.lockTimed(&err)()
	err = json.Unmarshal([]byte(e.keysOf(subject, string(b))), &keys)
	return keys, err
}

// SearchTextsOf は、種類 subject のレコード records（id → レコード）の、横断検索に使う文字（id → 題と本文）。形に合わないレコードは含めない
// レコードは、大きさで分けて渡す（recordsInParts）
func (e *Engine) SearchTextsOf(subject string, records map[string]json.RawMessage) (map[string]SearchText, error) {
	texts := make(map[string]SearchText, len(records))
	err := recordsInParts(records, func(part map[string]json.RawMessage) error {
		got, err := e.searchTextsOfPart(subject, part)
		maps.Copy(texts, got)
		return err
	})
	return texts, err
}

// searchTextsOfPart は SearchTextsOf の、1 回で渡す分
func (e *Engine) searchTextsOfPart(subject string, records map[string]json.RawMessage) (texts map[string]SearchText, err error) {
	b, err := json.Marshal(records)
	if err != nil {
		return nil, err
	}
	defer e.lockTimed(&err)()
	err = json.Unmarshal([]byte(e.searchOf(subject, string(b))), &texts)
	return texts, err
}

// Ref は、レコード 1 件の指す先（種類の id と id）
type Ref struct {
	Kind string `json:"subject"`
	ID   string `json:"id"`
}

// ParentsOf は、種類 subject のレコード records（id → レコード）の親（定義の refers の先頭 1 件。id → 指す先）。refers を書かない種類や、指す先の無いレコードは含めない
func (e *Engine) ParentsOf(subject string, records map[string]json.RawMessage) (parents map[string]Ref, err error) {
	b, err := json.Marshal(records)
	if err != nil {
		return nil, err
	}
	defer e.lock(&err)()
	err = json.Unmarshal([]byte(e.parentsOf(subject, string(b))), &parents)
	return parents, err
}

// CheckRecords はレコード（種類の id → id → レコード）を今の機能台帳で確かめ、効かないレコード（種類が無い・形が合わない）の warning の 1 行ずつを返す（データには手を付けない）
func (e *Engine) CheckRecords(records map[string]map[string]json.RawMessage) (out []Warning, err error) {
	body, err := json.Marshal(records)
	if err != nil {
		return nil, err
	}
	defer e.lockTimed(&err)()
	err = json.Unmarshal([]byte(e.records(string(body))), &out)
	return out, err
}

// SubjectRoles は、常駐が読む種類の役（participants・workrooms）ごとの、対象の定義の id（役を名乗る定義が無ければ入らない）
func (e *Engine) SubjectRoles() (roles map[string]string, err error) {
	defer e.lock(&err)()
	err = json.Unmarshal([]byte(e.roles()), &roles)
	return roles, err
}

// RecordBrief は、AI に見せるレコードの一覧の 1 行
type RecordBrief struct {
	ID    string `json:"id"`
	Brief string `json:"brief"`
}

// AIRecords は、AI に見せる種類 kind のレコードの一覧（トップの項目が where の値と同じ物のうち、unlisted の hide は目次に載せる物だけ・include は全部・only は載せない物だけ。
// 種類が決めた並び）と、hide のときの載せなかった数を返す。指す先のレコードは src から引く（呼ぶ側が置き場所を止めておく）。AI に見せない種類・無い種類は ok が false
func (e *Engine) AIRecords(kind string, records []json.RawMessage, where map[string]string, unlisted string, src Source) (rows []RecordBrief, hidden int, ok bool, err error) {
	defer e.lock(&err)()
	e.source = src
	defer func() { e.source = nil }()
	in, err := json.Marshal(records)
	if err != nil {
		return nil, 0, false, err
	}
	w, err := json.Marshal(where)
	if err != nil {
		return nil, 0, false, err
	}
	out := e.aiRecords(kind, string(in), string(w), unlisted)
	if out == "null" {
		return nil, 0, false, nil
	}
	var listed struct {
		Rows     []RecordBrief `json:"rows"`
		Unlisted int           `json:"unlisted"`
	}
	err = json.Unmarshal([]byte(out), &listed)
	return listed.Rows, listed.Unlisted, err == nil, err
}

// BackyardBook は、AI に見せるバックヤードの中の、レコードの物のブック 1 冊（read_records の全文に添える）: バックヤードの印、ブックの id、中のページの数
type BackyardBook struct {
	Backyard string `json:"backyard"`
	Book     string `json:"book"`
	Pages    int    `json:"pages"`
}

// RecordBooks は、種類 kind のレコード ids のうち、AI に見せるバックヤード（base の worker-books など。定義が名乗る）にブックが在る物の id → そのブックの並び。
// folders は書庫のフォルダの行の全部
func (e *Engine) RecordBooks(kind string, ids []string, folders []json.RawMessage) (out map[string][]BackyardBook, err error) {
	in, err := json.Marshal(ids)
	if err != nil {
		return nil, err
	}
	f, err := json.Marshal(append([]json.RawMessage{}, folders...))
	if err != nil {
		return nil, err
	}
	defer e.lock(&err)()
	err = json.Unmarshal([]byte(e.recordBooks(kind, string(in), string(f))), &out)
	return out, err
}

// OtherVersionRow は、今の対象の定義と違う版 DefVersion で書いたレコードの行 1 つ
type OtherVersionRow struct {
	Subject    string          `json:"subject"`
	ID         string          `json:"id"`
	Record     json.RawMessage `json:"record"`
	DefVersion int             `json:"defVersion"`
}

// RecordsMatched は、版を合わせたレコード: 今の版に移し替えた物 Migrated と、使わない物の warning の 1 行ずつ（W042・W025）と、移し替えた数（種類のプラグインごと）
type RecordsMatched struct {
	Migrated []struct {
		Subject string          `json:"subject"`
		ID      string          `json:"id"`
		Record  json.RawMessage `json:"record"`
	} `json:"migrated"`
	Warnings []Warning  `json:"warnings"`
	Counts   []Migrated `json:"counts"`
}

// MatchRecordVersions は、今の対象の定義と違う版で書いたレコードの行 rows を、今の版に合わせる（core/records.ts の matchRecordVersions）
// 行は、大きさで分けて渡す（PartsBySize）
func (e *Engine) MatchRecordVersions(rows []OtherVersionRow) (out RecordsMatched, err error) {
	for _, p := range PartsBySize(len(rows), func(i int) int { return len(rows[i].Record) }) {
		got, err := e.matchRecordVersionsPart(rows[p[0]:p[1]])
		if err != nil {
			return out, err
		}
		out.Migrated = append(out.Migrated, got.Migrated...)
		out.Warnings = append(out.Warnings, got.Warnings...)
		out.Counts = AddMigrated(out.Counts, got.Counts)
	}
	sortMigrated(out.Counts)
	return out, nil
}

// matchRecordVersionsPart は MatchRecordVersions の、1 回で渡す分
func (e *Engine) matchRecordVersionsPart(rows []OtherVersionRow) (out RecordsMatched, err error) {
	b, err := json.Marshal(rows)
	if err != nil {
		return out, err
	}
	defer e.lockTimed(&err)()
	err = json.Unmarshal([]byte(e.matchRecords(string(b))), &out)
	return out, err
}

// PageCopiesMatched は、写しを今の定義の版に合わせたレコード: 書き直す物 Migrated と、移し替えられない写しを持つレコードの warning の 1 行ずつ（W043）と、移し替えた写しの数（プラグインごと）
type PageCopiesMatched struct {
	Migrated []struct {
		Subject string          `json:"subject"`
		ID      string          `json:"id"`
		Record  json.RawMessage `json:"record"`
	} `json:"migrated"`
	Warnings []Warning  `json:"warnings"`
	Counts   []Migrated `json:"counts"`
}

// MatchPageCopies は、ページの写しを持つ種類 subject のレコード records（id → レコード）の写しを、今の定義の版に合わせる（core/records.ts の matchPageCopies）
// レコードは、大きさで分けて渡す（recordsInParts）
func (e *Engine) MatchPageCopies(subject string, records map[string]json.RawMessage) (out PageCopiesMatched, err error) {
	err = recordsInParts(records, func(part map[string]json.RawMessage) error {
		got, err := e.matchPageCopiesPart(subject, part)
		out.Migrated = append(out.Migrated, got.Migrated...)
		out.Warnings = append(out.Warnings, got.Warnings...)
		out.Counts = AddMigrated(out.Counts, got.Counts)
		return err
	})
	sortMigrated(out.Counts)
	return out, err
}

// matchPageCopiesPart は MatchPageCopies の、1 回で渡す分
func (e *Engine) matchPageCopiesPart(subject string, records map[string]json.RawMessage) (out PageCopiesMatched, err error) {
	b, err := json.Marshal(records)
	if err != nil {
		return out, err
	}
	defer e.lockTimed(&err)()
	err = json.Unmarshal([]byte(e.matchCopies(subject, string(b))), &out)
	return out, err
}
