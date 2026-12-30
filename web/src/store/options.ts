// インスタンスを作るときに渡す物: プラグインと、ホストとブラウザの口と、起動エラーの画面・裏窓が描く物

import type { Actor } from "../core/actor"
import type { AssetPut, CarryPacked } from "../core/assets"
import type { ControlCenterId, SkinId } from "../core/catalog"
import type { ClipboardUse } from "../core/clipboard"
import type { Lang } from "../core/i18n/i18n"
import type { IfOff, IfUninstalled, Purged, UnreadableNotice } from "../core/library-settle"
import type { PageUsers } from "../core/page-users"
import type { Book } from "../core/schema/book"
import type { Unfinished } from "../core/unfinished"
import type { WideSearchAnswer, WideSearchQuery } from "../core/wide-search"
import type {
  ArchivePreviewAnswer,
  ArchiveWatch,
  BackupConfigured,
  BackupList,
  BackupRestoring,
  BackupSettings,
  BrowserCode,
  BrowserListed,
  DeniedCall,
  DeveloperLog,
  HostRequest,
  ImportArchiveAnswer,
  InstalledStaged,
  PermissionAnswer,
  PermissionCall,
  PluginSource,
  Staged,
  Uninstalled,
} from "./host-state"
import type { Plugin } from "./plugin"
import type { AIEditTicketOutcome, DoneBulk, HostAnswer, LibraryRows, MatomezuState } from "./state"

// 起動エラーの画面に出す物: 画面が起動を止めた理由の種類（kind。base の文言を引く）、原因の一覧と、直す手（ボタン。この窓で直せなければ無い）。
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
  fix?: (causes: readonly StartupCause[]) => Promise<StartupFixOutcome> // 直す手。今出している原因の一覧を渡す（ビジターの窓など、書けない窓には無い）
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

// 内蔵ブラウザの窓から、利用者が押せば送れるか: ready 送れる・busy AI がツールを動かしている間は送れない・typing 同じで、AI が字を入れるかもしれない・lost もう送れない（AI が開き直すまで）
export type PaneSending = "ready" | "busy" | "typing" | "lost"
// 内蔵ブラウザの窓で、利用者が最後に押した事が、今も常駐に通るか: taken は通る、stale は通らない（押したあとに AI がツールを動かした・送れない時に押した）、none はまだ誰も押していない、undone は AI が字を入れたかもしれないテキストForm を、窓が閉じている
export type PanePress = "taken" | "stale" | "none" | "undone"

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
  newId?: () => string // ブック・ページ・アイテムの id のもとを振る。無ければ、どこでも重ならない uuid
  actor?: Actor // この窓でアクションを行うアクター（利用者かビジター。無ければ利用者）
  now?: () => string // アクションを行う時点（UTC の ISO 8601）を決める。無ければ今の時刻
  // アクションバルクを閉じたときに、行えたアクションの並びを知らせる（行い直しは知らせない）。ホストが確かめた答えを返せば、断られたアクションバルクの画面の履歴の段を捨てる。
  // answered は、断られたら呼び手が答えを受けて知らせるか（常駐の答えを待つ performConfirmed と、画面で先に行わずに送った物だけのアクションバルク）
  observe?: (bulk: DoneBulk, answered: boolean) => Promise<HostAnswer> | undefined
  aiEditTicket?: (change: AIEditTicketOutcome) => void // まだ見ていない AI の変更が、この窓で見えたか、見られる前に画面の履歴に入らない変更（ゴミ箱から消すなど）で消えたときに知らせる
  visible?: () => boolean // 窓が見えているか（裏のタブなどで見えていない間は、まだ見ていない変更を見えたとしない。無ければいつも見えている）
  search?: (query: WideSearchQuery) => Promise<WideSearchAnswer> // ホストの言葉の検索（横断検索）。無ければ、どの言葉にも横断検索の当たりなし
  copyText?: (text: string) => Promise<void> // ブラウザのクリップボードに文字を書く。無ければ、書けないとして投げる（E404）
  downloadText?: (name: string, text: string) => void // 文字をファイルにしてブラウザのダウンロードで落とす。無ければ、落とせないとして投げる（E431）
  downloadFile?: (name: string, file: Blob) => void // 中身をファイルにしてブラウザのダウンロードで落とす。無ければ、落とせないとして投げる（E431）
  readFile?: (url: string) => Promise<Blob> // 画面の文書と同じ所の、画像か字のファイル url の中身を読む。無ければ、読めないとして投げる（E449）
  // ブラウザに copy のイベントを起こしてもらう（メニューから呼んだコピーを、キーと同じクリップボードの道で行うため）。起きたか返す。無ければ起こせない
  requestCopyEvent?: () => boolean
  // キー key でブラウザが起こすクリップボードのイベント（起こさなければ undefined）。無ければ、どのキーも起こさないとして、クリップボードを使うコマンドもその場で行う
  clipboardEventOf?: (key: string) => ClipboardUse | undefined
  // キーで待たせたクリップボードを使うコマンドが、ブラウザのクリップボードのイベントを待つ長さ（ミリ秒）。無ければ次のタイマーまで
  clipboardEventWaitMs?: number
  // 今の状態を画面が描いてから run を呼ぶ。無ければ、時間のかかる計算（runHeavy）も待たずに行う
  afterPaint?: (run: () => void) => void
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
  pluginFilesHost?: {
    image?(plugin: string, file: string): Promise<Blob | undefined>
    url(plugin: string, path: string): string
    read?(plugin: string, path: string): Promise<unknown>
  }
  command?: string // 利用者が端末で打つ matomezu の名前。無ければ matomezu
  // 新しい版を確かめる・版を上げる・上げたときの出力を聞くのをホストに頼む口。無ければ、頼むと投げる（E409）
  updateHost?: { check(): Promise<void>; run(): Promise<boolean>; log(): Promise<string> }
  // バックアップの一覧と設定を聞く・今すぐ取る・設定を変える・リストアするのをホストに頼む口。無ければ、頼むと投げる（E443）
  backupHost?: {
    list(): Promise<BackupList>
    take(): Promise<BackupList>
    configure(settings: BackupSettings): Promise<BackupConfigured>
    restore(name: string): Promise<BackupRestoring>
  }
  // 実行ログを聞く・消す・変わりを知らせてもらうのをホストに頼む口。無ければ、頼むと投げる（E464）
  developerLogHost?: {
    read(epoch: number, after: number): Promise<DeveloperLog>
    clear(): Promise<void>
    watch(told: () => void): () => void
  }
  // レコードのアーカイブ（zip）と、アーカイブのインポートの下見とインポートをホストに頼む口。無ければ、頼むと投げる（E445）
  archiveHost?: {
    export(subject: string, id: string, watch?: ArchiveWatch): Promise<Blob>
    preview(file: Blob, edits: Readonly<Record<string, string>>, watch?: ArchiveWatch): Promise<ArchivePreviewAnswer>
    import(
      file: Blob,
      edits: Readonly<Record<string, string>>,
      replace: boolean,
      watch?: ArchiveWatch,
    ): Promise<ImportArchiveAnswer>
  }
  // ほかのホストについてホストに頼む口。無ければ、頼むと投げる（E412）
  hostsHost?: { ask(request: HostRequest): Promise<void> }
  // ほかのマシンのブラウザについてホストに頼む口（画面コードを出す・画面 cookie を持つブラウザの一覧・取り消す）。無ければ、頼むと投げる（E421）
  browsersHost?: {
    code(): Promise<BrowserCode>
    list(): Promise<readonly BrowserListed[]>
    revoke(id: string): Promise<boolean>
  }
  // 内蔵ブラウザの窓だけが渡す口: 今送れるか（PaneSending）とその変わりの知らせ、最後に押した事が今も通るか（通らないアクションは、行わずに断る）、常駐に通常のブラウザで matomezu を開いてもらう。無ければ、内蔵ブラウザの窓でない（開くのを頼むと投げる。E471）
  paneHost?: {
    sending(): PaneSending
    watch(listener: () => void): () => void
    press(): PanePress
    openUsualBrowser(): Promise<void>
  }
  // 画面 cookie の無いブラウザが、画面コードを打って画面 cookie を受ける口（HTTPS で開いた、開き方の案内の窓だけが渡す）。受けたら true
  redeemCode?: (code: string) => Promise<boolean>
  // 承認待ちの AI 間メッセージの承認・キャンセルをホストに頼む口。無ければ、頼むと投げる（E414）
  messageHost?: { answer(id: string, answer: "approve" | "cancel"): Promise<void> }
  // 許可の問いの中身を読み（call）、利用者の答えを渡し（answer）、自動判定の断りの中身を読み（denied）、その印を消す（dismiss）口。無ければ、頼むと投げる（E459）
  permissionHost?: {
    call(id: string): Promise<PermissionCall | undefined>
    answer(id: string, answer: PermissionAnswer): Promise<void>
    denied(id: string): Promise<DeniedCall | undefined>
    dismiss(id: string): Promise<void>
  }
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
  // 追加プラグインのインストール（入れる元を読む・確かめた物を入れる・取りやめる）をホストに頼む口。無ければ、頼むと投げる（E440）
  installHost?: {
    stage(source: PluginSource): Promise<Staged>
    install(staged: string, id: string): Promise<InstalledStaged>
    unstage(staged: string): Promise<void>
  }
  // ページを使っている所をホストに引いてもらう口。無ければ、頼むと投げる（E418）
  pageUsers?: (ids: readonly string[]) => Promise<PageUsers>
  // 書庫の物を郵便添付の運搬ファイルにまとめてもらう口。無ければ、頼むと投げる（E466）
  packCarryFile?: (entry: string) => Promise<CarryPacked>
  setWindowTitle?: (title: string) => void // 窓のタイトルを替える。無ければ何もしない
  reloadWindow?: () => void // 窓を読み込み直す。無ければ何もしない
  windowTitle?: () => string // 今の窓のタイトル。無ければ空
  openInNewTab?: (url: string) => void // url をブラウザの新しいタブで開く。無ければ何もしない
  fontsCss?: string // 字の @font-face のファイルの URL（画面の文書の場所から引いた物）。無ければ空
  preloadFont?: (family: string) => void // 字体のよく使う字を先に読む。無ければ何もしない
  startupError?: StartupError // 起動エラーの画面に出す物（起動を止めた窓だけが渡す）
  drawRequest?: DrawRequest // 裏窓が描く物（裏窓だけが渡す）
  log?: (text: string, ...more: unknown[]) => void // 調べるための記録を、画面のコンソールに出し、常駐のログにも残す。無ければコンソールにだけ出す
  unreadableNotice?: UnreadableNotice // 窓を開く前に知らされた、読めない物のフォルダへ移った・戻った物（ホストクライアントが運んだ物）
  unfinished?: readonly Unfinished[] // 読み直す前の窓の書きかけ置き場にあった書きかけ（ホストクライアントが運んだ物）
}
