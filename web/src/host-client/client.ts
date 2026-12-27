// ホストクライアント: 画面がホスト（常駐サーバー）とブラウザに頼むこと（読む・行ったアクションを渡す・外の変化を受ける）を 1 つの型にまとめる。画面のコードは、この口からしか外に触らない。
// 実装は常駐に頼むもの（server.ts）。テストはメモリに持つもの（test/host-client/memory.ts）を使う

import type { AssetPut, CarryPacked } from "../core/assets"
import type { Lang } from "../core/i18n/i18n"
import type { IfOff, IfUninstalled, Purged, UnreadableNotice } from "../core/library-settle"
import type { PageUsers } from "../core/page-users"
import type { Unfinished } from "../core/unfinished"
import type { Warning } from "../core/warnings"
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
} from "../store/host-state"
import type { MatomezuInstance } from "../store/instance"
import type { StartupCause } from "../store/options"
import type { AIEditTicketOutcome, DoneBulk, HostAnswer, LibraryRows } from "../store/state"

// 起動のときに読むもの
export interface Loaded {
  saved: LibraryRows // 残しておいたページとフォルダの行。形に合うかは store が確かめる（createMatomezu の saved）
  settings: unknown // 残しておいた設定（無ければ undefined）。使える項目かは store が確かめる（createMatomezu の settings）
  plugins: readonly unknown[] // ホストが足した追加プラグイン（見た目を結んだもの）。プラグインかは台帳アセンブルが確かめる
  failed: readonly { id: string; error: unknown }[] // 読み込めなかった追加プラグインと理由（ほかのプラグインとブックは読む）
  disabled: readonly string[] // 利用者が有効にしていない追加プラグインの id（名乗りと文言だけで組む）
  // 見た目を、ビルトインプラグインと依存先だけで組めるかを確かめる追加プラグインごとの依存先（常駐が決めた組。ui/plugin.ts の undeclaredUi）
  closures: Readonly<Record<string, readonly string[]>>
  // 読み直す前の窓に知らされた、読めない物のフォルダへ移った・戻った物（その窓が自分で無効にして移した物は除く）。無ければ持たない
  unreadableNotice?: UnreadableNotice
  // 読み直す前の窓の書きかけ置き場にあった書きかけ（core/unfinished.ts）。無ければ持たない
  unfinished?: readonly Unfinished[]
}

export interface HostClient extends ServerRequests {
  load(): Promise<Loaded>
  // 実行ログ（呼び出しか warning）が変わったかもしれないときに知らせる（返す関数でやめる）
  watchDeveloperLog(told: () => void): () => void
  // 裏窓（AI に頼まれてページを描くために常駐が見えない形で起こしたブラウザの窓）で読む: 知らせにつながらず（窓に数えられない）、書きかけも運ばずに、ブックと設定とプラグインを読む
  loadToDraw(): Promise<Loaded>
  log(text: string, ...more: unknown[]): void // 調べるための記録を、画面のコンソールに出し、常駐のログにも残す（createMatomezu の log に渡す）
  observe(bulk: DoneBulk, answered: boolean): Promise<HostAnswer> // 画面で行ったアクションバルクを渡し、ホストが確かめた答えを待つ（createMatomezu の observe に渡す。answered もそこと同じ）
  // 窓を読み直す（つないだインスタンスの書きかけ置き場の書きかけを運ぶ。つなぐ前なら、読み直す前の窓が運んだ書きかけを運び直す。createMatomezu の reloadWindow に渡す）
  reload(): void
  // load で読んだもので作ったインスタンスとつなぐ（外の変化を入れ、残す）。切る関数を返す
  // needsReload は、言語 lang の訳をこの窓が持たないか。言語の設定がその言語に変わったことを常駐に確かめたら、窓を読み直す
  connect(instance: MatomezuInstance, needsReload?: (lang: Lang) => boolean): () => void
  // 画面が見つけた warning（UI マッピングの W010・置かなかったウィジェットの W016 など）をホストに知らせる。前に知らせたものと入れ替え、
  // つなぎ直すたびに知らせ直す（ホストは窓ごとに持ち、ほかの warning と集めてログと AI に出す）
  reportWarnings(warnings: readonly Warning[]): void
  // まだ見ていない AI の変更が、この窓で見えたか、見られる前に消えたこと（createMatomezu の aiEditTicket に渡す）。ホストは AI の変更ごとに残し、消えた物を AI に渡す
  reportAIEditTicket(change: AIEditTicketOutcome): void
  // load が開いた知らせのつながりを閉じる（起動を止めた窓が connect の前に呼ぶ）。常駐はこの窓を、AI の view・show の向け先に数えなくなる。
  // 閉じたあとは「plugins」の知らせでも読み直さない。disableScreenPlugins は閉じたあとも使える
  closeEvents(): void
  role(): "user" | "visitor" // この窓を開いたブラウザの役（最初の hello で決まる。visitor はビジターの窓: 何も書けない。createMatomezu の actor を決める）
  visible(): boolean // 窓が見えているか（裏のタブなどで見えていない間は、まだ見ていない変更を見えたとしない。createMatomezu の visible に渡す）
}

// 常駐への頼みのうち、確かめた状態を読まない物（server-requests.ts）
export interface ServerRequests {
  // ホストの言葉の検索（横断検索）。断られた・つながらなかったときは投げる。画面には createMatomezu の search で渡す
  search(query: WideSearchQuery): Promise<WideSearchAnswer>
  // 画像のバイト列を、アセットの置き場に置く（POST /api/assets）。受けなければ訳を返す。常駐が断るか（200 でない）つながらなければ E417 を投げる。画面には createMatomezu の assetsHost で渡す
  putAsset(bytes: Blob): Promise<AssetPut>
  // 書庫の物 entry を、郵便添付の運搬ファイルにまとめる（POST /api/carry-files）。添えられなければ訳を返す。常駐が断るか（200 でない）つながらなければ E467 を投げる
  packCarryFile(entry: string): Promise<CarryPacked>
  // アセット id の中身を読む URL（GET /api/assets/{id}）
  assetUrl(id: string): string
  // プラグイン plugin が配るファイル path を読む URL。ビルトインプラグインは、ビルドが画面の隣の files/<名前>/ に写した物、追加プラグインは常駐が配る api/plugins/<id>/files/ の物。道が外を指すか、id がどちらにも当たらなければ NO_PLUGIN_FILE_URL
  pluginFileUrl(plugin: string, path: string): string
  // プラグイン plugin が配る JSON のファイル path を読む（同じファイルは 1 度だけ読み、覚える）。配れなければ E423、読めなければ E424 を投げる（失敗は覚えない）
  readPluginFile(plugin: string, path: string): Promise<unknown>
  readPluginImage(plugin: string, file: string): Promise<Blob | undefined>
  // アセット id の種類（HEAD /api/assets/{id} の Content-Type。無いか、つながらなければ undefined）
  assetType(id: string): Promise<string | undefined>
  // 窓が組み込めなかった追加プラグイン plugins（name が id、reason が組めなかった理由の文）を、並びの順にホストで無効に戻す（アンインストールはしない。
  // ホストは、自分で組めなかった物と同じく、理由を W037 に残す）。全部無効にできたら窓を読み直して disabled、
  // できなかった物があれば、その id と理由で止めて refused（それより前の物は無効のまま）、常駐につながらなければ unreachable。常駐が断れば（200 でない）E405 を投げる
  disableScreenPlugins(plugins: readonly StartupCause[]): Promise<ScreenPluginsDisabled>
  // 入れた追加プラグイン id をアンインストールするのを頼む（窓は常駐の知らせで読み直す）。常駐が断るか（200 でない）つながらなければ E427 を投げる
  uninstallPlugin(id: string): Promise<Uninstalled>
  // 入れた追加プラグイン id をアンインストールしたら移る物・止まる物・消えるアノテーションの数を、書かずに数えてもらう。常駐が断るか（200 でない）つながらなければ E428 を投げる
  ifUninstalled(id: string): Promise<IfUninstalled>
  // 追加プラグインの入れる元 source を、インストールする前に常駐に読んでもらう。常駐が断るか（200 でない）つながらなければ E441 を投げる
  stagePlugin(source: PluginSource): Promise<Staged>
  // 読んでもらった入れる元 staged を、名乗る id が id のときだけインストールするのを頼む（窓は常駐の知らせで読み直す）。常駐が断るか（200 でない）つながらなければ E442 を投げる
  installStaged(staged: string, id: string): Promise<InstalledStaged>
  // 読んでもらった入れる元 staged を捨ててもらう（インストールを取りやめた。つながらなくても投げない）
  unstagePlugin(staged: string): Promise<void>
  // 読めない物のフォルダの直下の物 id を完全に消すのを頼む（変わった行は知らせで入る）。常駐が断るか（200 でない）つながらなければ E407 を投げる
  purgeUnreadable(id: string): Promise<Purged>
  // 追加プラグイン ids を無効にしたら読めない物のフォルダへ移る物を、書かずに数えてもらう。常駐が断るか（200 でない）つながらなければ E408 を投げる
  movedIfOff(ids: readonly string[]): Promise<IfOff>
  // ページ ids のそれぞれを使っている見える所のページを、常駐に引いてもらう（完全に消す前の確かめ）。常駐が断るか（200 でない）つながらなければ E419 を投げる
  pageUsers(ids: readonly string[]): Promise<PageUsers>
  // アセット asset を指すページの id を、常駐に書庫の全部から引いてもらう（落としたファイルと同じ物探し。窓の表は変えない）。
  // 常駐が断るか（200 でない）つながらなければ E420 を投げる
  assetPages(asset: string): Promise<readonly string[]>
  // 新しい版を今確かめるのを頼む（結果は知らせでも入る）。常駐が断るか（200 でない）つながらなければ E410 を投げる
  checkUpdate(): Promise<void>
  // 版を上げ始めるのを頼む（様子は知らせで入る）。上げられないか、もう上げていれば false。常駐が断るか（200 でない）つながらなければ E429 を投げる
  runUpdate(): Promise<boolean>
  // 最後に版を上げたときの出力。常駐が断るか（200 でない）つながらなければ E430 を投げる
  updateLog(): Promise<string>
  // バックアップの一覧と設定（GET /api/backup）・今すぐ取る（答えは取ったあとの一覧）・設定を変える・一覧の中の名前のバックアップからリストアする。
  // 常駐が断るか（200 でない）つながらなければ E444 を投げる
  backups(): Promise<BackupList>
  takeBackup(): Promise<BackupList>
  configureBackups(settings: BackupSettings): Promise<BackupConfigured>
  restoreBackup(name: string): Promise<BackupRestoring>
  // 実行ログ（GET /api/developer-log。epoch と after は前に読んだ物の続き）・呼び出しを消す。常駐が断るか（200 でない）つながらなければ E465 を投げる
  developerLog(epoch: number, after: number): Promise<DeveloperLog>
  clearDeveloperLog(): Promise<void>
  // 種類 subject の id のレコードのアーカイブ（zip。GET /api/archive）。常駐が断るか行えないか、つながらないか、答えの前に切れれば E446 を投げる
  exportArchive(subject: string, id: string, watch?: ArchiveWatch): Promise<Blob>
  // プロジェクトアーカイブの zip file の、元のレコードのフィールドを edits で直した、インポートの下見（POST /api/archive/preview）。
  // 常駐が断るか行えないか、つながらないか、答えの前に切れれば E447 を投げる
  previewArchive(
    file: Blob,
    edits: Readonly<Record<string, string>>,
    watch?: ArchiveWatch,
  ): Promise<ArchivePreviewAnswer>
  // プロジェクトアーカイブの zip file を、元のレコードのフィールドを edits で直してインポートする（POST /api/archive/import）。
  // replace は、同じ元のレコードを入れ替えると利用者が決めたか（今の在る無しと違えば常駐が断る）。常駐が断るか行えないか、つながらないか、答えの前に切れれば E448 を投げる
  importArchive(
    file: Blob,
    edits: Readonly<Record<string, string>>,
    replace: boolean,
    watch?: ArchiveWatch,
  ): Promise<ImportArchiveAnswer>
  // ほかのホストについて頼む（様子は知らせで入る）。常駐が断るか（200 でない）つながらなければ E413 を投げる
  askHosts(request: HostRequest): Promise<void>
  // 画面コードを出してもらう（POST /api/screen/code）。常駐が断るか（200 でない）つながらなければ E422 を投げる
  browserCode(): Promise<BrowserCode>
  // 画面 cookie を持つブラウザの一覧（GET /api/screen/browsers）。常駐が断るか（200 でない）つながらなければ E422 を投げる
  browsersInUse(): Promise<readonly BrowserListed[]>
  // ブラウザ id の画面 cookie を取り消す（POST /api/screen/browsers/revoke。もう無ければ false）。常駐が断るか（200 でない）つながらなければ E422 を投げる
  revokeBrowser(id: string): Promise<boolean>
  // ふだんのブラウザで matomezu を開いてもらう（POST /api/pane/open。内蔵ブラウザの窓だけ）。常駐が断るか、開けないか、つながらなければ E472 を投げる
  openUsualBrowser(): Promise<void>
  // 承認待ちの AI 間メッセージに、承認（approve）かキャンセル（cancel）を頼む（答えは知らせでも入る）。not-pending で断られても投げない（もう承認待ちでない）。常駐が断るか（200 でない）つながらなければ E415 を投げる
  answerMessage(id: string, answer: "approve" | "cancel"): Promise<void>
  // 許可の問い id の中身（GET /api/permission-asks/{id}。もう答えを待っていなければ undefined）。常駐が断るか（200 でない）つながらなければ E460 を投げる
  permissionCall(id: string): Promise<PermissionCall | undefined>
  // 許可の問い id に答える（POST /api/permission-asks/answer）。not-pending で断られても投げない（もう答えを待っていない）。常駐が断るか（200 でない）つながらなければ E460 を投げる
  answerPermission(id: string, answer: PermissionAnswer): Promise<void>
  // 自動判定の断り id の中身（GET /api/tool-denials/{id}。もう止まっていなければ undefined）。常駐が断るか（200 でない）つながらなければ E461 を投げる
  deniedCall(id: string): Promise<DeniedCall | undefined>
  // 自動判定の断り id の印を消す（POST /api/tool-denials/dismiss）。もう止まっていなくても投げない。常駐が断るか（200 でない）つながらなければ E461 を投げる
  dismissDenial(id: string): Promise<void>
}

// disableScreenPlugins の答え
export type ScreenPluginsDisabled =
  | { state: "disabled" }
  | { state: "refused"; id: string; reason: string }
  | { state: "unreachable" }
