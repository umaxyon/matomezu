// フォローステップ: ある種類のレコード（ほかのプラグインの物でもよい）が変わったら、その前と後を受けて、自分のプラグインの物の変わりと、送る常駐メッセージを返す口。
// ブック・ページを見るフォローステップ（EntryFollowStepDef）は、アクションが変えたブック・ページ（あるバックヤードの物か、あるタイプのページ）の前と後を受ける。
// 送ったアノテーションを見るフォローステップ（SentFollowStepDef）は、送り先を持つアノテーションを足した・送り直した・送り先を変えた事を 1 件ずつ受ける（アノテーションが対象のアクションでも当たる）。
// 待たなくなったアノテーションを見るフォローステップ（AwaitingEndedFollowStepDef）は、送り先の AI の応えを待つアノテーションを読んだ・消した・送り先を変えた事を 1 件ずつ受ける。
// perform が、レコード・ブック・ページを変えたアクションのあとに、同じアクションの変わりとして当てる（同じトランザクション。画面がその場で行うときも、常駐が行うときも同じ。
// 元に戻す・やり直すも、書庫のアクションなので同じに当たる）。
// 応じる側は断れない（返すだけ）。応じた変わりは、きっかけのアクションのアクターの認可ステップには止められない（followed を持つ認可ステップだけがかかる）。
// フォローステップが書く種類を、ほかのフォローステップが見てもよい（依る順に当てる）が、自分に返ってくる鎖は台帳アセンブルで断る。
// ステップは自分が返した変わりには応じない（自分が書く種類を自分で見てよい）
import type { Actor } from "../actor"
import type { Annotation } from "../annotation"
import type { FollowStepExtras, SubjectExtras, SubjectId } from "../catalog"
import type { CoreCatalog } from "../core-catalog"
import type { BookFolder, WorkKey } from "../folders"
import type { NO_RECORD, REMOVED } from "../records"
import type { AnyPage, Book } from "../schema/book"
import type { ActionContext, LibraryAIEditTicketChange, OtherRecord, RecordOf, RecordRead } from "./action"

// 応じる変わり 1 つ: 種類 subject の id のレコードが、before（作ったなら none）から after（消したなら removed）に変わった
export interface FollowedChange<W extends SubjectId = SubjectId> {
  subject: W
  id: string
  before: RecordOf<W> | typeof NO_RECORD
  after: RecordOf<W> | typeof REMOVED
}

// 応じる側が受ける文脈: きっかけのアクションの時点・日付・id の振り方と、読む物（reads が答えた物）。アクターは渡さない（アクターで結果を変えない）
export type FollowContext = Pick<ActionContext, "catalogValue" | "lang" | "now" | "today" | "newId" | "naming"> &
  Required<Pick<ActionContext, "records" | "keys">> & {
    catalog: CoreCatalog
    // 読む物に書いた種類のレコードを id で 1 件読む（無ければ none）
    record(subject: string, id: string): unknown
  }

// インポートで応じる側が受ける文脈: 読む物（reads が答えた物を、インポートで書いたあとの値で）だけ
export type ImportFollowContext = Pick<FollowContext, "catalog" | "records" | "keys" | "record">

// バックヤードの中のブックの名前を直す事（BackyardFollow の retitle）
export type BackyardRetitle = Extract<BackyardFollow, { does: "retitle" }>

// 見る種類を、名前でなく、対象の定義の拡張ポイントのメソッドで指す形（台帳アセンブルで、そのメソッドを持つ種類の全部に解く。無ければどれも見ない）
export interface WatchesHaving {
  having: keyof SubjectExtras & string
}

export interface FollowStepDef<W extends SubjectId = SubjectId> extends FollowStepExtras {
  watches: W | WatchesHaving // 見る種類
  // 書く種類（自分のプラグインの種類だけ。番号を振る種類は、作れないが、直す・消すはできる）
  writes: readonly SubjectId[]
  // 中を書くバックヤード（自分のプラグインが定義したバックヤードだけ。BackyardFollow）
  backyards?: readonly string[]
  // 読む物（変わりごとに答える。アクションの reads と同じ形）。読み口は、きっかけのアクションと、それまでに応じた変わりのあとの値を返す
  reads?(change: FollowedChange<W>, catalog: CoreCatalog): readonly RecordRead[]
  // 変わり change に応じて変える物: レコード（writes の種類だけ）と、バックヤードの中の物（backyards のバックヤードだけ）と、送る常駐メッセージ
  follow(change: FollowedChange<W>, ctx: FollowContext): FollowOut
  // プロジェクトのインポートで、元のレコード（見る種類の物）のフィールドを直したとき、ファイルの値から直した値への変わり change に応じて、
  // バックヤードのブックの名前を直す物（backyards のバックヤードだけ）。書かなければ、インポートでは応じない（follow はインポートでは応じない）
  onImport?(change: FollowedChange<W>, ctx: ImportFollowContext): readonly BackyardRetitle[]
}

// ブック・ページを見る形: バックヤード booksIn に直に在るブックと、その中のページ（前か後に在れば当たる）か、
// どこに在っても、タイプが pagesOfType のページ（前か後のタイプが当たれば当たる。バインダは中のページのタイプで拾う）
export type EntryWatch = { booksIn: string } | { pagesOfType: string }

// ブック・ページの変わりの種類: 作った（made）・中身（content。ページはアイテムなど名前のほか、ブックは並び）・名前（title）・
// 置き場（place。入れているフォルダか、ゴミ箱の中か。ブックごとゴミ箱に入れたときの中のページも）・消えた（removed。完全に消えた。ゴミ箱に入れたのは place）
export type EntryChangeKind = "made" | "content" | "title" | "place" | typeof REMOVED

// ブック・ページの置き場: 入れているフォルダ folder、入っているブック book（ブックの外のページと、ブックそのものは無い）、
// ブックが直に在るバックヤード backyard（ページは入っているブックの物）、ゴミ箱の中（何段下でも）か
export interface EntryPlace {
  folder: string
  book?: string
  backyard?: string
  inTrash: boolean
}

// 応じるブック・ページの変わり 1 つ: before（作ったなら none）から after（完全に消えたなら removed）へ。place も同じ。
// ページは中身まで（アクションを行う前に、変えうるページの中身を持っている）
export type FollowedEntryChange =
  | {
      entry: "book"
      id: string
      kinds: readonly EntryChangeKind[]
      before: BookFolder | typeof NO_RECORD
      after: BookFolder | typeof REMOVED
      placeBefore: EntryPlace | typeof NO_RECORD
      placeAfter: EntryPlace | typeof REMOVED
    }
  | {
      entry: "page"
      id: string
      kinds: readonly EntryChangeKind[]
      before: AnyPage | typeof NO_RECORD
      after: AnyPage | typeof REMOVED
      placeBefore: EntryPlace | typeof NO_RECORD
      placeAfter: EntryPlace | typeof REMOVED
    }

// ブック・ページを見るフォローステップ。書く物・返す物・読む物は FollowStepDef と同じ。
// フォローステップがバックヤードの中に行った事（BackyardFollow）には応じない（きっかけは、アクションが変えたブック・ページだけ。アノテーションを送った事は SentFollowStepDef が見る）
export interface EntryFollowStepDef extends FollowStepExtras {
  watches: EntryWatch
  writes: readonly SubjectId[]
  backyards?: readonly string[]
  reads?(change: FollowedEntryChange, catalog: CoreCatalog): readonly RecordRead[]
  follow(change: FollowedEntryChange, ctx: FollowContext): FollowOut
}

// 送ったアノテーションを見る形（keepsRecipient にかける物と同じ物に応じる）
export interface SentAnnotationsWatch {
  sentAnnotations: true
}

// アノテーションの付いている所: ページなら、そのページと、ページを直に入れているフォルダ folder（ブックかバインダ。どこにも入っていなければ無い）。
// レコードなら種類と id。ブックのアノテーションなら、そのブックか、ブックの外のバインダの id
export type AnnotatedOn = { page: string; folder?: string } | { subject: string; record: string } | { book: string }

// 応じる、送ったアノテーション 1 つ: 送った者 by（アクションのアクター）と、送り先のワークルーム workroom と、送った後のアノテーション annotation と、付いている所 on
// （AnnotatedOn）
export interface FollowedSentAnnotation {
  by: Actor
  workroom: string
  annotation: Annotation
  on: AnnotatedOn
}

// 送ったアノテーションを見るフォローステップ。書く物・返す物・読む物は FollowStepDef と同じ。
// 応じるのは、アクション（アノテーションが対象の物も）が送った物だけ（読んだ・消えたアノテーションと、フォローステップが応じて変えたアノテーションには応じない）
export interface SentFollowStepDef extends FollowStepExtras {
  watches: SentAnnotationsWatch
  writes: readonly SubjectId[]
  backyards?: readonly string[]
  reads?(change: FollowedSentAnnotation, catalog: CoreCatalog): readonly RecordRead[]
  follow(change: FollowedSentAnnotation, ctx: FollowContext): FollowOut
}

// 送り先の AI の応えを待つアノテーションが、待たなくなった事を見る形（読んだ・消えた・送り先を変えた。keepsRecipient にかける物の裏返し）
export interface AwaitingEndedWatch {
  awaitingEnded: true
}

// 応じる、待たなくなったアノテーション 1 つ: アクター by と、待っていた送り先のワークルーム workroom と、前のアノテーション before（待っていた物）と、
// 後のアノテーション after（残って待たなくなった物か、送り先を変えた物。消えたなら removed）と、付いている所 on（FollowedSentAnnotation と同じ）
export interface FollowedAwaitingEnded {
  by: Actor
  workroom: string
  before: Annotation
  after: Annotation | typeof REMOVED
  on: AnnotatedOn
}

// 待たなくなったアノテーションを見るフォローステップ。書く物・返す物・読む物は FollowStepDef と同じ。
// 応じるのは、アクションが待たなくした物だけ（ページの物が消えた・ページが無くなったので消えた物も。フォローステップが応じて変えたアノテーションには応じない）
export interface AwaitingEndedFollowStepDef extends FollowStepExtras {
  watches: AwaitingEndedWatch
  writes: readonly SubjectId[]
  backyards?: readonly string[]
  reads?(change: FollowedAwaitingEnded, catalog: CoreCatalog): readonly RecordRead[]
  follow(change: FollowedAwaitingEnded, ctx: FollowContext): FollowOut
}

// 応じる側が返す物（変えないなら空）。aiEditTickets は、writes に書いた種類の AI 編集チケットの変え方（種類を添える。書庫が対象のアクションと同じ形。
// きっかけのアクションが返したチケットのあとに、応じた順に当てる）
export interface FollowOut {
  records?: readonly FollowedRecord[]
  aiEditTickets?: readonly LibraryAIEditTicketChange[]
  backyard?: readonly BackyardFollow[]
  hostMessages?: readonly HostMessage[]
}

// バックヤード backyard の中の、workKey が key のブックに行う事: そのブックを完全に消す（purge。ゴミ箱にも元に戻すにも入れない）か、
// そのブックのページのアノテーションを全部消す（clear-annotations）か、そのブックの名前を title にする（retitle。1 字以上。今と同じなら変えない）。
// そのブックが無ければ何もしない。
// make は逆に、そのブックが無ければ book（名前は 1 字以上・ページを 1 枚以上持つ。id は newId で振った物）をバックヤードに置き、在れば何もしない（何度行っても同じ結果）
export type BackyardFollow =
  | { backyard: string; key: WorkKey; does: "purge" | "clear-annotations" }
  | { backyard: string; key: WorkKey; does: "retitle"; title: string }
  | { backyard: string; key: WorkKey; does: "make"; book: Book }

// 常駐メッセージ 1 通: 送り先のワークルームの id と文（AI に見せる英語）。送り手は常駐で、アクターに関わらず送る。
// 常駐は、アクションバルクが通ったときだけ送り、送り先に参加の確定した参加者がいないときと、送り先が行った参加者のワークルームのときは送らない
// briefing を書けば、常駐が書き込みのあとに、送り先のワークルームの AI の参加の文のうち、ワークルームの役で変わる部分（role）か今の作業の行（work）をその時点で組んで本文に続ける。
// request を "actor" にすれば、アクターの頼みを伝える 1 通で、常駐は、行ったのが窓の利用者か利用者の選んだ管理者のワークルームの AI のときだけ、利用者の頼みの印を付ける。
// ifReplaced を書けば、まだ渡していないうちに、同じプラグインが同じワークルームに同じ事（about。プラグインが決める鍵）の 1 通をまた送ったとき、常駐は前の 1 通を渡さず、その text だけを後の 1 通の前の別の行に置く（後の 1 通に利用者の頼みの印が付いても、この行には付かない）
export interface HostMessage {
  workroom: string
  text: string
  briefing?: "role" | "work"
  request?: "actor"
  ifReplaced?: { about: string; text: string }
}

// 送る常駐メッセージ 1 通と、それを返したフォローステップのプラグイン plugin（土台が付ける。常駐は AI に届く行に出どころとして出す）
export interface OwnedHostMessage extends HostMessage {
  plugin: string
}

// 応じる側が変えるレコード 1 件（record は新しいレコードか、消すなら removed）
export type FollowedRecord = Extract<OtherRecord<SubjectId>, { subject: SubjectId }>
