// Package storage は、常駐が持つ物の置き場所: ページとフォルダ、利用者の設定、アノテーション、レコードと番号の表、横断検索の探す文字、アセット、
// AI 編集チケット、常駐だけが持つ参加者の記録と外れた参加者の記録。
//
// 置き場所は Storage の型 1 つにまとめ、SQLite（sqlite.go）と PostgreSQL（postgres.go）が実装する（共に使う読み書きは sql_storage.go）。置き場所を替えても、常駐の API と画面は変わらない。
// ページとフォルダの中身は JSON のまま持ち、中を解釈しない（形を決めるのは画面と同じ core のスキーマ）。
// ブックは、ブックのフォルダと、その下のバインダとページ（フォルダが、エントリの id を順に持つ）。どのエントリがどのフォルダに入っているかは、
// 中身とは別の表（Entries）にも持ち、エントリの id を主キーにして「エントリは、ちょうど 1 つのフォルダに入る」を守る
package storage

import (
	"encoding/json"
	"errors"
	"reflect"
)

// Page は、置いたページ 1 枚。Version は書くたびに 1 つ上がる（最初に書いたときが 1）
type Page struct {
	ID      string          `json:"id"`
	Body    json.RawMessage `json:"page"`
	Version int64           `json:"version"`
}

// Folder は、置いたフォルダ 1 つ（ブックのフォルダか、バインダ）。Version は書くたびに 1 つ上がる（最初に書いたときが 1）
type Folder struct {
	ID      string          `json:"id"`
	Body    json.RawMessage `json:"folder"`
	Version int64           `json:"version"`
}

// Record は、置いたレコード 1 件（対象の定義が足した種類のデータ）。Version は書くたびに 1 つ上がる（最初に書いたときが 1）。中身は JSON のまま持ち、中を解釈しない
type Record struct {
	Subject string          `json:"subject"`
	ID      string          `json:"id"`
	Body    json.RawMessage `json:"record"`
	Version int64           `json:"version"`
	// DefVersion は、行を書いた対象の定義の版（列 def_version。今の版と違う行は OtherVersions だけが返す）
	DefVersion int `json:"defVersion,omitempty"`
}

// Counter は、番号を振る種類の、区切りごとの次の番号
type Counter struct {
	Subject string `json:"subject"`
	Scope   string `json:"scope"`
	Next    int64  `json:"next"`
}

// ErrConflict は、書くときに添えた版が、置いてある版と違うこと
var ErrConflict = errors.New("it was changed by someone else")

// RowWrite は Batch の、ページ 1 枚かフォルダ 1 つの書き込み（base が置いてある版と違えば ErrConflict。作るときの base は 0 で、まだ無いときだけ。Removed なら消す）。
// 作る行の版は 1 から（前に同じ id の行を消していれば、消したときの版の続きから）
type RowWrite struct {
	ID      string
	Body    json.RawMessage
	Base    int64
	Removed bool
}

// EntryPut は Batch の、エントリ（ページかバインダ）の入っているフォルダの書き込み: エントリ ID は、フォルダ Folder に入っている（Folder が空なら、どこにも入っていない = 表から消す）。
// 同じエントリを 2 つのフォルダに入れる書き込みは、主キーが断る（先に、出て行くフォルダの分を消す）
type EntryPut struct {
	ID     string
	Folder string
}

// RecordWrite は Batch の、レコード 1 件の書き込み（base が置いてある版と違えば ErrConflict。作るときの base は 0。Removed なら消す）。
// Keys は索引キーの値（名前 → 文字か数。値の無いキーは持たない）。種類が宣言した索引キー（SetKinds）の分だけを、中身とは別に置く
type RecordWrite struct {
	Subject string
	ID      string
	Body    json.RawMessage
	Base    int64
	Removed bool
	Keys    map[string]any
}

// KeySpec は索引キー 1 つの宣言: 名前と、値の型（text か number）
type KeySpec struct {
	Name string `json:"name"`
	Type string `json:"type"`
}

// KindSpec は、レコードの種類 1 つと、その索引キーの宣言（宣言の順）
type KindSpec struct {
	Subject string    `json:"subject"`
	Keys    []KeySpec `json:"keys"`
	// Version は、その種類の対象の定義の今の版（無ければ 1）。この版で書いた行だけを読み（Record・Find・Records）、書くときはこの版を記す
	Version int `json:"version,omitempty"`
}

// Cond は索引キーの条件 1 つ。Op は eq・lt・gt（Value と比べる）か、absent（値が無い）・present（値がある）
type Cond struct {
	Key   string
	Op    string
	Value any
}

// Order は並び: 索引キー Key の小さい順（Desc なら大きい順）。同じ値と値の無いレコードは id の順で、値の無いレコードは後ろ
type Order struct {
	Key  string
	Desc bool
}

// Query はレコードの探し方: Where の全部に合う物を、Order の順（無ければ id の順）に、Limit 件まで（0 なら全部）。KeysOnly なら中身を読まない
type Query struct {
	Where    []Cond
	Order    *Order
	Limit    int
	KeysOnly bool
}

// Found は探して見つかったレコード 1 件: id と索引キーの値、中身（KeysOnly なら nil）と版
type Found struct {
	ID      string
	Body    json.RawMessage
	Version int64
	Keys    map[string]any
}

// ErrUnknownKey は、種類が宣言していない索引キーを条件か並びに書いたこと
var ErrUnknownKey = errors.New("the kind has no such index key")

// PageBody は Batch の、ページごとの並び（アノテーション）の置き換え（空の並びなら消す）
type PageBody struct {
	Page string
	Body json.RawMessage
}

// RecordBody は Batch の、レコードごとの並び（アノテーション）の置き換え（空の並びなら消す）
type RecordBody struct {
	Subject string
	Record  string
	Body    json.RawMessage
}

// RecordKey は、レコードを種類と id の組で指す鍵
type RecordKey struct {
	Subject string
	Record  string
}

// UserBody は Batch の、利用者ごとの物（設定）の置き換え
type UserBody struct {
	User string
	Body json.RawMessage
}

// SearchText は、言葉で探すための文字 1 件（Batch の、レコードとは別の並び）。Kind と Ref で 1 件を決め（Ref はレコードの id に限らない）、
// Title（題。本文より上に並べる）と Body（本文）を置き換える。Removed か、Title も Body も空なら消す
type SearchText struct {
	Kind, Ref   string
	Title, Body string
	Removed     bool
}

// Batch は 1 回の Perform が変える物の全部。Apply が、並びの順（ページ → フォルダ → エントリの入っているフォルダ → 消したブック → 設定 → アノテーション → AI 編集チケット → レコード → 探す文字 → 番号の表）に 1 つのまとまりとして書く。
// 変えない物は nil（nil でない UserBody は置き換える）
type Batch struct {
	Pages             []RowWrite
	Folders           []RowWrite
	Entries           []EntryPut // 入っているフォルダが変わったエントリ（足した・消した・動かした）。消す分（Folder が空）を先に、入れる分を後に当てる
	Settings          *UserBody
	Annotations       []PageBody
	RecordAnnotations []RecordBody    // レコードごとのアノテーションの並びの置き換え
	BookAnnotations   []PageBody      // ブック（ブックの外のバインダも）ごとのアノテーションの並びの置き換え（Page はブックかバインダの id）
	AIEditTickets     json.RawMessage // AI 編集チケットの並びの全部（置き換える。空の並びなら消す。変えないなら nil）
	Records           []RecordWrite   // 変えるレコード（1 回の Perform が変えた全部）
	SearchTexts       []SearchText    // 変える探す文字（レコードと同じ 1 回の書き込みで）
	Counters          []Counter       // 番号を進めた区切り（レコードを書くのと同じ 1 回の書き込みで）
	Performed         *PerformedBulk  // このまとまりを書かせた、窓のアクションバルクの番号と結果（同じ 1 回の書き込みで。無ければ nil）
	// Progress は、書いている間に、済んだ割合（0〜1）で何度か呼ぶ（要らなければ nil）
	Progress func(part float64)
}

// PerformedBulk は、利用者 User の、行い終えたアクションバルクの番号 Key とアクションごとの結果 Results（JSON の並び）。書くと、新しい方から Keep 件を残して古い物を消す
type PerformedBulk struct {
	User    string
	Key     string
	Results json.RawMessage
	Keep    int
}

// empty は、書く物が 1 つも無いか（項目を足しても見落とさないよう、Progress のほかの全部の項目を見る）
func (b Batch) empty() bool {
	b.Progress = nil
	v := reflect.ValueOf(b)
	for i := range v.NumField() {
		if f := v.Field(i); f.Kind() == reflect.Slice && f.Len() > 0 || f.Kind() != reflect.Slice && !f.IsZero() {
			return false
		}
	}
	return true
}

// steps は、ページ・フォルダ・レコード・探す文字を 1 つ書くたびに呼んで、Progress に割合を知らせる関数
func (b Batch) steps() func() {
	if b.Progress == nil {
		return func() {}
	}
	done, total := 0, len(b.Pages)+len(b.Folders)+len(b.Records)+len(b.SearchTexts)
	return func() {
		done++
		b.Progress(float64(done) / float64(total))
	}
}

// Storage は置き場所（何を持つかは package の説明）。設定と、常駐だけが持つ参加者の記録・外れた参加者の記録は利用者ごとに、アノテーションはページごとに持つ
type Storage interface {
	// Apply は b の全部を 1 つのまとまりとして書く（書く物が無ければ、書き始めない）。途中で 1 つでも失敗（版の違いも）したら、何も書かない。版が違うときは ErrConflict
	Apply(b Batch) error
	// Pages は置いてある全部のページ、Folders は全部のフォルダ（どちらも id の順。ゴミ箱のブックの分も）
	Pages() ([]Page, error)
	Folders() ([]Folder, error)
	// Entries は、エントリ（ページかバインダ）の id → それを入れているフォルダの id
	Entries() (map[string]string, error)
	// SetKinds は、今ある種類と索引キーの宣言を伝える。種類ごとに 1 つの表を持ち、宣言した索引キーを中身とは別の列に置く
	// （宣言が変わった種類は列を作り直す。値は FillKeys で入れ直すまで無い）。伝えられたことの無い種類のレコードは、中を解釈せずに 1 つの表に置いたまま
	SetKinds(kinds []KindSpec) error
	// FillKeys は、種類 subject の全部のレコードの索引キーの値を keys（レコードの id → 名前 → 値）にする（宣言が変わったあとに入れ直す）
	FillKeys(subject string, keys map[string]map[string]any) error
	// Record は種類 subject の id の 1 件（無ければ nil）
	Record(subject, id string) (*Record, error)
	// Find は種類 subject の、探し方 q に合うレコード。宣言に無い索引キーを書いたら ErrUnknownKey
	Find(subject string, q Query) ([]Found, error)
	// Records は置いてある全部のレコード（種類・id の順）、Counters は番号の表
	Records() ([]Record, error)
	// OtherVersions は、伝えられた種類の、今の定義の版と違う版で書いた行（版を移し替える物と、定義より新しい版の物。DefVersion も入れる）
	OtherVersions() ([]Record, error)
	Counters() ([]Counter, error)
	// GoneVersions は、ページかフォルダの id ids のうち、消した物の id → 消したときの版（同じ id で入れ直すと、Apply はその続きから版を振る）
	GoneVersions(ids []string) (map[string]int64, error)
	// SyncSearch は、探す文字を入れ直す: 種類 keep の全部を texts にし（texts に無い参照先は消す）、keep に無い種類の文字は消す
	SyncSearch(keep []string, texts []SearchText) error
	// Search は言葉で探す（SearchQuery）
	Search(q SearchQuery) (SearchResult, error)
	// Settings は利用者の設定（無ければ nil）
	Settings(user string) (json.RawMessage, error)
	// ParticipantNotes は利用者の常駐だけが持つ参加者の記録（参加者の id → セッション id と、参加を伝えたかの印。JSON のまま。無ければ nil）。アクションを通さない記録
	ParticipantNotes(user string) (json.RawMessage, error)
	PutParticipantNotes(user string, body json.RawMessage) error
	// Departures は利用者の常駐だけが持つ、外れた参加者の記録（その会話にまだ伝えていない物。JSON のまま。無ければ nil）。アクションを通さない記録
	Departures(user string) (json.RawMessage, error)
	PutDepartures(user string, body json.RawMessage) error
	// ResidentRecord は利用者の常駐だけが持つ記録のうち、起動し直しても残す物の 1 つ（記録の名前 name ごと。JSON のまま。無ければ nil）。アクションを通さない記録
	ResidentRecord(user, name string) (json.RawMessage, error)
	PutResidentRecord(user, name string, body json.RawMessage) error
	// PerformedBulks は、利用者の行い終えたアクションバルクの番号と結果（Batch の Performed で書いた物。書いた順。Keep は 0）
	PerformedBulks(user string) ([]PerformedBulk, error)
	// Annotations はページの id ごとのアノテーションの並び（JSON のまま。1 つも無いページは無い）
	Annotations() (map[string]json.RawMessage, error)
	// RecordAnnotations はレコードごとのアノテーションの並び（JSON のまま。1 つも無いレコードは無い）
	RecordAnnotations() (map[RecordKey]json.RawMessage, error)
	// BookAnnotations はブック（ブックの外のバインダも）の id ごとのアノテーションの並び（JSON のまま。1 つも無い物は無い）
	BookAnnotations() (map[string]json.RawMessage, error)
	// AIEditTickets は、AI 編集チケットの並びの全部（JSON のまま。1 つも無ければ nil）
	AIEditTickets() (json.RawMessage, error)
	// PutAIEditTickets は、AI 編集チケットの並びの全部を body にする（空の並びなら消す）
	PutAIEditTickets(body json.RawMessage) error
	// PutAsset はアセットを置く（同じ id がもう在れば何もしない。中身で決まる id なので、在れば同じ物）
	PutAsset(a Asset) error
	// Asset は id のアセット（中身も。無ければ nil）
	Asset(id string) (*Asset, error)
	// HasAsset は、id のアセットが置いてあるか（中身は読まない）
	HasAsset(id string) (bool, error)
	// AssetIDs は置いてある全部のアセットの id、RemoveAssets は ids のアセットを消す
	AssetIDs() ([]string, error)
	RemoveAssets(ids []string) error
	// PutCarryFile は運搬ファイルを置く（同じ id がもう在れば何もしない）
	PutCarryFile(f CarryFile) error
	// CarryFile は id の運搬ファイル（中身も。無ければ nil）
	CarryFile(id string) (*CarryFile, error)
	// HasCarryFile は、id の運搬ファイルが置いてあるか、AssetsOfCarryFile は、その中の物が指すアセットの id（無ければ空）。どちらも中身は読まない
	HasCarryFile(id string) (bool, error)
	AssetsOfCarryFile(id string) ([]string, error)
	// CarryFileAssets は、置いてある全部の運搬ファイルの id と、その中の物が指すアセットの id、RemoveCarryFiles は ids の運搬ファイルを消す
	CarryFileAssets() (map[string][]string, error)
	RemoveCarryFiles(ids []string) error
	// BackupTo は、今のデータの全部を、無いファイル path へ写す（在れば断る）
	BackupTo(path string) error
	// Changes は、開いてから書いた行の数（前に見た数と比べて、書き込みがあったかを見分ける）
	Changes() (int64, error)
	Close() error
}
