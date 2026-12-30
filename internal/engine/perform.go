package engine

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/dop251/goja"
)

// BulkAction は、アクションバルクの中のアクション 1 つ。IDs は振る id のもと（画面で先に行ったときの値。尽きたら新しく作る）
type BulkAction struct {
	Action string          `json:"action"`
	Args   json.RawMessage `json:"args"`
	On     *On             `json:"on,omitempty"`
	Fill   []Fill          `json:"fill,omitempty"` // 行う前に、前のアクションの結果を Args か On に入れる指図（web/src/core/bulk.ts の BulkFill）
	Lang   string          `json:"lang,omitempty"` // 画面で先に行ったときの言語（空ならエンジンが設定の言語の項目で決める）
	IDs    []string        `json:"ids,omitempty"`
	Now    string          `json:"now,omitempty"`   // 画面で先に行った時点（AI が頼んだときなどはホストが決める。無ければエンジンが決める）
	Today  string          `json:"today,omitempty"` // Now と同じ所が同じ時点から決めた、利用者の暦の日付（YYYY-MM-DD。無ければエンジンが Now の時点から決める）
}

// Fill は、バルクの前のアクション Result 番目の結果（Path をたどった値）を、Into（args.… か on.book・on.page・on.record）に入れる指図
type Fill struct {
	Into   string `json:"into"`
	Result int    `json:"result"`
	Path   string `json:"path,omitempty"`
}

// ReadVersion は、AI が読んだページの版 Read と、常駐が持つそのページの今の版 Now
type ReadVersion struct {
	Read int64 `json:"read"`
	Now  int64 `json:"now"`
}

// Input はアクションバルク 1 つの頼み。Actions を順に行い、全部通るか全部断る
type Input struct {
	Actions []BulkAction `json:"actions"`
	// Pages と Folders は、アクションの全部が要るブックのページとフォルダ（置き場所から読んだまま。アクションごとの、宛先のブックか、レコードが対象なら ActionNeeds の Books の和。
	// 宛先がブックに入っていないページなら、そのページの行か、それを持つバインダの行と中のページの行。
	// 一覧のアクションか、宛先が置き場所に無いアクションを含むなら、全部のブックと、ブックに入っていないページとバインダの全部）。
	// Folders には、ブックとバインダの行の後ろに、それらから書庫の一番上（書庫ホームか、ゴミ箱の中のブックならゴミ箱）までの、書庫ホーム・ゴミ箱・フォルダの行
	// （ブックごとに近い順。全部のときは、書庫ホーム・ゴミ箱と、ほかのフォルダの全部を id の順に）も入る
	Pages   []json.RawMessage `json:"pages"`
	Folders []json.RawMessage `json:"folders"`
	// PageKeys と FolderKeys は、Pages と Folders と同じ順の、行の鍵（本文のバイト列のハッシュ。Perform が付ける。
	// 本文は渡さず、鍵だけを渡す。エンジンは覚えに無い行の本文だけを matomezuHostRows で引く。
	// エンジンは同じ鍵の行を前に読んだ物で使い回し、変わらない行から組んだブックを確かめ直さない）
	PageKeys   []string `json:"pageKeys,omitempty"`
	FolderKeys []string `json:"folderKeys,omitempty"`
	// MetaPages と MetaFolders は、名前を見るためだけに渡す行: ページメタだけの行と、それらを持つブック・バインダの行（書庫から名前だけを読むアクションだけのバルク〈ActionNeeds の Names〉の書庫の全部と、
	// 宛先の隣のブック・バインダ。Pages・Folders と id が重ならない）。エンジンは中身を持たない行として書庫に入れる（画面の窓と同じ）。行の鍵は付けない
	// （エンジンは鍵の付いた行と、そこから組んだブックを覚えるので、ページメタの行から組んだ物で、本物の行から組んだ物を追い出さないため）
	MetaPages   []json.RawMessage `json:"metaPages,omitempty"`
	MetaFolders []json.RawMessage `json:"metaFolders,omitempty"`
	Settings    json.RawMessage   `json:"settings"`
	// UserLang は利用者の窓の今の言語（Hub.UserLang）。設定で言語を選んでいないときの、AI やホストが頼んだアクションの言語（空なら英語）
	UserLang string `json:"userLang,omitempty"`
	// Annotations は Pages のページのアノテーション（ページの id → 並び。アノテーションの有るページの分）
	Annotations map[string]json.RawMessage `json:"annotations,omitempty"`
	// Records は対象の定義が足した種類のレコード（種類の id → id → レコード。アクションごとの宛先のレコードの和）。Counters は対象の種類の、区切り → 次の番号（アクションごとの対象の種類の和）
	Records  map[string]map[string]json.RawMessage `json:"records,omitempty"`
	Counters map[string]map[string]int64           `json:"counters,omitempty"`
	// Actor は頼んだ者（無ければ利用者）。AI は入っているワークルームの id を Workroom に持つ（空なら参加が確定していない）
	Actor *Actor `json:"actor,omitempty"`
	// Received は、レシーバーを届いた 1 通から行うときだけの、その 1 通（バルクはそのレシーバー 1 つ）
	Received *Received `json:"received,omitempty"`
	// CatalogValue は常駐が台帳の値ごとにアクションを行うときの値の id
	// TalkedWorkroom は利用者トリガートークで話した AI のワークルームの id（入っていなければ "none"）
	CatalogValue   string `json:"catalogValue,omitempty"`
	TalkedWorkroom string `json:"talkedWorkroom,omitempty"`
	// TimeoutSec は、アクションを待つ秒数（0 なら DefaultTimeoutSec。MaxTimeoutSec まで）。走った時間がこれを超えたら打ち切って断る
	TimeoutSec int `json:"-"`
	// Watched は、利用者が直している物（ブックの id → 物の id。編集ロック）。AI のアクションと lockedForUser のアクションが変えるか消すなら、エンジンが being-edited で断る
	Watched map[string][]string `json:"watched,omitempty"`
	// WatchedRecords は、利用者が直しているレコード（対象の種類の id → レコードの id）。レコードが対象のアクションにも同じ決まりで効く
	WatchedRecords map[string][]string `json:"watchedRecords,omitempty"`
	// WatchedRecordAnnotations は、利用者が直しているレコードのアノテーション（対象の種類の id → レコードの id → アノテーションの id）。ページのアノテーションと同じ決まりで効く
	WatchedRecordAnnotations map[string]map[string][]string `json:"watchedRecordNotes,omitempty"`
	// WatchedBookAnnotations は、利用者が直しているブックのアノテーション（ブックかブックの外のバインダの id → アノテーションの id）。ページのアノテーションと同じ決まりで効く
	WatchedBookAnnotations map[string][]string `json:"watchedBookNotes,omitempty"`
	// Versions は、AI が添えた読んだページの版（ページの id → AI が読んだ版 read と、常駐が持つ今の版 now）。エンジンが、AI のアクションが変えるページと照らす
	Versions map[string]ReadVersion `json:"versions,omitempty"`
}

// Actor は頼んだ者。Kind は "user" か "ai"、Workroom は AI が入っているワークルームの id（空なら確定していない）
type Actor struct {
	Kind     string `json:"kind"`
	Workroom string `json:"workroom,omitempty"`
	HostID   string `json:"hostId,omitempty"` // ペアリングしたホスト（Kind "paired-host"）なら、そのホストの id
}

// On はアクションの宛先: ブックか、ページか、レコード（対象の定義が足した種類のデータ）のどれか
type On struct {
	Book   string `json:"book,omitempty"`
	Page   string `json:"page,omitempty"`
	Record string `json:"record,omitempty"`
	// Subject は、アノテーションが対象のアクションを、レコードのアノテーションに行うときのレコードの種類（Record と一緒に。エンジンが確かめる）
	Subject string `json:"subject,omitempty"`
}

// RecordChange は、アクションが変えたレコード 1 件。Record は新しいレコードか、消したなら "removed"（JSON の文字）
type RecordChange struct {
	Subject string          `json:"subject"`
	ID      string          `json:"id"`
	Record  json.RawMessage `json:"record"`
	Keys    map[string]any  `json:"keys,omitempty"`   // 索引キーの値（名前 → 文字か数。索引キーの無い種類と、消したレコードには無い）
	Search  *SearchText     `json:"search,omitempty"` // 横断検索に使う文字（searchTexts を持つ種類だけ。消したレコードには無い）
}

// keyedRows は、ページとフォルダの行を、鍵から引けるようにした表
func keyedRows(pageKeys []string, pages []json.RawMessage, folderKeys []string, folders []json.RawMessage) map[string]json.RawMessage {
	rows := make(map[string]json.RawMessage, len(pages)+len(folders))
	for i, k := range pageKeys {
		rows[k] = pages[i]
	}
	for i, k := range folderKeys {
		rows[k] = folders[i]
	}
	return rows
}

// rowBodies は、鍵の並び keys（JSON）と同じ順の、表 rows の本文の並び（JSON）。表に無い鍵は null。
// 本文の大きさの和が partBytes を超える所で切り、そこまでの分だけを答える（少なくとも 1 つは答える。エンジンは残りの鍵で引き直す）
func rowBodies(rows map[string]json.RawMessage, keys string) string {
	var asked []string
	if json.Unmarshal([]byte(keys), &asked) != nil {
		return "[]"
	}
	var b strings.Builder
	b.WriteByte('[')
	for i, k := range asked {
		body := rows[k]
		if i > 0 {
			if b.Len()+len(body) > partBytes {
				break
			}
			b.WriteByte(',')
		}
		if len(body) > 0 {
			b.Write(body)
		} else {
			b.WriteString("null")
		}
	}
	b.WriteByte(']')
	return b.String()
}

// ActionNeeds は、アクションが対象にする種類（レコードが対象でなければ空）と、読むだけの物の id（ブック・バインダ・ページ。アクションが引数から答える）と、
// 書庫からはページメタだけを読むか（そうなら、ページはページメタだけの行で渡せる）
type ActionNeeds struct {
	Subject string   `json:"subject"`
	Entries []string `json:"entries"`
	Names   bool     `json:"names"`
	Counted []string `json:"counted"` // 番号の表を渡す種類（対象の種類と writes の種類のうち、番号を振る物）
}

// Output はアクションバルクを行った結果。断ったときは OK が false で Reason に理由、Detail に AI への説明（認可ステップが止めた denied なら、Permission にそのステップの id）、
// At に断られたアクションが何番目か（0 から）。変えた物は、アクションの全部を重ねた後の物（同じページ・フォルダ・レコードは 1 つ）。
// Books は変わった・足したブック、Removed は一覧から無くなったブック、Settings は変わった設定（変わらなければ空）、
// Annotations はアノテーションが変わったページの id → 新しい並び（空の並びなら全部無くなった）
type Output struct {
	OK                bool                        `json:"ok"`
	Reason            string                      `json:"reason,omitempty"`
	Permission        string                      `json:"permission,omitempty"`
	Detail            string                      `json:"detail,omitempty"`
	Kind              string                      `json:"kind,omitempty"`         // 断りの種類（アクションが添えた名前か、土台の種類。title-taken など）
	Message           string                      `json:"message,omitempty"`      // アクションが添えた、画面に出す断りの文言の鍵（窓に返すだけで、AI には見せない）
	SystemFolder      string                      `json:"systemFolder,omitempty"` // 名前が重なる断り（title-taken）で、重なった相手がシステムフォルダのときの、その印（定義の id）
	At                *int                        `json:"at,omitempty"`           // 断られたアクションが何番目か（常駐のログにだけ使う）
	Result            json.RawMessage             `json:"result,omitempty"`       // 最後のアクションの結果
	Results           []json.RawMessage           `json:"results,omitempty"`      // アクションごとの結果（バルクの順）
	Pages             []RowChange                 `json:"pages,omitempty"`        // 変わった・足した・無くなったページ
	Folders           []RowChange                 `json:"folders,omitempty"`      // 変わった・足した・無くなったフォルダ
	Created           []string                    `json:"created,omitempty"`      // そのうち新しく足したページ・フォルダの id（状態のどこにも無い id であること）
	Books             []string                    `json:"books,omitempty"`        // 変わったブックの id（変わったページ・フォルダを持つブック。無くなったブックも）
	Trashing          []string                    `json:"trashing,omitempty"`     // 新しくゴミ箱に入るステージエントリ（ブックと、ブックの外のページ）の id
	Library           json.RawMessage             `json:"library,omitempty"`      // 書庫の履歴に入るアクションが変えたページとフォルダごとの、前と後（{"pages": {id: {"before", "after"}}, "folders": 同じ}。無い側は "none"。画面にそのまま知らせる）
	ActionRows        json.RawMessage             `json:"actionRows,omitempty"`   // フォローステップがバックヤードの中で変えたページとフォルダごとの、バルクの前と、アクションが自分で変えた分だけを当てた後（library と同じ形。画面にそのまま知らせる）
	FollowOnly        []string                    `json:"followOnly,omitempty"`   // そのうち、アクションが自分では変えなかった物の id（AI 編集チケットの見られていない物に入れない）
	Settings          json.RawMessage             `json:"settings,omitempty"`
	Annotations       map[string]json.RawMessage  `json:"annotations,omitempty"`
	RecordAnnotations []RecordAnnotations         `json:"recordAnnotations,omitempty"` // アノテーションが変わったレコードの新しい並び（空の並びなら全部無くなった。レコードと同じ 1 回の書き込みで）
	BookAnnotations   map[string]json.RawMessage  `json:"bookAnnotations,omitempty"`   // アノテーションが変わったブック・ブックの外のバインダの id → 新しい並び（空の並びなら全部無くなった）
	Records           []RecordChange              `json:"records,omitempty"`           // 変わったレコードの全部（宛先が先）。1 つのトランザクションで書く
	Counters          map[string]map[string]int64 `json:"counters,omitempty"`          // 番号を進めた種類の id → 区切り → 次の番号（進めた区切りだけ）
	Notice            string                      `json:"notice,omitempty"`            // AI への知らせ（可変ページの中身をずらして位置が変わったなど）
	AIEditTickets     []AIEditTicketChange        `json:"aiEditTickets,omitempty"`     // レコードが対象のアクションが返した、AI 編集チケットの変え方の並び（レコードと同じ 1 回の書き込みで、順に当てる）
	Payloads          []Payload                   `json:"payloads,omitempty"`          // レコードが対象のアクションが返した、送る matomezu ペイロード（行ったのは利用者か参加の確定した AI。常駐が書き込みと一緒に送る）
	HostMessages      []HostMessage               `json:"hostMessages,omitempty"`      // フォローステップが返した、送る常駐メッセージ（常駐が書き込みと一緒に送る）
	Awaited           []Awaited                   `json:"awaited,omitempty"`           // 送り先の AI の応えを新しく待つようになったアノテーション（窓のアクションなら、常駐が送り先の AI を起こす）
	AwaitingEnded     []AwaitingEnded             `json:"awaitingEnded,omitempty"`     // 送り先の AI の応えを待たなくなったアノテーション（常駐が、待つ間の知らせから外す）
	// RefreshRequest は、書庫かレコードが対象のアクションが返したリフレッシュリクエスト（行ったのはワークルームに入っている AI。バルクに 1 つまで。常駐が、書き込めたら行った参加者に覚える）
	RefreshRequest *RefreshRequest `json:"refreshRequest,omitempty"`
	Needs          []string        `json:"needs,omitempty"` // 断りが needs-rows のとき、行を足して行い直すブックの id（フォローステップがバックヤードの中に行う事の先）
}

// RefreshRequest は、行った AI の会話のクリアか会話のコンパクトを、このターンの終わりに頼む物（Mode は aiwire.RefreshClear か aiwire.RefreshCompact。
// Text は、クリアのときだけ、空にしたあとの新しい会話に打つ英語の文）
type RefreshRequest struct {
	Mode string `json:"mode"`
	Text string `json:"text,omitempty"`
}

// HostMessage は、フォローステップが送る常駐メッセージ 1 通（Workroom は送り先のワークルームの id。送り手は常駐）
type HostMessage struct {
	Workroom string `json:"workroom"`
	Text     string `json:"text"`
	Plugin   string `json:"plugin"` // 返したフォローステップのプラグイン（土台が付ける）
	// Briefing が空でなければ、常駐が書き込みのあとに、送り先のワークルームの AI の参加の文の、その部分（BriefingRole か BriefingWork）を本文に続ける
	Briefing BriefingPart `json:"briefing,omitempty"`
	// Request が RequestOfActor なら、アクターの頼みを伝える 1 通（常駐は、アクターの頼みを利用者の頼みと見てよいときだけ、利用者の頼みの印を付ける）
	Request string `json:"request,omitempty"`
	// IfReplaced が空でなければ、まだ渡していないうちに、同じプラグインの同じ事（About）の 1 通がまた送られたとき、前の 1 通の代わりに、後の 1 通の前の、利用者の頼みの印の無い別の行に Text を置く
	IfReplaced IfReplaced `json:"ifReplaced,omitzero"`
}

// IfReplaced は、常駐メッセージの後の 1 通が代わったときに残す文 Text と、何についての 1 通か About（Text が空なら、代わらない 1 通）
type IfReplaced struct {
	About string `json:"about"`
	Text  string `json:"text"`
}

// RequestOfActor は、常駐メッセージの Request の、アクターの頼みを伝える 1 通の値
const RequestOfActor = "actor"

// Destination は、matomezu ペイロードの送り先: ホスト HostID か、ホストエイリアスが Host のホスト（どちらも空ならこのホスト。Host は常駐が書き込みのときに HostID に引く）の、名前が Workroom のワークルーム（Participant を書けば、その参加者が今そこに入っているときだけ）か、
// レシーバー Receiver（アクションの id）をレコード On に行う物（On が空なら、レコードを作る形で行う）
type Destination struct {
	HostID      string `json:"hostId,omitempty"`
	Host        string `json:"host,omitempty"`
	Workroom    string `json:"workroom,omitempty"`
	Participant string `json:"participant,omitempty"`
	Receiver    string `json:"receiver,omitempty"`
	On          string `json:"on,omitempty"`
}

// ReceiverDestination は、レシーバーの送り先（リプライを受ける先・届かなかった結果を受ける先）
type ReceiverDestination struct {
	Receiver string `json:"receiver"`
	On       string `json:"on,omitempty"`
}

// Payload は、アクションが送る matomezu ペイロード 1 通（送り手はアクター）。ワークルーム宛てなら Text と ReplyReceiver、レシーバー宛てなら ID・Args・Undelivered
type Payload struct {
	To            Destination          `json:"to"`
	Text          string               `json:"text,omitempty"`
	NoRecipient   string               `json:"noRecipient,omitempty"` // 届けられないとき: refuse（空のとき）はバルクを断る、skip はその 1 通を送らない、report は送らずに行った AI に結果の知らせで伝える
	ReplyReceiver *ReceiverDestination `json:"replyReceiver,omitempty"`
	ID            string               `json:"id,omitempty"`
	Args          json.RawMessage      `json:"args,omitempty"`
	Undelivered   *ReceiverDestination `json:"undelivered,omitempty"`
	Assets        []string             `json:"assets,omitempty"`    // レシーバー宛ての 1 通が添えるアセットの id（ほかのホストへ送るときは、受けるホストがこのホストから取る）
	CarryFile     string               `json:"carryFile,omitempty"` // レシーバー宛ての 1 通が添える運搬ファイルの id（受けるホストが、中の物が指すアセットごと取る）
	Plugin        string               `json:"plugin"`              // それを返したアクションのプラグイン（core が添える）
}

// Received は、レシーバーを、届いた 1 通から行うときの、その 1 通（core の Received）
type Received struct {
	Envelope  string        `json:"envelope"`
	From      PayloadSender `json:"from"`
	InReplyTo string        `json:"inReplyTo,omitempty"`
	Plugin    string        `json:"plugin"` // そのレシーバーを名指した 1 通を返したアクションのプラグイン
}

// PayloadSender は、レシーバーが受けた 1 通の送り手（Kind は user・ai・matomezu。ai なら Workroom にワークルームの名前。ほかのホストから届いた物は HostID にそのホストの id）
type PayloadSender struct {
	Kind     string `json:"kind"`
	Workroom string `json:"workroom,omitempty"`
	HostID   string `json:"hostId,omitempty"`
}

// RowChange は、変わったページ・フォルダ 1 つ（Row は新しい本文。無くなったなら Removed）
type RowChange struct {
	ID      string          `json:"id"`
	Row     json.RawMessage `json:"row,omitempty"`
	Removed bool            `json:"removed,omitempty"`
}

// AIEditTicketChange は、アクションが返した AI 編集チケットの変え方。Subject はそれを返したアクションの対象の種類で、Key でその種類の中の 1 つを見分け（郵便の id など）、ブック Book の AI 編集チケットを
// 作る（open）・閉じる（closed）・失敗にする（failed。Changed は変わった・無くなった物の id）・郵便が消えたと記す（removed。
// Cause は消えたわけで、上限で消えた limit か、利用者が消した user）
type AIEditTicketChange struct {
	Subject string   `json:"subject"`
	Book    string   `json:"book"`
	Key     string   `json:"key"`
	Outcome string   `json:"outcome"`
	Changed []string `json:"changed,omitempty"`
	Cause   string   `json:"cause,omitempty"`
}

// MaxTimeoutSec は、アクションを待つ秒数の上限。待つ間は Engine（と、その上の Hub）の鍵を持ったままなので、止まらない処理に全員が巻き込まれないよう上限を持つ
const MaxTimeoutSec = 60

// KindTimedOut は、待つ秒数を超えて打ち切った断りの種類（土台の種類。web/src/core/perform-refusals.ts の TIMED_OUT と同じ値）
const KindTimedOut = "timed-out"

// DefaultTimeoutSec は、アクションを待つ秒数の標準（in.TimeoutSec が 0 のとき）
const DefaultTimeoutSec = 5

// runTick は、アクションが走った時間を数える刻み
const runTick = 100 * time.Millisecond

// runTickMax は、1 回の刻みで走った時間に足す上限。刻みが大きく遅れたのは、プロセスが丸ごと止まっていた（スリープ・VM の一時停止など）からなので、その間は数えない。
// ほかのプロセスと CPU を取り合って遅くなった分は、刻みが遅れないので数える
const runTickMax = 250 * time.Millisecond

// runStep は、前の刻みから実時間で gap 過ぎたときに、走った時間に足す分
func runStep(gap time.Duration) time.Duration { return min(gap, runTickMax) }

// interruptAfterRun は、走った時間（プロセスが丸ごと止まった間を除く）が limit を超えたら vm を打ち切る見張りを始め、止める関数を返す。
// 止める関数は見張りが終わるのを待つので、そのあとに打ち切りが届く事は無い
func interruptAfterRun(vm *goja.Runtime, limit time.Duration) (stop func()) {
	quit, done := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(done)
		tick := time.NewTicker(runTick)
		defer tick.Stop()
		last, ran := time.Now(), time.Duration(0)
		for {
			select {
			case <-quit:
				return
			case <-tick.C:
				now := time.Now()
				ran += runStep(now.Sub(last))
				last = now
				if ran >= limit {
					vm.Interrupt("timeout")
					return
				}
			}
		}
	}()
	return func() {
		close(quit)
		<-done
	}
}

// Perform はアクションを行う。走った時間（プロセスが丸ごと止まった間を除く）が in.TimeoutSec を超えたら、打ち切って断る（変更は反映しない）
func (e *Engine) Perform(in Input) (out Output, err error) { return e.PerformWith(in, nil) }

// Source は、アクションを行っている間にエンジンがレコードを引く口: 種類 subject の id の 1 件（無ければ false）と、
// 索引キーの条件 where（engine.js が渡す JSON の並び）に合うかもしれないレコード（id → 見つかった物。合わない物が混ざってよく、絞るのはエンジン）。
// 読む物を関数で宣言したアクションと、レコードが指す先・同じ種類のほかのレコードを引くのに使う（アノテーションの口は、消えたワークルームを送り先に持つ物を消すのに使う）
type Source interface {
	Record(subject, id string) (json.RawMessage, bool)
	// HasRecord は、種類 subject の id のレコードが在るか（中身を引かずに答える）
	HasRecord(subject, id string) bool
	// Page は、書庫のページ id の本文（無ければ false）。形が描くのに使うほかのページ（drawsFrom）を引くのに使う
	Page(id string) (json.RawMessage, bool)
	Find(subject string, where json.RawMessage, keysOnly bool) map[string]SourceFound
	// 全部のページのアノテーション（ページの id → 並び。読めない物のフォルダの中のページも）。ワークルームが消えた書き込みでだけ引く
	Annotations() map[string]json.RawMessage
	// RecordAnnotations は、種類 subject の id のレコードのアノテーションの並び（無ければ nil）
	RecordAnnotations(subject, id string) json.RawMessage
	// AllRecordAnnotations は、アノテーションの有るレコードの全部の並び。ワークルームが消えた書き込みでだけ引く
	AllRecordAnnotations() []RecordAnnotations
	// BookAnnotations は、ブックかブックの外のバインダ id のアノテーションの並び（無ければ nil）
	BookAnnotations(id string) json.RawMessage
	// AllBookAnnotations は、アノテーションの有るブック・ブックの外のバインダの全部（id → 並び）。ワークルームが消えた書き込みでだけ引く
	AllBookAnnotations() map[string]json.RawMessage
	// HasAsset は、アセット id がこのホストに在るか。書き込みで新しく指したアセットが無ければ、その書き込みを断るのに使う
	HasAsset(id string) bool
	// HasCarryFile は、運搬ファイル id がこのホストに在るか。CarryFile はその中身（無い・引けなければ空）
	HasCarryFile(id string) bool
	CarryFile(id string) string
}

// RecordAnnotations は Output の、レコード 1 件のアノテーションの並びの置き換え
type RecordAnnotations struct {
	Subject     string          `json:"subject"`
	ID          string          `json:"id"`
	Annotations json.RawMessage `json:"annotations"`
}

// SourceFound は Source が探して見つけたレコード 1 件: 中身（keysOnly なら無い）と、置き場所が持っている索引キーの値
type SourceFound struct {
	Record json.RawMessage `json:"record,omitempty"`
	Keys   map[string]any  `json:"keys"`
}

// PerformWith は、レコードを引く口 src を渡して Perform する（src が nil なら、in の Records だけで行う）
func (e *Engine) PerformWith(in Input, src Source) (out Output, err error) {
	if in.TimeoutSec < 0 || in.TimeoutSec > MaxTimeoutSec {
		return Output{OK: false, Reason: "bad-args", Detail: fmt.Sprintf("timeoutSec must be 1 to %d", MaxTimeoutSec)}, nil
	}
	seconds := in.TimeoutSec
	if seconds == 0 {
		seconds = DefaultTimeoutSec
	}
	in.PageKeys, in.FolderKeys = rowKeys(in.Pages), rowKeys(in.Folders)
	rows := keyedRows(in.PageKeys, in.Pages, in.FolderKeys, in.Folders)
	in.Pages, in.Folders = nil, nil // 本文は渡さず、エンジンが覚えに無い行だけを matomezuHostRows で引く
	b, err := json.Marshal(in)
	if err != nil {
		return Output{}, err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	e.source, e.rows = src, rows
	defer func() { e.source, e.rows = nil, nil }()
	stop := interruptAfterRun(e.vm, time.Duration(seconds)*time.Second)
	defer func() {
		stop()
		e.vm.ClearInterrupt()
	}()
	defer func() {
		if r := recover(); r != nil {
			var stopped *goja.InterruptedError
			if re, ok := r.(error); ok && errors.As(re, &stopped) {
				out, err = Output{OK: false, Reason: "refused", Kind: KindTimedOut, Detail: fmt.Sprintf("timed out after %d seconds; nothing was changed", seconds)}, nil
				return
			}
			err = fmt.Errorf("engine: %v", r)
		}
	}()
	if err := json.Unmarshal([]byte(e.perform(string(b))), &out); err != nil {
		return Output{}, err
	}
	return out, nil
}

// rowKeys は、行の並び rows と同じ順の、本文のバイト列のハッシュ（中身は読まない）
func rowKeys(rows []json.RawMessage) []string {
	keys := make([]string, len(rows))
	for i, r := range rows {
		sum := sha256.Sum256(r)
		keys[i] = hex.EncodeToString(sum[:16])
	}
	return keys
}

// ActionNeeds は、アクション action が対象にする種類（レコードが対象でなければ Subject が空）と、
// 引数 args（perform の args の JSON。無ければ空）から答えた読むだけの物（ブック・ブックの外のバインダ・ページ）の id と、書庫からは名前だけを読むかを返す
func (e *Engine) ActionNeeds(action string, args json.RawMessage) (needs ActionNeeds, err error) {
	defer e.lock(&err)()
	err = json.Unmarshal([]byte(e.needs(action, string(args))), &needs)
	return needs, err
}

// ActionIDPaths は、アクション action の引数 args の中の、id の入る所の道（キーか、並びの中の番号。idRef の印の所と、許可スコープが名乗る引数）。
// 常駐が、AI の送った id の先頭 8 文字を完全な id に直す所と、断る所を分けるのに引く（web/src/engine/id-refs.ts）
func (e *Engine) ActionIDPaths(action string, args json.RawMessage) (paths [][]any, err error) {
	defer e.lockTimed(&err)()
	err = json.Unmarshal([]byte(e.idPaths(action, string(args))), &paths)
	return paths, err
}

// Awaited は、送り先の AI の応えを新しく待つようになったアノテーション 1 つ: 送り先のワークルームの id、付いている所、アノテーション
type Awaited struct {
	Workroom   string          `json:"workroom"`
	Page       string          `json:"page"`             // 付いているページ（レコード・ブックに付いた物は空）
	Record     *RecordRef      `json:"record,omitempty"` // 付いているレコード（ほかに付いた物は無い）
	Book       string          `json:"book,omitempty"`   // 付いているブックかブックの外のバインダ（ほかに付いた物は空）
	Annotation json.RawMessage `json:"annotation"`
}

// AwaitingEnded は、送り先の AI の応えを待たなくなった（読まれた・送り先が変わった・消えた）アノテーション 1 つ: 付いている所（Awaited と同じ）と、アノテーションの id
type AwaitingEnded struct {
	Page   string     `json:"page"`
	Record *RecordRef `json:"record,omitempty"`
	Book   string     `json:"book,omitempty"`
	ID     string     `json:"id"`
}

// RecordRef は、レコード 1 件の種類と id
type RecordRef struct {
	Subject string `json:"subject"`
	ID      string `json:"id"`
}
