// 画面の状態とインスタンスの形: store が持つ状態・インスタンスとそれを作るときに渡す物・ホストとやり取りする形と、最初の状態を組む関数

import type { StoreApi } from "zustand/vanilla"
import type { Actor } from "../core/actor"
import type { Address } from "../core/address"
import type { Annotations } from "../core/annotation"
import type { AssetPut } from "../core/assets"
import type { CommandId, ControlCenterId, MessageKey, SkinId } from "../core/catalog"
import { type ClipboardUse, type ClipTransfer, NO_WINDOW_CLIP, type WindowClip } from "../core/clipboard"
import type { CoreCatalog } from "../core/core-catalog"
import type { ActionOn } from "../core/def/action"
import type { Folder, Folders, Library, PageRow, Pages } from "../core/folders"
import type { UnreadableItem } from "../core/folders-unreadable"
import type { History, HistoryStep, RowChange } from "../core/history"
import type { Lang, Params } from "../core/i18n/i18n"
import { type Books, splitTrash } from "../core/library"
import type { IfOff, IfUninstalled, Purged, UnreadableNotice } from "../core/library-settle"
import type { PageUsers } from "../core/page-users"
import type { Written } from "../core/patch"
import type { RecordAnnotations } from "../core/record-annotation"
import type { Counters, Records } from "../core/records"
import type { Book } from "../core/schema/book"
import type { LiveWake, Settings } from "../core/settings"
import type { NO_UNFINISHED, Unfinished } from "../core/unfinished"
import type { Warning } from "../core/warnings"
import type { WideSearchAnswer, WideSearchQuery } from "../core/wide-search"
import { newWindow, type WindowState } from "../core/window"
import type { Actions } from "./actions"
import type { OpenedContextMenu } from "./context-menus"
import type { OpenedDialog } from "./dialogs"
import type {
  BrowserCode,
  BrowserListed,
  HostPeers,
  HostPlugins,
  HostRequest,
  HostStatus,
  PendingMessage,
  Uninstalled,
  UpdateStatus,
} from "./host-state"
import type { KeyTable } from "./keys"
import type { OpenedPicker } from "./picker"
import type { Assembled, Plugin } from "./plugin"
import { NO_PLUGIN_STATES, type PluginPlace, type PluginValues } from "./plugin-state"

export interface MatomezuState {
  // ページの表とフォルダの表（core/folders.ts。ゴミ箱のブックの分も）。ブックのデータは、この 2 つが持つ。books と trash は、ここから組んだ値で、表を変える所で一緒に入れ直す
  pages: Pages
  folders: Folders
  books: Readonly<Record<string, Book>> // ブックの id ごと（ゴミ箱のブックは除く。表から組んだ値）
  unreadable: readonly Warning[] // 残したブックのうち、ブックごと読めないもの（warning W005・W006・読めないページを持つ W027〜W029。データには手を付けず、開けない）
  partial: readonly Warning[] // 読めるブックの、機能台帳に無いアイテムや設定の項目（W007）。無い物はそのまま残す
  unreadableFolder: readonly UnreadableItem[] // 読めない物のフォルダの直下の物（並びの順。ホストから受け取った行から。書庫には入らない）
  window: WindowState // 窓の、開いているスクリーンとカレントにした順・スクリーンアレンジメント（core/window.ts）
  settings: Settings
  annotations: Annotations // ページの id → そのページのアノテーション（core/annotation.ts。1 つも無いページは持たない）
  recordAnnotations: RecordAnnotations // レコードのアノテーション（core/record-annotation.ts。種類の id → id → 並び。1 つも無いレコードは持たない）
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
  // ブックの id → 触れた（開いたか書いた）時刻（ISO 8601 の UTC）。ホストが知らせたもの（receive）で、無ければ空
  touched: Readonly<Record<string, string>>
  participantCalls: Readonly<Record<string, string>> // 参加者の id → 最後に呼ばれた時刻（常駐だけが持つ参加者の記録。ホストが知らせる。生きているかの判定に使う）
  participantReady: readonly string[] // 準備中でない参加者の id（常駐だけが持つ参加者の記録。ホストが知らせる。受け入れ済みの参加者の準備中を見分けるのに使う）
  // 参加者の id → AI のフックが知らせたモデルと、MCP が添えた git のブランチ（常駐だけが持つ参加者の記録。ホストが知らせる。どちらも無い参加者は持たない）
  participantLive: Readonly<Record<string, ParticipantLive>>
  trash: Readonly<Record<string, Book>> // ゴミ箱かその中のブックの id ごと
  offline: boolean // 常駐とのつながりが、しばらく切れたままか（ホストクライアントが知らせる）
  // つなぎ直した常駐が、窓を開いたときと別の版か（ホストクライアントが知らせる。無ければ null）。データの形が違えば、アクションもキーも断る
  staleBuild: StaleBuild | null
  updateStatus: UpdateStatus | null // 新しい版の確かめの結果（常駐だけが持つ。ホストクライアントが知らせる。無ければ null）
  hostStatus: HostStatus | null // ホストどうしの入口の様子（常駐だけが持つ。ホストクライアントが知らせる。無ければ null）
  hostPeers: HostPeers | null // ほかのホストの様子（常駐だけが持つ。ホストクライアントが知らせる。無ければ null）
  hostPlugins: HostPlugins | null // このホストのプラグインの版（常駐が組む。ホストクライアントが知らせる。無ければ null）
  stoppedPlugins: ReadonlySet<string> // この窓で、描く所が止まったプラグイン（窓ごとに覚え、読み直すと消える。設定のプラグインの行が警告を出す）
  pendingMessages: readonly PendingMessage[] // 承認待ちの AI 間メッセージ（常駐だけが持つ。ホストクライアントが知らせる。無ければ空）
  // 開いていないのに、一時に中身を頼んだステージエントリの id（withContentsOf・holdContents。頼んだ数だけ並ぶ。heldEntries に入り、済んだら・手放したら外す）
  askedContents: readonly string[]
  lastWindow: boolean // この窓が、最後にフォーカスされた窓か（ホストクライアントが、常駐のレコードの知らせに添えられた値で入れる）
  // ステージエントリの id → 画面の履歴（この画面で利用者が行ったアクションだけ。読み直すと消える）。画面の履歴の段がいくつかのステージエントリを変えたら、その全部に同じ画面の履歴の段が入る
  history: Readonly<Record<string, History>>
  // プラグイン状態の宣言（core/def/plugin-state.ts）の値: ステージに結ばない物は宣言の id → 値、ステージごとの物は ステージの id → 宣言の id → 値。画面の場所に入れる宣言の値は画面の場所に入る（アクションのデータとは別で、アクションでは変えない）
  pluginValues: PluginValues
  // 編集ロック: 掛けた所の鍵 → 利用者が直している物（ブックの id と物の id）。ホストクライアントが常駐に知らせ、常駐はそれを変える AI のアクションを断る
  editLocks: Readonly<Record<string, EditLock>>
  // 印刷を頼んだ回数（requestPrint で増える。ホストクライアントが、増えたら画面を刷る）
  printRequests: number
  // ブラウザの履歴を 1 つ戻してほしいと頼んだ回数（requestBack で増える。ホストクライアントが、増えたら戻す）と、この窓の中に戻る先があるか（ホストクライアントが入れる）
  backRequests: number
  canGoBack: boolean
  // 窓の変わりをブラウザの履歴に積まずに書き換えてほしいと頼んだ回数（replaceHistory で増える。ホストクライアントが、
  // 増えたら、その同期の処理の中の変わりをまとめて書き換える）
  historyReplaces: number
}

// 常駐の版とデータの形の番号（移し替えの数）と、配る画面の印（index.html から求めた物。無い常駐もある）
export interface Build {
  version: string
  dataVersion: number
  web?: string
}
// 窓を開いたときの常駐（from）と、つなぎ直したときの常駐（to）。dropped は、データの形が違うので送らずに捨てた、まだ確かめられていなかったアクションバルクの数
export interface StaleBuild {
  from: Build
  to: Build
  dropped: number
}

// 参加者 1 人の様子: AI のフックが知らせたモデルと、MCP が添えた git のブランチと、起こす知らせを渡せる matomezu watch がつながっているか（reaches。
// つながっていなければ持たない）と、AI のフックが知らせた会話の今のコンテキストの量（知らされていない物は持たない）と、
// 結んだ会話の AI のプログラムが会話を空にできると名乗ったか（名乗っていなければ持たない）と、
// 結んだ会話が起動し直さないと AI ごとの部品（プラグイン）の更新が入らないか（restart。入っているか、自分で読み直せるなら持たない）と、
// 停滞しているか（base の stall.ts。していなければ持たない）と、
// 未配達のメッセージ（AI 未達）（起こす知らせの行列に溜まったまま AI に渡せない物）の数（常駐が決める。無ければ持たない）
export interface ParticipantLive {
  readonly model?: string
  readonly branch?: string
  readonly wake?: LiveWake
  readonly contextUse?: ContextUse
  readonly refreshable?: true
  readonly pendingUpdate?: "restart"
  readonly stalled?: true
  readonly waitingWakes?: number
}

// 会話の今のコンテキストの量（used）と、AI の側の物差し（aiScale。自動で縮める所、無ければモデルの上限）。どちらもトークン
export interface ContextUse {
  readonly used: number
  readonly aiScale: number
}

// 編集ロックの 1 つ: within（ページの id か、ブックの id）の中の物 ids（ページなら、アイテムなどとそのページのアノテーションとページそのもの。ブックなら、バインダとブックそのもの）か、対象の種類 subject のレコード ids
type EditLock =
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

// インスタンス: 台帳アセンブルしたもの（機能台帳と、台帳アセンブルで決まる値）と、状態と操作。plugins は、台帳のもとにしたプラグイン（ビルトインと追加。画面の側が見た目を引く）、
// added はそのうちの追加プラグイン（作ったときに渡した物と、use で足した物。入れた順）
export interface MatomezuInstance<Ps extends readonly Plugin[] = readonly Plugin[]> extends Assembled {
  // この窓でアクションを行う者（利用者か、ビジターの窓ならビジター。インスタンスを作るときに決まり、組み直しても変わらない）。行えるかの問いも、この者で問う
  readonly actor: Actor
  plugins: Ps
  added: readonly Plugin[]
  state: ReadonlyStore
  actions: Actions
  // 外で決まったブックと設定（常駐が知らせたもの）に入れ替え、まだ確かめられていない自分のアクションバルク replay をその上で行い直す。
  // 形に合わないブックは使わない。行い直しは observe に知らせず、断られたアクションバルクは丸ごと飛ばす。
  // change は、この知らせが、この窓のでない変更でブック book を変えたこと（by は変えた物。host は常駐が自分で行った物で、画面の履歴に入れない。
  // act は常駐が 1 回の perform に振った印、actions は行ったアクションの id の並び）。AI とほかの窓の変更は、まだ見ていない画面の履歴の段にし、見えたら画面の履歴に差し込む
  // （並びの全部が history: false のアクションなら入れない）。
  // ホストクライアントだけが使う（アクションを通さずに世界を入れ替えるので、プラグインに渡す actions には入れない）
  receive(
    world: LibraryRows & {
      // pages と folders は、置き場所から読んだままのページとフォルダ（書庫は、ここから読んで確かめる）
      settings: unknown
      annotations?: unknown
      recordAnnotations?: unknown // アノテーションの有るレコードの全部（[{subject, id, annotations}]）
      bookAnnotations?: unknown // アノテーションの有るブック・ブックの外のバインダの全部（id → 並び）
      records?: unknown
      counters?: unknown
      touched?: Readonly<Record<string, string>>
      participantCalls?: Readonly<Record<string, string>>
      participantReady?: readonly string[]
      participantLive?: Readonly<Record<string, ParticipantLive>>
    },
    replay: readonly DoneBulk[],
    change?: ForeignChange,
  ): void
  // まだ見ていない画面の履歴の段が見えたかを確かめ直す（窓が見えるようになったとき。ホストクライアントだけが使う。プラグインに渡す actions には入れない）
  checkSeen(): void
  // 窓が中身を持つステージエントリの id（core/held.ts の heldEntriesIn。ホストクライアントが常駐に名乗る。プラグインに渡す actions には入れない）
  heldEntries(): readonly string[]
  // ブラウザのクリップボードのイベント（use。copy と cut はどちらも書く）が来たら呼ぶ: 待たせているコマンドがあれば、運ぶ物 transfer を常駐 host（窓の源）のクリップボードとして渡して行い、
  // 行ったか返す（ホストクライアントだけが使う。プラグインに渡す actions には入れない）
  clipboardEvent(use: ClipboardUse, transfer: ClipTransfer, host: string): boolean
  // ホストの言葉の検索（横断検索）。base のフック useWideSearch を通して使う（プラグインに渡す actions には入れない）。
  // ホストが無いか、頼めなければ、投げる（検索の見た目が受ける）
  search(query: WideSearchQuery): Promise<WideSearchAnswer>
  // ブラウザのクリップボードに文字を書く。base のフック useCopyText を通して使う（プラグインに渡す actions には入れない）。書けなければ投げる
  copyText(text: string): Promise<void>
  // 文字 text をファイル name にしてブラウザのダウンロードで落とす。base のフック useDownloadText を通して使う（プラグインに渡す actions には入れない）。落とせなければ投げる
  downloadText(name: string, text: string): void
  // 画像のバイト列をホストのアセットの置き場に置く（アクションの外。答えの id をページが指す）。base のフック useImportAsset を通して使う（プラグインに渡す actions には入れない）。
  // ホストが無いか、頼めなければ投げる
  putAsset(bytes: Blob): Promise<AssetPut>
  // アセット id の中身を読む URL（ホストが無ければ NO_ASSET_URL）。base のフック useAssetUrl を通して使う
  assetUrl(id: string): string
  // プラグイン plugin（プラグインの id）が配るファイル path（そのプラグインのファイルの中の道）を読む URL（配れなければ NO_PLUGIN_FILE_URL）。base のフックを通して使う
  pluginFileUrl(plugin: string, path: string): string
  // プラグイン plugin が配る JSON のファイル path の中身（形は読む側が確かめる）。base のフックを通して使う。配れないか読めなければ投げる
  readPluginFile(plugin: string, path: string): Promise<unknown>
  // アセット id の種類（MIME の type。ホストが無いか分からなければ undefined）。base のフック useAssetType を通して使う
  assetType(id: string): Promise<string | undefined>
  // アセット asset を指すページの id（ホストが在れば、書庫の全部からホストに引いてもらう。ホストが無いか答えなければ、窓の表の中身を持つページから）。
  // 落としたファイルと同じ物を探すのに使う（プラグインに渡す actions には入れない。中身は withContentsOf で取る）
  assetPages(asset: string): Promise<readonly string[]>
  // 利用者が端末で打つ matomezu の名前（Windows で npm の .cmd なら matomezu.cmd）。base のフック useMatomezuCommand を通して使う（プラグインに渡す actions には入れない）
  readonly command: string
  // 読めない物のフォルダの直下の物 id を完全に消すのをホストに頼む（アクションでなく、画面の履歴に入らない。変わった行はホストの知らせで入る）。
  // base のフックを通して使う（プラグインに渡す actions には入れない）。ホストが無いか、頼めなければ投げる
  purgeUnreadable(id: string): Promise<Purged>
  // 追加プラグイン ids を無効にしたら読めない物のフォルダへ移る物と、依存先が足りなくなって止まる物を、ホストに書かずに数えてもらう（core/library-settle.ts の IfOff）。
  // base のフックを通して使う（プラグインに渡す actions には入れない）。ホストが無いか、頼めなければ投げる
  movedIfOff(ids: readonly string[]): Promise<IfOff>
  // 入れた追加プラグイン id のアンインストールをホストに頼む（設定画面のプラグインの行から）。
  // base のフックを通して使う（プラグインに渡す actions には入れない）。ホストが無いか、頼めなければ投げる
  uninstallPlugin(id: string): Promise<Uninstalled>
  // 入れた追加プラグイン id をアンインストールしたら移る物・止まる物・消えるアノテーションの数を、ホストに書かずに数えてもらう（アンインストールの確かめ）。
  // base のフックを通して使う（プラグインに渡す actions には入れない）。ホストが無いか、頼めなければ投げる
  ifUninstalled(id: string): Promise<IfUninstalled>
  // ページ ids のそれぞれを使っている見える所のページを、ホストに引いてもらう（書庫の全部のページを見るため。core/page-users.ts）。
  // base のフックを通して使う（プラグインに渡す actions には入れない）。ホストが無いか、頼めなければ投げる
  pageUsers(ids: readonly string[]): Promise<PageUsers>
  // 窓のタイトル（ブラウザのタブとタイトルバーに出る文字）を替える。base のフック useWindowTitle を通して使う（プラグインに渡す actions には入れない）
  setWindowTitle(title: string): void
  // 今の窓のタイトル（替えたあとで戻すため）。口が無ければ空
  windowTitle(): string
  // url をブラウザの新しいタブで開く。base のフック useOpenInNewTab を通して使う（プラグインに渡す actions には入れない）。口が無ければ何もしない
  openInNewTab(url: string): void
  // 字の @font-face のファイルの URL。base のフック useFontsCss を通して使う。口が無ければ空
  fontsCss: string
  // 窓を開く前に知らされた、読めない物のフォルダへ移った・戻った物（作ったときに渡したもの。無ければ持たない）。base のフックを通して、窓を開いたあと 1 回知らせる
  unreadableNotice?: UnreadableNotice
  // 起動エラーの画面に出す物（作ったときに渡したもの。起動を止めた窓のほかは無い）。base のフック useStartupError を通して使う
  startupError?: StartupError
  // 裏窓が描く物（作ったときに渡したもの。裏窓のほかは無い）。base のフック useDrawRequest を通して使う
  drawRequest?: DrawRequest
  // 調べるための記録を残す（作ったときに渡した log。無ければコンソールにだけ出す）。土台だけが使う（プラグインに渡す actions には入れない）
  log(text: string, ...more: unknown[]): void
  // 今の画面の場所（開いているブック・ページ・倍率・ずらす量・分割と、画面の場所に入れるプラグイン状態。core/address.ts・plugin-state.ts）。ホストクライアントだけが使う
  address(): Address
  // 画面の場所を address にする（core/address.ts の placeAt と、画面の場所に入れるプラグイン状態）。
  // ホストクライアントだけが使う（ブラウザの URL などの外から戻すとき。プラグインに渡す actions には入れない）
  locate(address: Address): void
  // 窓を開いて常駐につながったときに 1 度、窓を開いたときのアクション（ActionDef の runsAtWindowStart）を、それが窓から決まる事で答えた引数で、窓の行う者として行う（ビジターの窓では visitorLocal の物だけが通る）
  // （それで変わったデータに合わせて足す物は、常駐が足す）。画面の入口が、ホストクライアントの connect のあとに呼ぶ（プラグインに渡す actions には入れない）
  startWindow(): void
  // 常駐とのつながりが、しばらく切れたままか（offline）を入れる。ホストクライアントだけが使う（プラグインに渡す actions には入れない）
  setOffline(offline: boolean): void
  // つなぎ直した常駐が別の版か（staleBuild）を入れる。ホストクライアントだけが使う（プラグインに渡す actions には入れない）
  setStaleBuild(stale: StaleBuild): void
  // 新しい版の確かめの結果（updateStatus）を入れる。ホストクライアントだけが使う（プラグインに渡す actions には入れない）
  setUpdateStatus(status: UpdateStatus): void
  // ホストどうしの入口の様子（hostStatus）を入れる。ホストクライアントだけが使う（プラグインに渡す actions には入れない）
  setHostStatus(status: HostStatus): void
  // ほかのホストの様子（hostPeers）を入れる。ホストクライアントだけが使う（プラグインに渡す actions には入れない）
  setHostPeers(peers: HostPeers): void
  // このホストのプラグインの版（hostPlugins）を入れる。ホストクライアントだけが使う（プラグインに渡す actions には入れない）
  setHostPlugins(plugins: HostPlugins): void
  // 右プレスボタンのコマンドの並びを commands にする（pickerMenu）。UI マッピングを渡す枠（ui/store-context.tsx）だけが使う（プラグインに渡す actions には入れない）
  setPickerMenu(commands: readonly CommandId[]): void
  // 描く所が止まったプラグイン plugins を stoppedPlugins に足す。描く所を包む枠（ui/plugin-view-boundary.tsx）だけが使う（プラグインに渡す actions には入れない）
  addStoppedPlugins(plugins: readonly string[]): void
  // 承認待ちの AI 間メッセージを入れる（pendingMessages）。ホストクライアントだけが使う（プラグインに渡す actions には入れない）
  setPendingMessages(messages: readonly PendingMessage[]): void
  // 承認待ちの AI 間メッセージに、承認（approve）かキャンセル（cancel）を頼む。base のフックを通して使う。ホストが無いか、頼めなければ投げる
  answerMessage(id: string, answer: "approve" | "cancel"): Promise<void>
  // ほかのホストについてホストに頼む（様子はホストの知らせで入る）。base のフックを通して使う。ホストが無いか、頼めなければ投げる
  askHosts(request: HostRequest): Promise<void>
  // 画面コードを、ホストに出してもらう（前のコードは使えなくなる）。base のフックを通して使う。ホストが無いか、頼めなければ投げる
  browserCode(): Promise<BrowserCode>
  // 画面 cookie を持つブラウザの一覧をホストに聞く。base のフックを通して使う。ホストが無いか、頼めなければ投げる
  browsersInUse(): Promise<readonly BrowserListed[]>
  // ブラウザ id の画面 cookie を取り消すのをホストに頼む（もう無ければ false）。base のフックを通して使う。ホストが無いか、頼めなければ投げる
  revokeBrowser(id: string): Promise<boolean>
  // 画面コードを打って画面 cookie を受ける（受けたら true）。開き方の案内が使う。受ける口が無ければ（HTTPS で開いた窓でなければ）false
  redeemCode(code: string): Promise<boolean>
  // 画面コードを打てる窓か（HTTPS で開いた、開き方の案内の窓）
  canRedeemCode(): boolean
  // 新しい版を今確かめるのをホストに頼む（結果はホストの知らせで入る）。base のフックを通して使う。ホストが無いか、頼めなければ投げる
  checkUpdate(): Promise<void>
  // 版を上げ始めるのをホストに頼む（様子はホストの知らせで入る）。上げられないか、もう上げていれば false。base のフックを通して使う。ホストが無いか、頼めなければ投げる
  runUpdate(): Promise<boolean>
  // 最後に版を上げたときの出力をホストに聞く。base のフックを通して使う。ホストが無いか、頼めなければ投げる
  updateLog(): Promise<string>
  // 窓を読み込み直す（画面の場所は URL に残る。書きかけ置き場の書きかけはホストクライアントが運ぶ）
  reloadWindow(): void
  // 書きかけ置き場（core/unfinished.ts）の、鍵 key（unfinishedKey）の書きかけ（無ければ NO_UNFINISHED）。描き直しを起こさない（打つたびに描き直さないため）。
  // 書きかけを預けるフック（ui/unfinished-hooks.ts）だけが使う（プラグインに渡す actions には入れない）
  unfinished(key: string): Unfinished | typeof NO_UNFINISHED
  // 書きかけを預ける（同じ鍵の物と入れ替える）・外す。書きかけを預けるフックだけが使う
  holdUnfinished(unfinished: Unfinished): void
  dropUnfinished(key: string): void
  // 窓を読み直すときに運ぶ書きかけ（持ち主のプラグインが入っていない物と、向け先のページ・ブック・レコードが無くなった物は除く）。ホストクライアントだけが使う
  unfinishedToCarry(): readonly Unfinished[]
  // この窓が、最後にフォーカスされた窓か（lastWindow）を入れる。ホストクライアントだけが使う（プラグインに渡す actions には入れない）
  setLastWindow(last: boolean): void
  // この窓の中に戻る先があるか（canGoBack）を入れる。ホストクライアントだけが使う（プラグインに渡す actions には入れない）
  setCanGoBack(can: boolean): void
  // 今の利用者の設定でのキーバインドの表（作り直すのは利用者の変更が変わったときだけ。画面がキーの名前を出すのに使う）
  keys(): KeyTable
  // プラグイン状態の宣言 id の値を value にする（undefined なら消す）。場所 at は、窓の範囲の宣言なら WINDOW_PLACE、ステージごとの宣言ならステージの id、スクリーンごとの宣言ならスクリーンの id。知らない id は E122、範囲が合わなければ E124、画面の場所に入れる宣言の形に合わない値は E123。
  // プラグインは、自分の kit と宣言を渡すフックを通して、自分の宣言だけを変える（プラグインに渡す actions には入れない）
  setPluginState(id: string, at: PluginPlace, value: unknown): void
  // ほかのプラグインの宣言に値を入れる道: 画面の場所に入れる宣言（address を持つ）の id と値だけで、宣言の形で確かめて入れる。入れたら true。
  // 宣言が無い・address が無い・形に合わない値・場所の無い範囲（ステージの宣言でステージを渡さない・開いていないスクリーン）は、何もせず false。
  // ステージの宣言は caller.stage のステージの値、窓の宣言は窓の値。スクリーンの宣言は、caller.screenDef（書き先のスクリーンの定義の id）の開いているスクリーン（複数なら最後にカレントにした 1 枚）の値、
  // screenDef を渡さなければ caller.screen（呼んだビューがいるスクリーン）の値（窓のカレントスクリーンには落とさない）。同じ値なら何も変わらない（ブラウザの履歴に積まない）。
  // ifNow を渡すと、その場所の今の値（無ければ宣言の既定）が ifNow と同じときだけ入れる（違えば何もせず false。base だけが使い、プラグイン API には出さない）
  setPluginStateById(
    id: string,
    value: unknown,
    caller: { screen?: string; screenDef?: string; stage?: string; ifNow?: { value: unknown } },
  ): boolean
  // 複数の値をまとめて書く（store には 1 回で書く。途中の、片方だけ変わった状態を知らせない）。1 つでも知らない id・範囲違い・形違いがあれば、何も書かずに error
  setPluginStates(changes: readonly (readonly [id: string, at: PluginPlace, value: unknown])[]): void
  // ブラウザの履歴に積むと宣言した宣言の id の組（今の台帳のもの。追加プラグインを取り込んだら変わる。ホストクライアントが、画面の場所が移動したかを決めるのに使う）
  pushing(): ReadonlySet<string>
  // 鍵 key の編集ロックを lock にする（null なら外す）。base のフック useEditLock を通して使う（プラグインに渡す actions には入れない）
  setEditLock(key: string, lock: EditLock | null): void
  // 取り込んだ追加プラグイン added を足して組み直す（前に足したものと置き換える）。状態は作ったときの初めに戻し、最後に読んだ行（作ったときの行か、そのあと受けた行）を新しい台帳で読み直す。
  // 追加プラグインは並びの順に 1 つずつ試し、台帳アセンブルで食い違う物（check が投げたものも）は、そのあとを試す台帳に入れない。
  // 1 つでも食い違えば、何も当てずに（前の台帳のまま）E317 を投げる。details は食い違った物ごとの E318（並びの順。plugin は id、reason は中の error の文）
  // check は、ビルトインプラグイン builtin と、試す追加プラグインまでの added を受ける
  use(added: readonly Plugin[], check?: (builtin: readonly Plugin[], added: readonly Plugin[]) => void): void
}

// 置き場所から読んだままのページとフォルダの行（形を確かめる前の値）
export interface LibraryRows {
  pages: readonly unknown[]
  folders: readonly unknown[]
  // 常駐が読めないと決めたブックの warning（行と同じ時点の物）。在れば、画面はそれらを判じずに読めないブックにする。ホストの無い窓とテストには無く、画面が全部を判じる
  unreadableBooks?: readonly Warning[]
}

// 行を今の機能台帳で読んだ物: 書庫の表 library と、読めないブックの warning・読めるブックの中の問題（core/book-read.ts の readLibrary）と、読めない物のフォルダの直下の物
export interface LibraryLoaded {
  library: Library
  warnings: readonly Warning[]
  partial: readonly Warning[]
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
    touched: {},
    participantCalls: {},
    participantReady: [],
    participantLive: {},
    trash,
    offline: false,
    staleBuild: null,
    updateStatus: null,
    hostStatus: null,
    hostPeers: null,
    hostPlugins: null,
    stoppedPlugins: new Set(),
    pendingMessages: [],
    askedContents: [],
    lastWindow: false,
    history: {},
    pluginValues: NO_PLUGIN_STATES,
    editLocks: {},
    printRequests: 0,
    backRequests: 0,
    canGoBack: false,
    historyReplaces: 0,
  }
}

// まだ見ていない AI の変更（act は常駐の changed の知らせの印。places は、その変更が変えた・足した・無くしたページとフォルダの id）が、この窓で見えた（seen）か、
// 見られる前に消えた（lost。ステージエントリ entry の分で、places はその中の物、lost は消えた所と AI が書いた値）
export type AIEditTicketOutcome =
  | { act: string; places: readonly string[]; outcome: "seen" }
  | { entry: string; act: string; places: readonly string[]; outcome: "lost"; lost: readonly LostValue[] }
// 見られる前に消えた所と値 1 つ: entry はページ・ブック・バインダの id、at はその行の中の道
export type LostValue = { entry: string } & Written

// 起動エラーの画面に出す物: 画面が起動を止めた理由の種類（kind。base の文言を引く）、原因の一覧と、直す手（ボタン）。
// 種類ごとに、画面の入口が作って createMatomezu に渡す（起動エラーの画面のほかは描かない窓）
export type StartupErrorKind = "plugins-not-added" // 追加プラグインのどれかを組めない
export interface StartupCause {
  name: string // 原因の名前（追加プラグインの id など）
  reason: string // 理由の文（作り手向けの error の文のまま）
}
// 直す手を行った結果: fixed は直せた（窓を読み直すので、もう押せない）、refused は断られた理由の文と残りの原因、unreachable は常駐につながらない（原因はそのまま）
export type StartupFixOutcome =
  | { state: "fixed" }
  | { state: "refused"; reason: string; causes: readonly StartupCause[] }
  | { state: "unreachable" }
export interface StartupError {
  kind: StartupErrorKind
  causes: readonly StartupCause[]
  fix: (causes: readonly StartupCause[]) => Promise<StartupFixOutcome> // 直す手。今出している原因の一覧を渡す
}

// 裏窓（AI に頼まれてページを描くために常駐が見えない形で起こしたブラウザの窓）が描く物と、描き終えたことの知らせ先。
// area が無ければページ全体を窓（width × height）に収まるよう縮めて描き、あればページのその所（ページの紙の左上からの px）だけを scale 倍で描く
export interface DrawRequest {
  page: string
  area?: { x: number; y: number; w: number; h: number }
  scale: number
  width: number
  height: number
  // 描き終えた: 描いた矩形（窓の左上からの px）か、描けない理由
  done(result: DrawResult): void
}
export type DrawResult = { x: number; y: number; w: number; h: number } | { error: string }

export interface StoreOptions<Ps extends readonly Plugin[] = readonly Plugin[]> {
  plugins: Ps // ビルトインプラグイン（ビルトインだけが書ける部品を書ける。キーバインドで追加プラグインより先に扱う）
  added?: readonly Plugin[] // 作ったときから入れる追加プラグイン（use で足す物と同じに扱う。use で置き換わらない）
  controlCenter?: ControlCenterId // コントロールセンターの定義の id。ブックの一覧・利用者の設定・対象の定義の種類を変えるアクションを許すかはこれが決める。無ければ、それらは断る
  books?: readonly Book[] // 最初に持つブック（開かない）
  autoSkin?: { light?: SkinId; dark?: SkinId } // 自動のスキン（OS の明暗に合わせる）で使うスキン。無ければ、表で最初に出てくるその明暗のスキン
  lang?: Lang | readonly string[] // 言語か、好む言語の並び（ブラウザの言語など）。インスタンスにある最初の言語を使い、無ければ英語
  saved?: LibraryRows // 残しておいたページとフォルダの行（ホストが読んだもの）。books の行と合わせて、今の機能台帳で読んだ書庫を持つ
  settings?: unknown // 残しておいた設定（ホストが読んだもの）。言語の項目が選んだ言語パックは、lang より優先して使う
  initial?: MatomezuState // 最初の状態をそのまま渡す（books と lang より優先する）
  newId?: () => string // ブック・ページ・アイテムの id のもとを振る。無ければ、どの世界でも重ならない uuid
  actor?: Actor // この窓でアクションを行う者（利用者かビジター。無ければ利用者）
  now?: () => string // アクションを行う時点（UTC の ISO 8601）を決める。無ければ今の時刻
  // アクションバルクを閉じたときに、行えたアクションの並びを知らせる（行い直しは知らせない）。ホストが確かめた答えを返せば、断られたアクションバルクの画面の履歴の段を捨てる。
  // answered は、断られたら呼び手が答えを受けて知らせるか（常駐の答えを待つ performConfirmed と、画面で先に行わずに送った物）
  observe?: (bulk: DoneBulk, answered: boolean) => Promise<HostAnswer> | undefined
  aiEditTicket?: (change: AIEditTicketOutcome) => void // まだ見ていない AI の変更が、この窓で見えたか、見られる前に画面の履歴に入らない変更（ゴミ箱から消すなど）で消えたときに知らせる
  visible?: () => boolean // 窓が見えているか（裏のタブなどで見えていない間は、まだ見ていない変更を見えたとしない。無ければいつも見えている）
  search?: (query: WideSearchQuery) => Promise<WideSearchAnswer> // ホストの言葉の検索（横断検索）。無ければ、どの言葉にも横断検索の当たりなし
  copyText?: (text: string) => Promise<void> // ブラウザのクリップボードに文字を書く。無ければ、書けないとして投げる（E404）
  downloadText?: (name: string, text: string) => void // 文字をファイルにしてブラウザのダウンロードで落とす。無ければ、落とせないとして投げる（E431）
  // ブラウザに copy のイベントを起こしてもらう（メニューから呼んだコピーを、キーと同じクリップボードの道で行うため）。起きたか返す。無ければ起こせない
  requestCopyEvent?: () => boolean
  // キー key でブラウザが起こすクリップボードのイベント（起こさなければ undefined）。無ければ、どのキーも起こさないとして、クリップボードを使うコマンドもその場で行う
  clipboardEventOf?: (key: string) => ClipboardUse | undefined
  // キーで待たせたクリップボードを使うコマンドが、ブラウザのクリップボードのイベントを待つ長さ（ミリ秒）。無ければ次のタイマーまで
  clipboardEventWaitMs?: number
  // アセット（画像のバイト列）をホストに置く口と、中身を読む URL。無ければ、置くと投げ（E416）、URL は NO_ASSET_URL
  // pages は、アセットを指すページの id を書庫の全部からホストに引いてもらう口（窓の表は変えない。無ければ、窓の表の中身を持つページから探す）。
  // type は、アセットの種類（MIME の type）をホストに聞く口（無いか分からなければ undefined）
  assetsHost?: {
    put(bytes: Blob): Promise<AssetPut>
    url(id: string): string
    pages?(asset: string): Promise<readonly string[]>
    type?(id: string): Promise<string | undefined>
  }
  // プラグインが配るファイルの URL を作る口（プラグインの id と、そのプラグインのファイルの中の道から）。無ければ NO_PLUGIN_FILE_URL
  pluginFilesHost?: { url(plugin: string, path: string): string; read?(plugin: string, path: string): Promise<unknown> }
  command?: string // 利用者が端末で打つ matomezu の名前。無ければ matomezu
  // 新しい版を確かめる・版を上げる・上げたときの出力を聞くのをホストに頼む口。無ければ、頼むと投げる（E409）
  updateHost?: { check(): Promise<void>; run(): Promise<boolean>; log(): Promise<string> }
  // ほかのホストについてホストに頼む口。無ければ、頼むと投げる（E412）
  hostsHost?: { ask(request: HostRequest): Promise<void> }
  // ほかのマシンのブラウザについてホストに頼む口（画面コードを出す・画面 cookie を持つブラウザの一覧・取り消す）。無ければ、頼むと投げる（E421）
  browsersHost?: {
    code(): Promise<BrowserCode>
    list(): Promise<readonly BrowserListed[]>
    revoke(id: string): Promise<boolean>
  }
  // 画面 cookie の無いブラウザが、画面コードを打って画面 cookie を受ける口（HTTPS で開いた、開き方の案内の窓だけが渡す）。受けたら true
  redeemCode?: (code: string) => Promise<boolean>
  // 承認待ちの AI 間メッセージの承認・キャンセルをホストに頼む口。無ければ、頼むと投げる（E414）
  messageHost?: { answer(id: string, answer: "approve" | "cancel"): Promise<void> }
  // 読めない物のフォルダについてホストに頼む口（完全に消す・無効にしたら移る物を数える）。無ければ、頼むと投げる（E406）
  unreadableHost?: {
    purge(id: string): Promise<Purged>
    movedIfOff(ids: readonly string[]): Promise<IfOff>
  }
  // 入れた追加プラグインのアンインストールと、その前の確かめをホストに頼む口。無ければ、頼むと投げる（E426）
  uninstallHost?: {
    uninstall(id: string): Promise<Uninstalled>
    ifUninstalled(id: string): Promise<IfUninstalled>
  }
  // ページを使っている所をホストに引いてもらう口。無ければ、頼むと投げる（E418）
  pageUsers?: (ids: readonly string[]) => Promise<PageUsers>
  setWindowTitle?: (title: string) => void // 窓のタイトルを替える。無ければ何もしない
  reloadWindow?: () => void // 窓を読み込み直す。無ければ何もしない
  windowTitle?: () => string // 今の窓のタイトル。無ければ空
  openInNewTab?: (url: string) => void // url をブラウザの新しいタブで開く。無ければ何もしない
  fontsCss?: string // 字の @font-face のファイルの URL（画面の文書の場所から引いた物）。無ければ空
  startupError?: StartupError // 起動エラーの画面に出す物（起動を止めた窓だけが渡す）
  drawRequest?: DrawRequest // 裏窓が描く物（裏窓だけが渡す）
  log?: (text: string, ...more: unknown[]) => void // 調べるための記録を、画面のコンソールに出し、常駐のログにも残す。無ければコンソールにだけ出す
  unreadableNotice?: UnreadableNotice // 窓を開く前に知らされた、読めない物のフォルダへ移った・戻った物（ホストクライアントが運んだ物）
  unfinished?: readonly Unfinished[] // 読み直す前の窓の書きかけ置き場にあった書きかけ（ホストクライアントが運んだ物）
}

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
