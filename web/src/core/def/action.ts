// アクションの定義: できること（動詞）。データを変える入口はアクションだけで、画面の操作も AI の操作も同じものを通る。
// run は新しい値と結果（作ったものの id など）を返す純粋な関数。対象に合わなければ、何が合わないかを添えて断る（Declined）

import { z } from "zod"
import { type Actor, isUser } from "../actor"
import type { AnnotationsOn } from "../annotation"
import type {
  ActionExtras,
  AnnotationId,
  ItemId,
  PresentationId,
  SubjectId,
  SubjectTable,
  UserSettingId,
} from "../catalog"
import { keptFor } from "../catalog-kept"
import type { CoreCatalog } from "../core-catalog"
import type { Naming } from "../entry-titles"
import type { Library } from "../folders"
import type { RowOfKind } from "../held-records"
import type { HostRole } from "../hosts"
import type { Lang, MessageKey } from "../i18n/i18n"
import type { WaitLongRole } from "../participant"
import type { ItemPage } from "../placed"
import type { Condition, ConditionOf, KeyValuesOf } from "../record-keys"
import type { NO_RECORD, REMOVED, Records } from "../records"
import type { Book, StageLineup } from "../schema/book"
import type { Settings } from "../settings"
import { type PageTypeDef, placeableOf } from "./page-type"
import type { Payload, Received, Receives, ReceivesFrom } from "./payload"
import {
  type AnyLibraryScope,
  type AnyPagePermissionScope,
  type AnyPermissionScope,
  type AnySettingsScope,
  type LibraryScope,
  type PagePermissionScope,
  type PermissionScope,
  type SettingsScope,
  scopeIdArgsShape,
} from "./permission-scope"

// 対象ごとの、アクションが受け取って返すデータ。library は書庫（ページの行と、フォルダの行。core/folders.ts）、settings は利用者の設定で、
// この 2 つのアクションを使えるかはコントロールセンターが決める。page はページ 1 枚（その中身だけを変える。並びとほかのページは変えない）。
// annotations はページ 1 枚か、レコード 1 件のアノテーション（core/annotation.ts）で、使えるかは、ページなら page と同じくそのページのタイプが、レコードならその種類の対象の定義（annotations）が決める
interface Subjects {
  library: Library
  book: Book
  page: ItemPage
  settings: Settings
  annotations: AnnotationsOn
}

// 土台が持つ対象の名前（対象の定義が足した種類は、その id が対象の名前になる）
export const BASE_TARGETS: readonly string[] = ["library", "book", "page", "settings", "annotations"]
export type ActionTarget = keyof Subjects | SubjectId

// AI が参加を頼むときに matomezu が行う役（アクションの定義の runsWhenAIJoins の値）。
// make-participant: 参加者を作る（引数の名前は core/participant.ts の JOIN_ARG_NAMES）。rejoin-participant: 受け入れ済みの参加者の頼み直しを、その参加者のレコードに書く（引数の名前は JOIN_ARG_NAMES）。
// accept-participant: 開発用の再参加の承認（配る実行ファイルには無い口）で、常駐が作った参加者をワークルームに受け入れる（引数の名前は core/participant.ts の ACCEPT_ARG_NAMES）
// remember-model: 参加後に届いたモデル名（model）を参加者の id で受けて残す
type JoinRole = "make-participant" | "rejoin-participant" | "accept-participant" | "remember-model"

// 対象の定義の種類 T のレコード 1 件（形は定義の record）
export type RecordOf<T extends string> = T extends keyof SubjectTable
  ? SubjectTable[T] extends { record: infer R extends z.ZodType }
    ? z.output<R>
    : never
  : never
// 窓が画面に描く、種類 T のレコード 1 件（中身を持っていないことがあるので、後読みフィールドは無い）
export type RecordRowOf<T extends string> = T extends keyof SubjectTable
  ? SubjectTable[T] extends { record: z.ZodType }
    ? RowOfKind<SubjectTable[T]>
    : never
  : never
// アクションが受け取る対象: 土台の対象はそのデータ、種類の対象は指したレコードか、新しく作るときの none
export type SubjectData<T extends ActionTarget> = T extends keyof Subjects
  ? Subjects[T]
  : T extends SubjectId
    ? RecordOf<T> | typeof NO_RECORD
    : never
// アクションが返す新しい対象: 土台の対象はそのデータ、種類の対象は新しいレコードか、消すときの removed
type SubjectNext<T extends ActionTarget> = T extends keyof Subjects
  ? Subjects[T]
  : T extends SubjectId
    ? RecordOf<T> | typeof REMOVED
    : never

// レコードが対象のアクションが読む物 1 つ: id で 1 件か、索引キーの条件 where に合う全部（keysOnly なら、その id と索引キーの値だけで、中身は読まない）。
// 種類を問わない形（core が引くときに使う）。アクションが書くのは、下の RecordRead
export type AnyRecordRead =
  | { subject: string; id: string }
  | { subject: string; where: readonly Condition[]; keysOnly?: true }
// アクションの reads が答える読む物（種類ごとに、宣言した索引キーの名前と値の型だけを条件に書ける）
export type RecordRead = {
  [S in SubjectId]: { subject: S; id: string } | { subject: S; where: readonly ConditionOf<S>[]; keysOnly?: true }
}[SubjectId]

// アクションの宛先: ブックの id か、ページの id か、レコード（対象の定義が足した種類のデータ）の id。
// subject は、アノテーションが対象のアクションを、レコードのアノテーションに行うときのレコードの種類（record と一緒に書く。ほかの対象のアクションでは書かない）
export type ActionOn = { book: string } | { page: string } | { record: string; subject?: string }

// 宛先のページ（on.page）を要る対象か（ページと、ページのアノテーション）
export type PageTarget = "page" | "annotations"
export const isOnPage = (target: ActionTarget | undefined): boolean => target === "page" || target === "annotations"
// ステージエントリの中の物を変える対象か（ブック・ページ・ページのアノテーション。使えるかを、ページのタイプと認可ステップが、開いているステージエントリで決める）
export const isInOutermost = (target: ActionTarget | undefined): boolean => target === "book" || isOnPage(target)

// インスタンスにコントロールセンターが無いときの、controlCenter の値
export const NO_CONTROL_CENTER = "none"

export interface ActionContext {
  catalog: CoreCatalog // 使う機能台帳（アクション・ページのタイプ・紙など）
  // インスタンスのコントロールセンターの定義の id（書庫と設定が対象のアクションを許すかは、これが決める）。無ければ NO_CONTROL_CENTER で、断る
  controlCenter: string | typeof NO_CONTROL_CENTER
  lang: Lang
  newId(): string // ブック・ページ・アイテムの id のもとを振る（重ならない値。行い直すときは、先に行ったときと同じ値を同じ順に返す）
  // 行った時点（UTC の ISO 8601。例 2026-10-26T03:04:05.678Z）。最初に行った所（画面、AI ならホスト）が 1 回だけ決め、行い直しでも同じ値。
  // アクションは時刻や乱数を直に使わず、これと today と newId だけを使う（同じ入力なら同じ結果）
  now: string
  // 日付（now の時点の、利用者の暦の日付。YYYY-MM-DD）。now と同じく最初に行った所が 1 回だけ決め、行い直しでも同じ値
  today: string
  // 許可スコープがページ 1 枚ごとに問う形（pages と denied）のアクションに、名指したページがブックにあるときだけ在る: 名指したページのうち、認可ステップにもページのタイプにも止められなかったページの id（ブックのページの順）
  permittedPages?: readonly string[]
  // エントリの名前を引く決まり（利用者の設定の言語。performIn が状態の設定から、どの対象のアクションにも入れる）。名前は core/entry-titles.ts の titleOf などに渡して引く
  naming: Naming
  // アクションが readsSettings に書いた利用者の設定の項目の値（値が無いか形に合わなければ既定）。readsSettings を書かないアクションには無い。
  // 書いていない項目を引けば undefined（AI に見せない項目に、アクションの結果を通して触れさせないため）
  setting?(id: string): unknown
  // base が始めた窓の中だけの書き込みの間に、その窓で行っているか（store だけが入れ、run に届くのは windowOnly のアクションだけ）
  inWindowOnly?: true
  actor: Actor // アクター（利用者か AI か。AI には userOnly のアクションとロックを外すことを断る）
  // レコードが対象のアクションが読むだけの書庫（アクションの readsLibrary が答えた物だけ。ほかのアクションには無い）。
  // "meta" と答えたら、ページメタだけのページと並びの全部（隠しページは除く）。id の並びなら、その物のステージエントリの中身と、それが入っているフォルダ
  library?: Library
  // レコードが対象のアクションが読むだけの、アクションの reads が答えたレコード（種類の id → id → レコード。ほかの対象のアクションには無い）
  records?: Readonly<Records>
  // レコードが対象のアクションが、索引キーだけ読むと宣言した物（reads の keysOnly。種類の id → id → 索引キーの値。中身は読まない）
  keys?: { readonly [S in SubjectId]?: Readonly<Record<string, KeyValuesOf<S>>> }
  // レコードが対象のアクションが、読む物に書いた種類（reads が答えた種類）のレコードと、宛先のレコードが指す先（対象の定義の refers）を、id で 1 件読む（無ければ none）。
  // 読んだ索引キーから相手を決めて、その中身を読むのに使う（引数からは決まらない相手。どちらでもない物は読めず none）。
  // 書庫が対象のアクションでは、readsSubjects に書いた種類のレコードを読む（ほかは none）
  record?(subject: string, id: string): unknown
  // 書庫が対象のアクションが、readsSubjects に書いた種類のレコードのうち、索引キーの条件 where に合う物を読む（ほかの種類は空。ほかの対象のアクションには無い）
  find?(subject: string, where: readonly Condition[]): readonly unknown[]
  // carryFiles に "reads" を書いたアクションが、readsSubjects に書いた種類のレコード 1 件の指す運搬ファイルの中身を読む（指していない・無ければ undefined。ほかのアクションには無い）
  carryFile?(subject: string, id: string): string | undefined
  // 番号を振る種類（対象の定義の numbered）のアクションが、宛先の種類の区切り scope の次の番号を受け取る。常駐が決めた値で、使い回さない（ほかのアクションには無い）
  number?(scope: string): number
  // レコードか書庫が対象のアクションが、writes に書いた番号を振る種類 subject の、区切り scope の次の番号を受け取る（決め方は number と同じ。
  // writes に番号を振る種類の無いアクションには無い。writes に書いていない・番号を振らない種類なら E136 の error）
  numberOf?(subject: string, scope: string): number
  // レシーバー（receives を書いたアクション）だけが、届いた 1 通から行うときに受ける（ほかのアクションと、届いた 1 通でない時には無い）
  received?: Received
  // 常駐が台帳の値ごとに行うときの値の id（呼び手の引数にはしない）
  catalogValue?: string
  // 利用者トリガートークのときに行うアクション（runsWhenUserTalks）だけが受ける、利用者が話した AI の入っているワークルームの id
  // （話した AI がワークルームに入っていなければ NO_WORKROOM。ほかのアクションには無い）
  talkedWorkroom?: string
  // 隠しページ抜きの書庫を受ける、書庫が対象のアクションだけが受ける: id のブックの隠しページ（run に渡す書庫には無い）に、タイプが wanted.type で、
  // wanted.fields のどのフィールドも同じ値の物が在るか（いつも置くページの欠けを数えるときに使う）。答えは在るかだけで、隠しページの行は渡さない
  hiddenPageIn?(book: string, wanted: HiddenPageWanted): boolean
  // 許可スコープに backyardPage を名乗る、隠しページにする・戻すアクションだけが受ける: core が素の書庫で解いた、名乗ったページの id
  namedPage?: string
}

// hiddenPageIn で在るかを問う隠しページ: タイプと、同じ値であってほしいフィールド（無ければタイプだけで見る）
export interface HiddenPageWanted {
  readonly type: string
  readonly fields?: Readonly<Record<string, unknown>>
}

// run が受ける文脈: 行う文脈に、アクションデリゲート（delegate。run の中で、手元の値にほかのアクションを行う・使えるかを問う口。決まりは ActionDelegate）を core が足した物
export type RunContext = ActionContext & { delegate: ActionDelegate }

// アクションデリゲートに渡す手元の値: ブックかその並び（ブックが対象のアクション。並びだけを受けるアクションは並びだけを変える）、
// ブックかその並びと、その中のページの id（ページが対象のアクション）、ページが対象のアクションの run が受けたページそのもの held（ページが対象のアクション。ブックの外のページも）。
// 書庫は手元の値にならない
export type DelegatedSubject = StageLineup | { book: StageLineup; page: string } | { held: ItemPage }
// 手元の値 S にアクションを行った後の値（ブックの中のページが対象なら、ページを書き戻したブックかその並び。ページそのものなら、行った後のページ）
type DelegatedNext<S extends DelegatedSubject> = S extends { held: ItemPage }
  ? ItemPage
  : S extends { book: infer B; page: string }
    ? B
    : S

// アクションデリゲートが行った答え: 行えば、行った後の値 next と run の結果 result と、run が振った id の数 newIds。
// 断れば、そのわけ: unknown（無いアクションか、ブック・ページが対象でない）・no-page（ブックに無いページ）・bad-args（引数が形に合わない）・
// not-allowed（その所で使えない）・refused（run が断った。declined は run が返した断り〈Declined〉）
export type Delegated<N> =
  | { ok: true; next: N; result: unknown; newIds: number }
  | { ok: false; reason: "unknown" | "no-page" | "bad-args" | "not-allowed" }
  | { ok: false; reason: "refused"; declined: Declined }

// アクションデリゲート（ctx.delegate）。手元の値（外のアクションと同じ種類の対象）に、ほかのアクションを行い、その所で使えるかを問う。
// core が、引数の形と、perform と同じ使えるか（ページのタイプと付く先・コントロールセンター・アクター）と、id の振り方を見る。
// ノーマライズステップ・認可ステップ・編集ロック・フォローステップはかけない（外のアクションの perform が 1 回かける）。
// 中のアクションの run には、レコードが対象のアクションだけが受ける物（読むだけの書庫・レコード・番号・届いた 1 通など）を渡さない
export interface ActionDelegate {
  // 手元の値 subject に、アクション id を引数 args で行った答え
  perform<S extends DelegatedSubject>(subject: S, id: string, args: unknown): Delegated<DelegatedNext<S>>
  // 手元の値 subject で、アクション id を引数 args で使えるか（引数が形に合わなければ使えない）
  allows(subject: DelegatedSubject, id: string, args: unknown): boolean
}

// AI 編集チケットの変え方。key で 1 つを見分け（郵便の id など）、ブックかページ book の AI 編集チケットとして、作る（open）・閉じる（closed）・失敗にする（failed。changed は
// 変わった・無くなった物の id）・郵便が消えたと記す（removed。cause は消えたわけ: 上限で消えた limit か、利用者が消した user）。
// 常駐は中を読まずに、そのとおりに残し、失敗と消えたことは次の利用者トリガートークのときに AI に渡す
export type AIEditTicketChange =
  | { book: string; key: string; outcome: "open" | "closed" }
  | { book: string; key: string; outcome: "failed"; changed?: readonly string[] }
  | { book: string; key: string; outcome: "removed"; cause: AIEditTicketRemovedCause }
export type AIEditTicketRemovedCause = "limit" | "user"
// 書庫が対象のアクションが返す AI 編集チケットの変え方: 宛先の種類が無いので、チケットの種類 subject を添える（アクションの定義の writes に書いた種類だけ）
export type LibraryAIEditTicketChange = AIEditTicketChange & { subject: SubjectId }

// レコードが対象のアクションが、宛先の 1 件のほかに変えるレコード 1 件（record は新しいレコードか、消すなら removed）。
// subject を省けば、対象の種類 T のレコード。別の種類のレコードは subject に種類の id を書く（アクションの定義の writes に書いた種類だけ）
export type OtherRecord<T extends SubjectId> =
  | { subject?: undefined; id: string; record: RecordOf<T> | typeof REMOVED }
  | { [S in SubjectId]: { subject: S; id: string; record: RecordOf<S> | typeof REMOVED } }[SubjectId]

export interface Done<T extends ActionTarget, R, Sc = "book", Tk = unknown> {
  next: T extends "book" ? RunSubject<T, Sc, Tk> : SubjectNext<T>
  result: R
  // レコードが対象のアクションが、宛先のほかに変えるレコード（同じ種類か、writes に書いた種類。宛先と合わせて RECORDS_MAX 件まで。全部が通るか、全部を断る）。
  // 書庫が対象のアクションも、writes に書いた種類のレコードを変えられる（種類は省けない。RECORDS_MAX 件まで）
  others?: T extends SubjectId
    ? readonly OtherRecord<T>[]
    : T extends "library"
      ? readonly Exclude<OtherRecord<never>, { subject?: undefined }>[]
      : never
  // レコードか書庫が対象のアクションが書ける、AI 編集チケットの変え方の並び（宛先と others の変えたレコードと同じ 1 回の書き込みで、順に当てる。
  // レコードが対象なら宛先の種類のチケット、書庫が対象なら変え方ごとに種類を書く）
  aiEditTickets?: T extends SubjectId
    ? readonly AIEditTicketChange[]
    : T extends "library"
      ? readonly LibraryAIEditTicketChange[]
      : never
  // レコードか書庫が対象のアクションが書ける、送る matomezu ペイロードの並び（Payload）
  payloads?: T extends SubjectId | "library" ? readonly Payload[] : never
  // リフレッシュリクエスト（RefreshRequest）。書庫が対象のアクションとレコードが対象のアクションが書ける
  refreshRequest?: T extends SubjectId | "library" ? RefreshRequest : never
}

// リフレッシュリクエスト: 行った AI の会話のクリアか会話のコンパクトを、このターンの終わりに頼む物。
// 会話のクリアの text は、空にしたあとの新しい会話に打つ英語の文。会話のコンパクトは文を持たない（コンパクトのあとは、常駐が参加を伝える文を渡し直す）。
// 返せるのは、アクターがワークルームに入っている AI のときだけで、1 つのアクションバルクに 1 つまで。
// 常駐は、アクションバルクが通ったときだけ行った参加者に覚え、AI のプログラムの部品が訊いたときに渡す（そのやり方を名乗っていない参加者なら、バルクごと断る）
export type RefreshRequest = { mode: typeof REFRESH_CLEAR; text: string } | { mode: typeof REFRESH_COMPACT }

// リフレッシュリクエストのやり方（会話のクリア・会話のコンパクト）。常駐の aiwire.RefreshClear・RefreshCompact と同じ値
export const REFRESH_CLEAR = "clear"
export const REFRESH_COMPACT = "compact"
export const REFRESH_MODES = [REFRESH_CLEAR, REFRESH_COMPACT] as const
export type RefreshMode = (typeof REFRESH_MODES)[number]

// run が断るときに、断った理由を添える値。declined は AI への説明に載る英語の文（ぶつかった相手や、代わりに入る所など。画面には出さない）。
// kind は断りの種類（プラグインの id の名前空間を付けた名前。土台の種類 title-taken など（TITLE_TAKEN）は名前空間を付けない）。画面が種類で知らせ方を変えるときに書く。断るときはいつも理由を添える（null は返せない）
export interface Declined {
  declined: string
  kind?: string
  message?: MessageKey // 画面に出す断りの文言（書けない選択肢に添えるなど。無ければ画面は自分の文言で知らせる）
}

// A は引数の形を通した後の値、I は渡す値（ArgsOf はこちら。省いてよい項目は I で省ける）
// 付く先: books はどのブックにも、pages はどのページにも（どちらもページのタイプに依らない。books はブックが対象のアクション、pages はページが対象のアクションが書く）。items はそのアイテムを置けるタイプのページ、presentations はそのプレゼンテーションのタイプのページ、
// slides は形だけの並び（ページの slide）を持つタイプのページ、annotations はそのアノテーションの種類を使えるタイプのページ。ページのタイプで決まる付く先（items・presentations・slides・annotations）を持つ、ブックが対象のアクションは、
// 許可スコープでページを名指す（どのページのタイプで決めるかが、そこで決まる。名指さなければ、books の付く先だけで決まる）
export interface ActionAttach {
  items?: readonly ItemId[]
  presentations?: readonly PresentationId[]
  slides?: true
  books?: true
  pages?: true
  annotations?: readonly AnnotationId[]
}

// run が受け取る対象: ブックが対象なら、ブック自身だけを変えるアクション（許可スコープ Sc が "book"）と、takesBook を書いたアクション（Tk が true）はブック、
// ほかは並び（StageLineup）。ページが対象ならページ
type RunSubject<T extends ActionTarget, Sc, Tk = unknown> = T extends "book"
  ? [Sc] extends ["book"]
    ? Book
    : [Tk] extends [true]
      ? Book
      : StageLineup
  : SubjectData<T>

// アクションがタイプ type のページに付くか（attach のどれかに当てはまるか）
export function attachedTo(def: Pick<ActionDef, "attach">, type: PageTypeDef): boolean {
  const a = def.attach
  if (!a) return false
  return (
    a.books === true ||
    a.pages === true ||
    (a.items?.some(id => placeableOf(type).includes(id)) ?? false) ||
    (a.presentations?.includes(type.presentation) ?? false) ||
    (a.slides === true && type.slide !== undefined) ||
    (a.annotations?.some(id => !type.annotations?.without?.includes(id as never)) ?? false)
  )
}

// 作るページのタイプが、まだ分からない（どれかのタイプのページを作る。ページを足す入口のボタンなど、タイプを選ぶ前の問い）
export const ANY_PAGE_TYPE = "any"

// ブックが対象・ページが対象・書庫が対象・利用者の設定が対象のアクションは、許可スコープを必ず書く（defineAction の型が求める）
// 許可スコープが "book"（ブック自身だけを変える）と書いたアクションの印: 定義の型に "book" を残す（ページのタイプが足す・外すアクションの id から外すのに使う。core/def/page-type.ts）
export type OnContainer<Sc> = Sc extends "book" ? { permissionScope: "book" } : unknown

export type ScopeRequired<T extends ActionTarget, A> = T extends "book"
  ? { permissionScope: PermissionScope<A> }
  : T extends "page"
    ? { permissionScope: PagePermissionScope<A> }
    : T extends "library"
      ? { permissionScope: LibraryScope<A> }
      : T extends "settings"
        ? { permissionScope: SettingsScope<A> }
        : unknown

// 窓を開いたときのアクション（ActionDef の runsAtWindowStart）が受ける、窓から決まる事。lang は窓の言語（その窓の ctx.lang と同じ値）
type WindowStart = { lang: Lang }

// 引数から読むブック・バインダ・ページの id を答える関数（表に並べるとき、引数の型を問わずに並べられるよう、メソッドの形で書く）
type EntriesOfArgs<A> = { entriesOf(args: A): readonly string[] }["entriesOf"]
// 引数と機能台帳から、書庫の読む物を答える関数（同じく、メソッドの形で書く）
export type LibraryRead = "meta" | { withContents: readonly string[] } | readonly string[]
type LibraryOfArgs<A> = { libraryOf(args: A, catalog: CoreCatalog): LibraryRead }["libraryOf"]
// 引数・アクター・宛先のレコードの id（作るときは undefined）から読む物を答える関数（同じく、メソッドの形で書く）
type ReadsOfArgs<A> = {
  readsOf(args: A, actor: Actor, on: string | undefined, catalog: CoreCatalog): readonly RecordRead[]
}["readsOf"]

export interface ActionDef<
  T extends ActionTarget = ActionTarget,
  A = unknown,
  R = unknown,
  I = unknown,
  Tt extends string = MessageKey,
  At extends ActionAttach | undefined = ActionAttach | undefined,
  Sc = unknown,
  Tk = unknown,
> extends ActionExtras {
  id: string // 本当の id。名前は「対象-動き」（例: page-add）
  title: Tt
  // ブック・ページ・アノテーションが対象のアクションの付く先。どれか 1 つに当てはまるタイプのブックで使える（無ければ、タイプの actions.add で選ばれたときだけ）
  attach?: At
  userOnly?: true // 利用者だけが行える（AI には断り、MCP 公開ツールの actions に出さない。core/inspect.ts のステップ）
  // ビジターの窓でも、その窓の中だけで行える（見え方だけを変えるアクション。ビジターの窓は常駐に送らず、窓を閉じるまで、常駐から読み直すたびに行い直す。
  // ほかのアクションは、ビジターには断る。core/inspect.ts のステップと store）
  visitorLocal?: true
  // 窓の中だけの書き込みの間だけ行える（ツアー用データを作るアクションなど）。始めるのは base で、ほかの間の窓・ビジターの窓・常駐は、いつも断る（core/perform-world.ts）。AI に見せない
  windowOnly?: true
  history?: false // 画面の履歴（Undo）に入れない（図の内容でなくブックの扱いを変えるアクション。ロックの掛け外しや、戻す・やり直すの置き直しなど）
  // 画面の履歴の戻す・やり直すの置き直し（書庫が対象）。消した物を在るように戻すので、足すページが隠しページでもよい（隠す・戻すの切り替えではない。perform-checks.ts の hidingDeclined）。
  // ビルトインプラグインだけが書ける（追加プラグインが書けば台帳アセンブルの error。E337）
  restores?: true
  // "alone" は、同じ同期の処理の中で行っても、ほかのアクションと別の、自分だけのアクションバルクにする（郵便の既読のように、ほかのアクションの成否と一緒に決めないレコードの変更。
  // 成否を共にすべき物〈変更提案郵便の反映と、反映したと郵便に残すアクションなど〉には書かない）。書かなければ、同じ処理のほかのアクションと 1 つのアクションバルクになる。種類が対象のアクションだけが書ける
  bulk?: T extends SubjectId ? "alone" : never
  // 利用者が行っても編集ロックで断る（ほかは AI のアクションだけを断る）。行うと、どこかの窓が編集ロックを掛けた物を変えるか消すなら being-edited で断る（stopsOnEditLock）
  lockedForUser?: true
  // 利用者トリガートークのときに、matomezu がアノテーションのある読めるページごとに、利用者として行う（引数は {}。アノテーションが対象のアクションだけが書ける）
  runsWhenUserTalks?: T extends "annotations" ? true : never
  // AI が参加を頼むとき（MCP の join）に、matomezu が行う役（役の中身は JoinRole）。"make-participant" は参加者の id を result の participant で返す。
  // "make-participant" 以外は常駐が利用者として行う（書き換えるかは run が決める）。
  // 値ごとに 1 つのアクションだけが名乗る。対象の定義の種類が対象のアクションだけが書ける
  runsWhenAIJoins?: T extends SubjectId ? JoinRole : never
  // 利用者が要求中の参加者を、断りでなくキャンセルとして終える（常駐は、これで要求中の参加者が消えたら、AI に断りでなくキャンセルと知らせる。
  // 名乗らないアクションで消えたら断り）。1 つのアクションだけが名乗る。対象の定義の種類が対象のアクションだけが書ける
  cancelsJoinRequest?: T extends SubjectId ? true : never
  // 参加者のセッションが終わったと常駐が確かめたとき（セッションと同じだけ生きると名乗られたプロセスが居なくなったとき）に、常駐が利用者として行う（引数は {}、宛先は参加者のレコード。利用者だけが行うアクション。
  // 参加者を外して、ワークルームを空室で残す）。1 つのアクションだけが名乗る。対象の定義の種類が対象のアクションだけが書ける
  runsWhenAIEnds?: T extends SubjectId ? true : never
  // ペアリングと、ペアリングしたホストとのつながりについて（ペアリングの頼みが届いた・取り下げられた・時間切れ・起動し直した・受け入れの答えが届いた・相手がペアリングを解いた・つながったと確かめた など）、常駐が利用者として行う役（HOST_ROLES）。
  // 役ごとに 1 つのアクションだけが名乗る。利用者だけが行うアクション（userOnly）で、対象の定義の種類が対象のアクションだけが書ける
  runsBetweenHosts?: T extends SubjectId ? HostRole : never
  // AI が利用者を長く待つとき（作業中の AI が利用者を待ったまま決まった長さ動かないと常駐が確かめたとき。待ち催促）に、常駐が利用者として行う役（WAIT_LONG_ROLES）。
  // 引数は base の判定が返す。役ごとに 1 つのアクションだけが名乗る。利用者だけが行うアクション（userOnly）で、対象の定義の種類が対象のアクションだけが書ける
  runsWhenAIWaitsLong?: T extends SubjectId ? WaitLongRole : never
  // レシーバーの印（Receives）。レシーバーは届いた 1 通からだけ行い、AI や画面が直に行うと断る。対象の定義の種類が対象のアクションだけが書ける
  receives?: T extends SubjectId ? Receives : never
  // レシーバーに送ってよいプラグイン（ReceivesFrom。省けば own）。receives を書いたアクションだけが書ける
  receivesFrom?: T extends SubjectId ? ReceivesFrom : never
  // 留守受けレシーバー（receives が messages の物だけ。ビルトインプラグインだけ）: ペアリングしたホストからの 1 通を、窓が無い間も、
  // 利用者がそのホストのプラグインメッセージを受けるにしていなくても行う。そのため matomezu ペイロードを返せない（返せば断る）
  unattended?: T extends SubjectId ? true : never
  // 運搬ファイルを扱うアクション（ビルトインプラグインだけが書ける）: reads は、書庫が対象のアクションが、readsSubjects に書いた種類のレコードの指す運搬ファイルの中身を ctx.carryFile で読む
  // （中身を持つのは常駐だけなので、画面は先に行わずに常駐へ送る）。sends は、レコードが対象のアクションが、送る 1 通に運搬ファイルを添える
  carryFiles?: T extends "library" ? "reads" : T extends SubjectId ? "sends" : never
  runsOnCatalog?: T extends "library" ? string : never // 起動・台帳・言語変更時、指定の列挙の値ごとに行う
  // 画面の窓を開いて常駐につながったときに、その窓のアクターとして 1 度行う（ビジターの窓では visitorLocal の物だけが通る）。窓から決まる事（WindowStart）と機能台帳を受けて、行う引数を答える（行わないなら null）。
  // 窓から決まる値〈窓の言語など〉を、まだ無いときだけ書くなど。窓がいくつ開いても、行う前に在る物は変えない作りにする（行うかの条件は run の中で確かめる）
  runsAtWindowStart?(window: WindowStart, catalog: CoreCatalog): I | null
  // "runs" なら、印刷プレビューの間のステージからも行える（印刷プレビューの見せ方の設定を変えるアクションなど。無ければ、ブック・ページ・アノテーションが対象なら止める。core/stage.ts の stageBlocks）
  inPrintPreview?: "runs"
  aiDescription: string // AI 向けの説明（英語。MCP の actions で見せる。どう変わるか・何を返すか・断る場合）
  target: T
  // レコードが対象のアクションが、宛先のほかに読む物を、引数・アクター・宛先のレコードの id・機能台帳から答える（RecordRead の並び: id で 1 件・索引キーの条件に合う全部・その索引キーだけ。
  // 同じ種類の重なりを確かめるときなど）。答えた物だけが ctx.records と ctx.keys に入る。宛先のレコードが指す先（対象の定義の refers）は、書かなくても ctx.record で読める
  reads?: T extends SubjectId ? ReadsOfArgs<A> : never
  // レコードか書庫が対象のアクションが、宛先のほかに変える別の種類（種類の id の並び。others の subject に書けるのはこの種類だけ。引数によらない宣言なので、関数でなく並び）
  writes?: T extends SubjectId | "library" ? readonly SubjectId[] : never
  // 書庫が対象のアクションが読むレコードの種類を、機能台帳から答える（読む id が読んだ中身で決まるので、種類ごと宣言する）。その種類だけを ctx.record と ctx.find で読める
  readsSubjects?: T extends "library" ? (catalog: CoreCatalog) => readonly string[] : never
  // 書庫が対象のアクションが、今あるページの中身を読まず変えもしない（ページメタと並びだけを見る）と名乗る値。名乗れば、窓が中身を持っていないページが在っても窓で行う。
  // 無ければ、書庫の全部のページの中身が要る
  // 決まったブック・バインダ・ページの中身だけを読むか変えるなら、引数からその id の並びを答える関数を書く。その中身が在れば窓で行い、ほかのページは中身が無いことがある
  readsPages?: T extends "library" ? "meta" | EntriesOfArgs<A> : never
  // アクションが読む利用者の設定の項目の id（その項目だけを ctx.setting で読める）。どの項目を読むかが、ほかのプラグインの定義で決まるなら、
  // 機能台帳から答える関数を書く
  readsSettings?: readonly UserSettingId[] | ((catalog: CoreCatalog) => readonly string[])
  // レコードが対象のアクションが書庫から読むだけの物を、引数と機能台帳から答える（それだけが ctx.library に入る。無ければ書庫を読まない）。
  // "meta" なら書庫の全部のページメタと並び（withContents なら、それと、その id の物のステージエントリの中身）、id の並びなら、その物のステージエントリの中身だけ
  readsLibrary?: T extends SubjectId ? LibraryOfArgs<A> : never
  args: z.ZodType<A, I> // 引数の形（AI にもこの形で見せる）
  // AI に見せる引数の形を、機能台帳から組み立てる（設定の項目ごとの値の形・アイコンの一覧など。無ければ args）。受け付けるかは run が確かめる
  describeArgs?(catalog: CoreCatalog): z.ZodType
  // 引数の形が値で変わる所（選んだアイテムの項目・乗せたアクションの引数・ページのタイプの設定の項目とフィールドなど）の形を、引数の値 args（確かめる前の値）と機能台帳から組み立てる。
  // 引数の中の印の所（idRef・enumRef）を探すときだけ、args（describeArgs があればその形）に重ねて辿る。形の確かめにも AI に見せるのにも使わない
  argsShapeFor?(args: unknown, catalog: CoreCatalog): z.ZodType
  // 許可スコープ（ブックが対象・ページが対象・書庫が対象・利用者の設定が対象のアクションは必ず書く。どの形かは target で決まる）。
  // ブックとページと書庫では、守るのは認可ステップが行った後に見る実際の変化（PermissionDef の keeps）
  permissionScope?: AnyPermissionScope | AnyPagePermissionScope | AnyLibraryScope | AnySettingsScope
  // run がブックそのもの（名前・設定も）を受け、ブックにだけ行える（ブックの外のバインダには行えない）。ブックが対象で、許可スコープが "book" でないアクションだけが書ける
  // （許可スコープが "book" のアクションは、書かなくても同じ）
  takesBook?: T extends "book" ? ([Sc] extends ["book"] ? never : Tk & true) : never
  run(subject: RunSubject<T, Sc, Tk>, args: A, ctx: RunContext): Done<T, R, Sc, Tk> | Declined
}

// ブック自身だけを変えるアクションか（ブックが対象で、許可スコープが "book"）。ページを名指さないので、ページのタイプでは使えるかが決まらない
export const changesBookOnly = (def: Pick<ActionDef, "target" | "permissionScope">): boolean =>
  def.target === "book" && def.permissionScope === "book"

// run がブックそのものを受けるアクションか（ブック自身だけを変えるか、takesBook を書いた、ブックが対象のアクション）。ブックにだけ行え、ブックの外のバインダには行えない
export const takesBook = (def: Pick<ActionDef, "target" | "permissionScope" | "takesBook">): boolean =>
  changesBookOnly(def) || (def.target === "book" && def.takesBook === true)

// アクション def の引数の値 args の、印（idRef・enumRef）の所を辿る形: 引数の形（describeArgs があればその形）と、値で決まる形（argsShapeFor）と、
// 許可スコープが名乗る引数の印を重ねた物。常駐が AI の送った id の先頭 8 文字を完全な id に直す所（engine/id-refs.ts。乗せたアクションの引数の中も）と、
// perform が機能台帳に無い列挙の値を断る所（core/enum-ref.ts）を決める
export function actionIdShape(
  def: Pick<ActionDef, "args" | "describeArgs" | "argsShapeFor" | "permissionScope">,
  args: unknown,
  catalog: CoreCatalog,
): z.ZodType {
  const more = [def.argsShapeFor?.(args, catalog), scopeIdArgsShape(def.permissionScope)]
  return more.reduce<z.ZodType>((all, s) => (s ? z.intersection(all, s) : all), describedArgs(def, catalog))
}

// アクション def の AI に見せる引数の形（describeArgs があればその形）。describeArgs は機能台帳だけで決まるので、機能台帳ごとに 1 回だけ組み立てる
// （perform が引数を通すたびに列挙の印を辿るため。core/enum-ref.ts）
const DESCRIBED = new WeakMap<CoreCatalog, WeakMap<object, z.ZodType>>()
function describedArgs(def: Pick<ActionDef, "args" | "describeArgs">, catalog: CoreCatalog): z.ZodType {
  if (!def.describeArgs) return def.args
  const byDef = keptFor(DESCRIBED, catalog)
  const known = byDef.get(def)
  if (known) return known
  const made = def.describeArgs(catalog)
  byDef.set(def, made)
  return made
}

// タイプに依らない付く先の書き方は、対象で決まる: ページが対象のアクションは pages、ほかは books（もう一方は型の誤り）
export type AttachFor<T extends ActionTarget> = T extends "page"
  ? { attach?: { books?: never } }
  : { attach?: { pages?: never } }

// 利用者が直している物（編集ロック）を変えるか消すとき、断るアクションか: 利用者でない者（AI・ペアリングしたホスト）が頼んだアクションと、lockedForUser のアクション（ホストのエンジンが読む）。
// フォローステップが応じて変えた物は、これによらず断る（engine/host-perform.ts）
export const stopsOnEditLock = (action: Pick<ActionDef, "lockedForUser"> | undefined, actor: Actor): boolean =>
  !isUser(actor) || action?.lockedForUser === true

// target から run の対象の型を、args の形から引数の型を決め、id は書いた文字のまま残す
export function defineAction<
  const Id extends string,
  T extends ActionTarget,
  A,
  R,
  I,
  const At extends ActionAttach | undefined = undefined,
  const Sc = unknown,
  const Tk = unknown,
>(
  def: ActionDef<T, A, R, I, MessageKey, At, Sc, Tk> & { id: Id } & ScopeRequired<T, A> & {
      permissionScope?: Sc
      takesBook?: Tk
    } & AttachFor<T>,
): ActionDef<T, A, R, I, MessageKey, At, Sc, Tk> & { id: Id } & OnContainer<Sc> {
  return def as never
}
