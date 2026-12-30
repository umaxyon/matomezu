// 画面の状態の形: store が持つ状態・ホストとやり取りする形と、最初の状態を組む関数（インスタンスの形は instance.ts、作るときに渡す物は options.ts）

import type { StoreApi } from "zustand/vanilla"
import type { Annotations } from "../core/annotation"
import type { CommandId, MessageKey } from "../core/catalog"
import { NO_WINDOW_CLIP, type WindowClip } from "../core/clipboard"
import type { CoreCatalog } from "../core/core-catalog"
import type { ActionOn } from "../core/def/action"
import type { Folder, Folders, Library, PageRow, Pages } from "../core/folders"
import type { UnreadableItem } from "../core/folders-unreadable"
import type { RecordAt } from "../core/held-records"
import type { History, HistoryStep, RowChange } from "../core/history"
import type { Lang, Params } from "../core/i18n/i18n"
import { type Books, splitTrash } from "../core/library"
import type { Written } from "../core/patch"
import type { RecordAnnotationTable } from "../core/record-annotation"
import type { Counters, Records } from "../core/records"
import type { Book } from "../core/schema/book"
import type { LiveWake, Settings } from "../core/settings"
import type { Warning } from "../core/warnings"
import { newWindow, type WindowState } from "../core/window"
import type { OpenedContextMenu } from "./context-menus"
import type { OpenedDialog } from "./dialogs"
import type {
  AiProgram,
  HostPeers,
  HostPlugins,
  HostStatus,
  PendingMessage,
  PermissionAsk,
  ToolDenial,
  UpdateStatus,
} from "./host-state"
import type { OpenedPicker } from "./picker"
import { NO_PLUGIN_STATES, type PluginValues } from "./plugin-state"

export interface MatomezuState {
  // ページの表とフォルダの表（core/folders.ts。ゴミ箱のブックの分も）。ブックのデータは、この 2 つが持つ。books と trash は、ここから組んだ値で、表を変える所で一緒に入れ直す
  pages: Pages
  folders: Folders
  books: Readonly<Record<string, Book>> // ブックの id ごと（ゴミ箱のブックは除く。表から組んだ値）
  unreadable: readonly Warning[] // 残したブックのうち、ブックごと読めないもの（warning W005・W006・読めないページを持つ W027〜W029。データには手を付けず、開けない）
  partial: readonly Warning[] // 読めるブックの、機能台帳に無いアイテムや設定の項目（W007）。無い物はそのまま残す
  catalogHidden: readonly string[] // 配布元の登録が無いので書庫の表に入れなかったブックと、その中の物の id（core/book-read.ts の readLibrary）
  unreadableFolder: readonly UnreadableItem[] // 読めない物のフォルダの直下の物（並びの順。ホストから受け取った行から。書庫には入らない）
  window: WindowState // 窓の、開いているスクリーンとカレントにした順・スクリーンアレンジメント（core/window.ts）
  settings: Settings
  annotations: Annotations // ページの id → そのページのアノテーション（core/annotation.ts。1 つも無いページは持たない）
  recordAnnotations: RecordAnnotationTable // レコードのアノテーション（core/record-annotation.ts。種類の id → id → 並び。1 つも無いレコードは持たない）
  bookAnnotations: Annotations // ブックとブックの外のバインダのアノテーション（core/book-annotation.ts。id → 並び。1 つも無い物は持たない）
  records: Records // 対象の定義が足した種類ごとのレコード（core/records.ts。種類の id → id → レコード）
  counters: Counters // 番号を振る種類ごとの、区切りごとの次の番号（core/records.ts）
  lang: Lang // 今の言語（設定の言語の項目が選んだ言語パックの言語。選んでいない・使えなければ、インスタンスを作ったときに決めた言語）
  dialog: OpenedDialog | null
  contextMenu: OpenedContextMenu | null
  picker: OpenedPicker | null // 開いている右プレスメニュー（store/picker.ts）
  pickerMenu: readonly CommandId[] // 右プレスボタンのコマンドの並び（ui が書く、パーツポジションを重ねたあとの UI マッピングの pickerMenu。右プレスメニューを開けるかに使う）
  toasts: readonly Toast[] // 出しているトースト（古い順）
  windowClip: WindowClip | typeof NO_WINDOW_CLIP // matomezuクリップ置き場（core/clipboard.ts。読み込み直すと消える）
  participantCalls: Readonly<Record<string, string>> // 参加者の id → 最後に呼ばれた時刻（常駐だけが持つ参加者の記録。ホストが知らせる。生きているかの判定に使う）
  participantReady: readonly string[] // 準備中でない参加者の id（常駐だけが持つ参加者の記録。ホストが知らせる。受け入れ済みの参加者の準備中を見分けるのに使う）
  // 参加者の id → AI のフックが知らせたモデルと、MCP が添えた git のブランチ（常駐だけが持つ参加者の記録。ホストが知らせる。どちらも無い参加者は持たない）
  participantLive: Readonly<Record<string, ParticipantLive>>
  // 役 recorded-calls のレコードの id → その参加者の呼び出し（古い順。常駐がメモリだけに持つ。ホストが知らせる。ビジターの窓には来ない）
  recordedCalls: Readonly<Record<string, readonly RecordedCall[]>>
  // どこかの窓（この窓も）が進めているレコードの id（常駐が全部の窓の名乗りを合わせて知らせる。ビジターの窓には来ない）
  tendedRecords: readonly string[]
  trash: Readonly<Record<string, Book>> // ゴミ箱かその中のブックの id ごと
  busy: boolean // 利用者の操作の結果が、まだ画面に出ていないか（時間のかかる計算を行う前と間・先に行わずに送ったアクションの答えを待つ間）
  offline: boolean // 常駐とのつながりが、しばらく切れたままか（ホストクライアントが知らせる）
  // つなぎ直した常駐が、窓を開いたときと別の版か（ホストクライアントが知らせる。無ければ null）。データの形が違えば、アクションもキーも断る
  staleBuild: StaleBuild | null
  updateStatus: UpdateStatus | null // 新しい版の確かめの結果（常駐だけが持つ。ホストクライアントが知らせる。無ければ null）
  hostStatus: HostStatus | null // ホストどうしの入口の様子（常駐だけが持つ。ホストクライアントが知らせる。無ければ null）
  aiPrograms: readonly AiProgram[] // 部品を配る AI のプログラム（常駐が渡す。ホストクライアントが知らせる。届くまでと、ビジターの窓では空）
  hostPeers: HostPeers | null // ほかのホストの様子（常駐だけが持つ。ホストクライアントが知らせる。無ければ null）
  hostPlugins: HostPlugins | null // このホストのプラグインの版（常駐が組む。ホストクライアントが知らせる。無ければ null）
  stoppedPlugins: ReadonlySet<string> // この窓で、描く所が止まったプラグイン（窓ごとに覚え、読み直すと消える。設定のプラグインの行が警告を出す）
  pendingMessages: readonly PendingMessage[] // 承認待ちの AI 間メッセージ（常駐だけが持つ。ホストクライアントが知らせる。無ければ空）
  permissionAsks: readonly PermissionAsk[] // 画面で答えられる許可の問い（古い順。常駐だけが持つ。ホストクライアントが知らせる。無ければ空）
  toolDenials: readonly ToolDenial[] // 自動の判定に断られて止まっている AI の、その断り（古い順。常駐だけが持つ。ホストクライアントが知らせる。無ければ空）
  // 開いていないのに、一時に中身を頼んだステージエントリの id（withContentsOf・holdContents。頼んだ数だけ並ぶ。heldEntries に入り、済んだら・手放したら外す）
  askedContents: readonly string[]
  // 一時に中身を頼んだレコード（withRecordsOf・holdRecords。頼んだ数だけ並び、済んだら・手放したら 1 つずつ減る。ホストクライアントが常駐に名乗る）
  askedRecords: readonly RecordAt[]
  lastWindow: boolean // この窓が、最後にフォーカスされた窓か（ホストクライアントが、常駐のレコードの知らせに添えられた値で入れる）
  // ステージエントリの id → 画面の履歴（この画面で利用者が行ったアクションだけ。読み直すと消える）。画面の履歴の段がいくつかのステージエントリを変えたら、その全部に同じ画面の履歴の段が入る
  history: Readonly<Record<string, History>>
  // プラグイン状態の宣言（core/def/plugin-state.ts）の値: ステージに結ばない物は宣言の id → 値、ステージごとの物は ステージの id → 宣言の id → 値。画面の場所に入れる宣言の値は画面の場所に入る（アクションのデータとは別で、アクションでは変えない）
  pluginValues: PluginValues
  windowOnly: boolean // 窓の中だけの書き込みを始めているか（startWindowOnly から dropWindowOnly まで）
  windowOnlyDone: readonly string[] // その間に行ったアクションの id（行った順。始めたときと捨てたときに空にする）
  // 編集ロック: 掛けた所の鍵 → 利用者が直している物（ブックの id と物の id）。ホストクライアントが常駐に知らせ、常駐はそれを変える AI のアクションを断る
  editLocks: Readonly<Record<string, EditLock>>
  // この窓が進めているレコード: 名乗った所の鍵 → レコードの id。ホストクライアントが常駐に知らせ、窓が閉じるとほかの窓が tendedRecords で知る
  tending: Readonly<Record<string, readonly string[]>>
  // 印刷を頼んだ回数（requestPrint で増える。ホストクライアントが、増えたら画面を刷る）
  printRequests: number
  // ブラウザの履歴を 1 つ戻してほしいと頼んだ回数（requestBack で増える。ホストクライアントが、増えたら戻す）と、この窓の中に戻る先があるか（ホストクライアントが入れる）
  backRequests: number
  canGoBack: boolean
  // 窓の変わりをブラウザの履歴に積まずに書き換えてほしいと頼んだ回数（replaceHistory で増える。ホストクライアントが、
  // 増えたら、その同期の処理の中の変わりをまとめて書き換える）
  historyReplaces: number
  narrowForStages: boolean // 窓の幅が左右の分割に足りない
}

// 常駐の版とデータの形の番号（移し替えの数）と、配る画面の印（index.html から求めた物。無い常駐もある）
export interface Build {
  version: string
  dataVersion: number
  web?: string
  restored?: string // データを入れ替えた印（入れ替えたことが無ければ無い）
}
// 窓を開いたときの常駐（from）と、つなぎ直したときの常駐（to）と、何が違うか（reason）。dropped は、データの形が違うか、データがリストアされたので送らずに捨てた、
// まだ確かめられていなかったアクションバルクの数
export interface StaleBuild {
  from: Build
  to: Build
  reason: StaleReason
  dropped: number
}
// 窓を開いたときと何が違うか: 版（version）・データの形（form）・データをリストアした（restored）・配る画面（screen）
type StaleReason = "version" | "form" | "restored" | "screen"

// 参加者 1 人の様子: AI のフックが知らせたモデルと、MCP が添えた git のブランチと、起こす知らせを渡せる matomezu watch がつながっているか（reaches。
// つながっていなければ持たない）と、AI のフックが知らせた会話の今のコンテキストの量（知らされていない物は持たない）と、
// 結んだ会話の AI のプログラムが会話を空にできると名乗ったか（名乗っていなければ持たない）と、
// 結んだ会話が起動し直さないと AI ごとの部品（プラグイン）の更新が入らないか（restart。入っているか、自分で読み直せるなら持たない）と、
// 停滞しているか（base の stall.ts。していなければ持たない）と、
// 未配達のメッセージ（AI 未達）（起こす知らせのキューに溜まったまま AI に渡せない物）の数（常駐が決める。無ければ持たない）と、
// AI のプログラムがツールの使用の許可を利用者に求めていて、利用者がまだ答えていないか（常駐が決める。求めていなければ持たない）
export interface ParticipantLive {
  readonly model?: string
  readonly effort?: string // AI のフックが知らせた、モデルの effort（high など。分からないか、effort の無いモデルなら持たない）
  readonly branch?: string
  readonly repository?: "found" | "none" // 参加の頼みに MCP が添えた、作業フォルダに Git のリポジトリがあるか（分からなければ持たない）
  readonly wake?: LiveWake
  readonly contextUse?: ContextUse
  readonly refreshModes?: readonly string[] // 名乗ったリフレッシュリクエストのやり方（知らない値もそのまま持つ。読む側が知っている物だけ使う）
  readonly pendingUpdate?: "restart"
  readonly stalled?: true
  readonly waitingWakes?: number
  readonly askingPermission?: true
  readonly workingUnreached?: true // 起こす知らせの通り道が切れたまま、ターンの途中か（常駐が決める。そうでなければ持たない）
}

// 呼び出しの記録に、その値が無い（読む呼び出しでない・断られていない など）
export const NOT_RECORDED: unique symbol = Symbol("not recorded")
// AI の MCP 公開ツールの呼び出し 1 回と、その結末（常駐の recorded_calls.go）
export interface RecordedCall {
  readonly seq: number // 常駐が振る番号（常駐を起動し直すと 1 から）
  readonly time: string
  readonly tool: string
  readonly read: string | typeof NOT_RECORDED // 読んだ先（読む呼び出しだけ）
  readonly actions: readonly string[] // perform で頼んだアクションの id（perform でないか、分からなければ空）
  readonly outcome: "ok" | "refused" | "failed" // 通った・呼び方への断り・matomezu の側の失敗
  readonly reason: string | typeof NOT_RECORDED
  readonly detail: string | typeof NOT_RECORDED
  readonly at: number | typeof NOT_RECORDED // 並べて頼んだアクションのうち、断られた物の番号
}

// 会話の今のコンテキストの量（used）と、棒の自動設定で使う上限（aiScale。自動圧縮の設定、AI の上限、共通の目安 250K の順）。どちらもトークン
export interface ContextUse {
  readonly used: number
  readonly aiScale: number
}

// 編集ロックの 1 つ: within（ページの id か、ブックの id）の中の物 ids（ページなら、アイテムなどとそのページのアノテーションとページそのもの。ブックなら、バインダとブックそのもの）か、対象の種類 subject のレコード ids
export type EditLock =
  | { within: string; ids: readonly string[] }
  | { subject: string; ids: readonly string[] }
  | { subject: string; record: string; ids: readonly string[] }
  | { book: string; ids: readonly string[] }

// トースト: 画面に出して、しばらくすると消える知らせ。info は普通の知らせ、success はうまくいったことを知らせ、warn は断りを知らせ、error は失敗を知らせて直るまで出しておく
// （時間では消えず、出した側か利用者が消す）。文言は鍵で持ち、画面が今の言語で出す。何が起きたかを message に、原因を detail に分けて書ける。
// form は見せ方: card はふつうのトースト、marquee は上から下りて文を横に流し、流し終えたら引っ込む知らせ（info と success だけ。無ければ card）
// 出すトースト（id は store が振る。形ごとに id を除く）
type WithoutId<T> = T extends unknown ? Omit<T, "id"> : never
export type ToastInput = WithoutId<Toast>
export type Toast = ToastBody &
  ({ kind: "info" | "success" | "warn" | "error"; form?: "card" } | { kind: "info" | "success"; form: "marquee" })
interface ToastBody {
  id: string
  message: MessageKey
  params?: Params
  detail?: { message: MessageKey; params?: Params } // 2 行目に出す文言（断った原因など）
}

// この窓のでない変更（AI・ほかの窓・ホスト）の知らせ: act は常駐がその 1 回に振った印、actions は行ったアクションの id、
// library は、書庫の履歴に入るアクションが変えたページとフォルダごとの、前と後（置き場所の形のまま。無い側は none。無ければ持たない）
export interface ForeignChange {
  by: "ai" | "window" | "host"
  act: string
  actions: readonly string[]
  library?: ForeignLibraryRows
  pages?: readonly string[] // 知らせが変えた・消したページの id（中身を持たないページは、行の前と後で変わりが見えないので、これで知る）
  // フォローステップがバックヤードの中で変えたページとフォルダごとの、前と、アクションが自分で変えた分だけを当てた後（この後の値までを、まだ見ていない変更にする）
  actionRows?: ForeignLibraryRows
}
// ページ・フォルダ 1 つの、前と後（常駐が知らせた値。無い側は none）
type RowSides = { before?: unknown; after?: unknown }
export interface ForeignLibraryRows {
  pages: Readonly<Record<string, RowSides>>
  folders: Readonly<Record<string, RowSides>>
}
// 常駐が知らせた書庫の前と後 rows を、画面の履歴の段の形にする（無い側は none。値は常駐が確かめた行）
export function librarySidesOf(rows: ForeignLibraryRows): Pick<HistoryStep, "pages" | "folders"> {
  const sides = <T>(changed: Readonly<Record<string, RowSides>>) =>
    Object.fromEntries(
      Object.entries(changed).map(([id, r]): [string, RowChange<T>] => [
        id,
        { before: (r.before ?? "none") as T | "none", after: (r.after ?? "none") as T | "none" },
      ]),
    )
  return { pages: sides<PageRow>(rows.pages), folders: sides<Folder>(rows.folders) }
}

// 画面で行ったアクション 1 つ（ホストが常駐に送り、行い直しに使う）。ids は行ったときに振った id の順、lang はそのときの言語
export interface DoneAction {
  action: string
  args: unknown
  on?: ActionOn
  ids: readonly string[]
  lang: Lang
  now: string // 行った時点（ActionContext の now）
  today: string // 行った日付（ActionContext の today。now と同じ時点の、画面の暦の日付）
  notAhead?: true // 画面で先に行わずに送った（id は常駐が振る。答えを待つ間に行が揃っても、窓の中では行い直さない）
}

// アクションバルク: 同期の 1 回の流れで行ったアクションの並び（画面の履歴の段と同じ区切り）。ホストは 1 回で書き、全部通すか全部断る
export type DoneBulk = readonly DoneAction[]

// ホストが、画面で行ったアクションバルクを確かめた答え（断ったなら reason と、あれば断りの種類 kind と画面に出す文言の鍵 message と止めた認可ステップ permission。届けられなかったものは not-saved）
// results は、行えたときのアクションごとの結果（バルクの順。先に行わずに送ったアクションの結果を、ホストから受け取る）。
// library は、そのバルクの書庫の履歴に入るアクションが変えたページとフォルダごとの、常駐が書く前と後（ForeignChange の library と同じ形。先に行わずに送ったバルクの、書庫の履歴の段にする）
export type HostAnswer =
  | { ok: true; results?: readonly unknown[]; library?: ForeignLibraryRows }
  | { ok: false; reason: string; kind?: string; message?: string; permission?: string }

export type ReadonlyStore = Pick<StoreApi<MatomezuState>, "getState" | "getInitialState" | "subscribe">

// 置き場所から読んだままのページとフォルダの行（形を確かめる前の値）
export interface LibraryRows {
  pages: readonly unknown[]
  folders: readonly unknown[]
  // 常駐が読めないと決めたブックの warning（行と同じ時点の物）。在れば、画面はそれらを判じずに読めないブックにする。ホストの無い窓とテストには無く、画面が全部を判じる
  unreadableBooks?: readonly Warning[]
}

// 行を今の機能台帳で読んだ物: 書庫の表 library と、読めないブックの warning・読めるブックの中の問題（core/book-read.ts の readLibrary）と、配布元の登録が無いので表に入れなかった物の id と、読めない物のフォルダの直下の物
export interface LibraryLoaded {
  library: Library
  warnings: readonly Warning[]
  partial: readonly Warning[]
  catalogHidden: readonly string[]
  unreadableFolder: readonly UnreadableItem[]
}

// 最初の状態（ブックスクリーンは開かない）。書庫は、行を読んだ物 loaded
export function initialState(
  booksAndTrashOf: (tables: Library) => BooksAndTrash,
  catalog: CoreCatalog,
  loaded: LibraryLoaded,
  settings: Settings,
  lang: Lang,
): MatomezuState {
  const tables = loaded.library
  const { books: open, trash } = booksAndTrashOf(tables)
  return {
    ...tables,
    books: open,
    unreadable: loaded.warnings,
    partial: loaded.partial,
    catalogHidden: loaded.catalogHidden,
    unreadableFolder: loaded.unreadableFolder,
    window: newWindow(catalog),
    settings,
    annotations: {},
    recordAnnotations: {},
    bookAnnotations: {},
    records: {},
    counters: {},
    lang,
    dialog: null,
    contextMenu: null,
    picker: null,
    pickerMenu: [],
    toasts: [],
    windowClip: NO_WINDOW_CLIP,
    participantCalls: {},
    participantReady: [],
    participantLive: {},
    recordedCalls: {},
    tendedRecords: [],
    trash,
    busy: false,
    offline: false,
    staleBuild: null,
    updateStatus: null,
    hostStatus: null,
    aiPrograms: [],
    hostPeers: null,
    hostPlugins: null,
    stoppedPlugins: new Set(),
    pendingMessages: [],
    permissionAsks: [],
    toolDenials: [],
    askedContents: [],
    askedRecords: [],
    lastWindow: false,
    history: {},
    pluginValues: NO_PLUGIN_STATES,
    windowOnly: false,
    windowOnlyDone: [],
    editLocks: {},
    tending: {},
    printRequests: 0,
    backRequests: 0,
    canGoBack: false,
    historyReplaces: 0,
    narrowForStages: false,
  }
}

// まだ見ていない AI の変更（act は常駐の changed の知らせの印。places は、その変更が変えた・足した・無くしたページとフォルダの id）が、この窓で見えた（seen）か、
// 見られる前に消えた（lost。ステージエントリ entry の分で、places はその中の物、lost は消えた所と AI が書いた値）
export type AIEditTicketOutcome =
  | { act: string; places: readonly string[]; outcome: "seen" }
  | { entry: string; act: string; places: readonly string[]; outcome: "lost"; lost: readonly LostValue[] }
// 見られる前に消えた所と値 1 つ: entry はページ・ブック・バインダの id、at はその行の中の道
export type LostValue = { entry: string } & Written

export type BooksAndTrash = { books: Books; trash: Books }

// 表 tables から、開けるブックとゴミ箱のブックを組む関数を作る（インスタンスごとに 1 つ。中のブックがその関数で前に組んだ物と全部同じなら、前と同じ値を返す）
export function booksAndTrashMaker(): (tables: Library) => BooksAndTrash {
  let last: BooksAndTrash = { books: {}, trash: {} }
  const same = (a: Books, b: Books) =>
    Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([id, book]) => b[id] === book)
  return tables => {
    const split = splitTrash(tables)
    last = {
      books: same(split.books, last.books) ? last.books : split.books,
      trash: same(split.trash, last.trash) ? last.trash : split.trash,
    }
    return last
  }
}
