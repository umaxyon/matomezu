// インスタンスの形: 台帳アセンブルしたものと、状態と操作と、ホストとブラウザに頼む口

import type { Actor } from "../core/actor"
import type { Address } from "../core/address"
import type { AssetPut, CarryPacked } from "../core/assets"
import type { CommandId } from "../core/catalog"
import type { ClipboardUse, ClipTransfer } from "../core/clipboard"
import type { IfOff, IfUninstalled, Purged, UnreadableNotice } from "../core/library-settle"
import type { PageUsers } from "../core/page-users"
import type { NO_UNFINISHED, Unfinished } from "../core/unfinished"
import type { WideSearchAnswer, WideSearchQuery } from "../core/wide-search"
import type { Actions } from "./actions"
import type {
  AiProgram,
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
  HostPeers,
  HostPlugins,
  HostRequest,
  HostStatus,
  ImportArchiveAnswer,
  InstalledStaged,
  PendingMessage,
  PermissionAnswer,
  PermissionAsk,
  PermissionCall,
  PluginSource,
  Staged,
  ToolDenial,
  Uninstalled,
  UpdateStatus,
} from "./host-state"
import type { KeyTable } from "./keys"
import type { DrawRequest, PaneSending, StartupError } from "./options"
import type { Assembled, Plugin } from "./plugin"
import type { PluginPlace } from "./plugin-state"
import type {
  DoneBulk,
  EditLock,
  ForeignChange,
  LibraryRows,
  ParticipantLive,
  ReadonlyStore,
  RecordedCall,
  StaleBuild,
} from "./state"

// インスタンス: 台帳アセンブルしたもの（機能台帳と、台帳アセンブルで決まる値）と、状態と操作。plugins は、台帳のもとにしたプラグイン（ビルトインと追加。画面の側が見た目を引く）、
// added はそのうちの追加プラグイン（作ったときに渡した物と、use で足した物。入れた順）
export interface MatomezuInstance<Ps extends readonly Plugin[] = readonly Plugin[]> extends Assembled, HostCalls {
  // この窓でアクションを行うアクター（利用者か、ビジターの窓ならビジター。インスタンスを作るときに決まり、組み直しても変わらない）。行えるかの問いも、この者で問う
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
  // ホストクライアントだけが使う（アクションを通さずに状態を入れ替えるので、プラグインに渡す actions には入れない）
  receive(
    world: LibraryRows & {
      // pages と folders は、置き場所から読んだままのページとフォルダ（書庫は、ここから読んで確かめる）
      settings: unknown
      annotations?: unknown
      recordAnnotations?: unknown // アノテーションの有るレコードの全部（[{subject, id, annotations}]）
      bookAnnotations?: unknown // アノテーションの有るブック・ブックの外のバインダの全部（id → 並び）
      records?: unknown
      counters?: unknown
      participantCalls?: Readonly<Record<string, string>>
      participantReady?: readonly string[]
      participantLive?: Readonly<Record<string, ParticipantLive>>
      recordedCalls?: Readonly<Record<string, readonly RecordedCall[]>>
      tendedRecords?: readonly string[]
    },
    replay: readonly DoneBulk[],
    change?: ForeignChange,
  ): void
  // まだ見ていない画面の履歴の段が見えたかを確かめ直す（窓が見えるようになったとき。ホストクライアントだけが使う。プラグインに渡す actions には入れない）
  checkSeen(): void
  // 窓が中身を持つステージエントリの id（core/held.ts の heldEntriesIn。ホストクライアントが常駐に名乗る。プラグインに渡す actions には入れない）
  heldEntries(): readonly string[]
  // 窓の中だけの書き込みを始める: このあと窓で行うアクションは常駐に送らず窓の中だけで行い、常駐から読み直すたびに本物の上に行い直す（画面の履歴にも入れない）。
  // 始める前に開いていたアクションバルクは、本物として送ってから始める。始めている間に呼んでも何もしない。base のフックが使う（プラグインに渡す actions には入れない）
  startWindowOnly(): void
  // 窓の中だけの書き込みを捨てる: 始めてから窓の中だけで行った物を全部消し、常駐から読んだ物（と、送り途中の本物の書き込み）の上の値に戻す。
  // 始めていなければ何もしない。base のフックが使う（プラグインに渡す actions には入れない）
  dropWindowOnly(): void
  // 窓の中だけの書き込みを始めているか（ホストクライアントは、その間、窓に出ている物と中身を持つ物を常駐に知らせない）
  windowOnly(): boolean
  // ブラウザのクリップボードのイベント（use。copy と cut はどちらも書く）が来たら呼ぶ: 待たせているコマンドがあれば、運ぶ物 transfer を常駐 host（窓の源）のクリップボードとして渡して行い、
  // 行ったか返す（ホストクライアントだけが使う。プラグインに渡す actions には入れない）
  clipboardEvent(use: ClipboardUse, transfer: ClipTransfer, host: string): boolean
  // 窓を開く前に知らされた、読めない物のフォルダへ移った・戻った物（作ったときに渡したもの。無ければ持たない）。base のフックを通して、窓を開いたあと 1 回知らせる
  unreadableNotice?: UnreadableNotice
  // 起動エラーの画面に出す物（作ったときに渡したもの。起動を止めた窓のほかは無い）。base のフック useStartupError を通して使う
  startupError?: StartupError
  // 裏窓が描く物（作ったときに渡したもの。裏窓のほかは無い）。base のフック useDrawRequest を通して使う
  drawRequest?: DrawRequest
  // 今の画面の場所（開いているブック・ページ・倍率・ずらす量・分割と、画面の場所に入れるプラグイン状態。core/address.ts・plugin-state.ts）。ホストクライアントだけが使う
  address(): Address
  // 画面の場所を address にする（core/address.ts の placeAt と、画面の場所に入れるプラグイン状態）。
  // ホストクライアントだけが使う（ブラウザの URL などの外から戻すとき。プラグインに渡す actions には入れない）
  locate(address: Address): void
  // 窓を開いて常駐につながったときに 1 度、窓を開いたときのアクション（ActionDef の runsAtWindowStart）を、それが窓から決まる事で答えた引数で、窓のアクターとして行う（ビジターの窓では visitorLocal の物だけが通る）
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
  // 部品を配る AI のプログラム（aiPrograms）を入れる。ホストクライアントだけが使う（プラグインに渡す actions には入れない）
  setAiPrograms(programs: readonly AiProgram[]): void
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
  // 画面で答えられる許可の問いを入れる（permissionAsks）。ホストクライアントだけが使う（プラグインに渡す actions には入れない）
  setPermissionAsks(asks: readonly PermissionAsk[]): void
  // 自動の判定に断られて止まっている AI の断りを入れる（toolDenials）。ホストクライアントだけが使う（プラグインに渡す actions には入れない）
  setToolDenials(denials: readonly ToolDenial[]): void
  // 書きかけ置き場（core/unfinished.ts）の、鍵 key（unfinishedKey）の書きかけ（無ければ NO_UNFINISHED）。描き直しを起こさない（打つたびに描き直さないため）。
  // 書きかけを預けるフック（ui/unfinished-hooks.ts）だけが使う（プラグインに渡す actions には入れない）
  unfinished(key: string): Unfinished | typeof NO_UNFINISHED
  // 鍵 key の書きかけのうち、描き始めたテキストForm に戻す物。戻すのは、読み直す前の窓から運ばれた物だけ（この窓で預けた物は、預けた所がまだ値を持っているので、ほかの所に写さない）
  unfinishedToRestore(key: string): Unfinished | typeof NO_UNFINISHED
  // 書きかけを預ける（同じ鍵の物と入れ替える）・外す。書きかけを預けるフックだけが使う。
  // written を渡すと、それが偽を返すようになったら、その書きかけは無い物とする（描いていないテキストForm の書きかけは、外すフックがいないため）
  holdUnfinished(unfinished: Unfinished, written?: () => boolean): void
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
  // 鍵 key の所が進めているレコードを ids にする（空なら外す）。フック useTendRecords を通して使う（プラグインに渡す actions には入れない）
  setTending(key: string, ids: readonly string[]): void
  // 取り込んだ追加プラグイン added を足して組み直す（前に足したものと置き換える）。状態は作ったときの初めに戻し、最後に読んだ行（作ったときの行か、そのあと受けた行）を新しい台帳で読み直す。
  // 追加プラグインは並びの順に 1 つずつ試し、台帳アセンブルで食い違う物（check が投げたものも）は、そのあとを試す台帳に入れない。
  // 1 つでも食い違えば、何も当てずに（前の台帳のまま）E317 を投げる。details は食い違った物ごとの E318（並びの順。plugin は id、reason は中の error の文）
  // check は、ビルトインプラグイン builtin と、試す追加プラグインまでの added を受ける
  use(added: readonly Plugin[], check?: (builtin: readonly Plugin[], added: readonly Plugin[]) => void): void
}

// ホストとブラウザに頼む口: 作るときに渡した口（StoreOptions）へ渡すだけの物（store/host-calls.ts）。ホストが無ければ、それぞれに書いたとおり投げるか既定を返す
export interface HostCalls {
  // ホストの言葉の検索（横断検索）。base のフック useWideSearch を通して使う（プラグインに渡す actions には入れない）。
  // ホストが無いか、頼めなければ、投げる（検索の見た目が受ける）
  search(query: WideSearchQuery): Promise<WideSearchAnswer>
  // ブラウザのクリップボードに文字を書く。base のフック useCopyText を通して使う（プラグインに渡す actions には入れない）。書けなければ投げる
  copyText(text: string): Promise<void>
  // 文字 text をファイル name にしてブラウザのダウンロードで落とす。base のフック useDownloadText を通して使う（プラグインに渡す actions には入れない）。落とせなければ投げる
  downloadText(name: string, text: string): void
  // 中身 file をファイル name にしてブラウザのダウンロードで落とす。base のフックを通して使う（プラグインに渡す actions には入れない）。落とせなければ投げる
  downloadFile(name: string, file: Blob): void
  // 画面の文書と同じ所の、画像か字のファイル url の中身を読む（HTML の書き出しが、アセットと字のファイルを中に入れるため）。base のフックを通して使う（プラグインに渡す actions には入れない）。
  // 口が無いか、読んでよいファイルでないか、読めなければ投げる
  readFile(url: string): Promise<Blob>
  // 画像のバイト列をホストのアセットの置き場に置く（アクションの外。答えの id をページが指す）。base のフック useImportAsset を通して使う（プラグインに渡す actions には入れない）。
  // ホストが無いか、頼めなければ投げる
  putAsset(bytes: Blob): Promise<AssetPut>
  // 書庫の物 entry を、郵便添付の運搬ファイルにまとめて置き場に入れるのをホストに頼む（アクションの外。答えの札をレターが持つ）。base の郵便が使う（プラグインに渡す actions には入れない）。
  // ホストが無いか、頼めなければ投げる
  packCarryFile(entry: string): Promise<CarryPacked>
  // アセット id の中身を読む URL（ホストが無ければ NO_ASSET_URL）。base のフック useAssetUrl を通して使う
  assetUrl(id: string): string
  // プラグイン plugin（プラグインの id）が配るファイル path（そのプラグインのファイルの中の道）を読む URL（配れなければ NO_PLUGIN_FILE_URL）。base のフックを通して使う
  pluginFileUrl(plugin: string, path: string): string
  // プラグイン plugin が配る JSON のファイル path の中身（形は読む側が確かめる）。base のフックを通して使う。配れないか読めなければ投げる
  readPluginFile(plugin: string, path: string): Promise<unknown>
  readPluginImage(plugin: string, file: string): Promise<Blob | undefined>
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
  // 追加プラグインの入れる元 source を、インストールする前にホストに読んでもらう（設定画面のインストールのダイアログから）。
  // base のフックを通して使う（プラグインに渡す actions には入れない）。ホストが無いか、頼めなければ投げる
  stagePlugin(source: PluginSource): Promise<Staged>
  // 読んでもらった入れる元 staged を、名乗る id が id のときだけインストールするのをホストに頼む（インストールの確かめから）。
  // base のフックを通して使う（プラグインに渡す actions には入れない）。ホストが無いか、頼めなければ投げる
  installStaged(staged: string, id: string): Promise<InstalledStaged>
  // 読んでもらった入れる元 staged を捨ててもらう（インストールを取りやめた）。base のフックを通して使う
  unstagePlugin(staged: string): Promise<void>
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
  // 字体 family（引用符の無い名前）のよく使う字を先に読む（初めてページを描くときに取りに行かない）。base が今の言語で頼む（プラグイン API には出さない）。口が無ければ何もしない
  preloadFont(family: string): void
  // 調べるための記録を残す（作ったときに渡した log。無ければコンソールにだけ出す）。土台だけが使う（プラグインに渡す actions には入れない）
  log(text: string, ...more: unknown[]): void
  // 承認待ちの AI 間メッセージに、承認（approve）かキャンセル（cancel）を頼む。base のフックを通して使う。ホストが無いか、頼めなければ投げる
  answerMessage(id: string, answer: "approve" | "cancel"): Promise<void>
  // 許可の問い id の中身を読む（もう答えを待っていなければ undefined）。base のフックを通して使う（プラグイン API には出さない）。ホストが無いか、読めなければ投げる
  permissionCall(id: string): Promise<PermissionCall | undefined>
  // 許可の問い id に、利用者として答える。base のフックを通して使う（プラグイン API には出さない）。ホストが無いか、頼めなければ投げる
  answerPermission(id: string, answer: PermissionAnswer): Promise<void>
  // 断り id の中身を読む（もう止まっていなければ undefined）。base のフックを通して使う（プラグイン API には出さない）。ホストが無いか、読めなければ投げる
  deniedCall(id: string): Promise<DeniedCall | undefined>
  // 断り id の印を消す。base のフックを通して使う（プラグイン API には出さない）。ホストが無いか、頼めなければ投げる
  dismissDenial(id: string): Promise<void>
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
  // 内蔵ブラウザの窓か（AI も画面を読める）
  inPane(): boolean
  // 利用者が押せば送れるか（内蔵ブラウザの窓でなければ、いつも ready）と、その変わりの知らせ（止める関数を返す）
  paneSending(): PaneSending
  watchPaneSending(listener: () => void): () => void
  // 通常のブラウザで matomezu を開くのをホストに頼む。base のフックを通して使う。内蔵ブラウザの窓でないか、開けなければ投げる
  openUsualBrowser(): Promise<void>
  // 画面コードを打てる窓か（HTTPS で開いた、開き方の案内の窓）
  canRedeemCode(): boolean
  // 新しい版を今確かめるのをホストに頼む（結果はホストの知らせで入る）。base のフックを通して使う。ホストが無いか、頼めなければ投げる
  checkUpdate(): Promise<void>
  // 版を上げ始めるのをホストに頼む（様子はホストの知らせで入る）。上げられないか、もう上げていれば false。base のフックを通して使う。ホストが無いか、頼めなければ投げる
  runUpdate(): Promise<boolean>
  // 最後に版を上げたときの出力をホストに聞く。base のフックを通して使う。ホストが無いか、頼めなければ投げる
  updateLog(): Promise<string>
  // バックアップの一覧と設定を聞く・今すぐ取る（答えは取ったあとの一覧）・設定を変える・一覧の中の名前のバックアップからリストアするのをホストに頼む。
  // base のフックを通して使う。ホストが無いか、頼めなければ投げる
  backups(): Promise<BackupList>
  takeBackup(): Promise<BackupList>
  configureBackups(settings: BackupSettings): Promise<BackupConfigured>
  restoreBackup(name: string): Promise<BackupRestoring>
  // 実行ログをホストに聞く（epoch と after は、前に読んだ物の epoch と最後の番号。続きだけが来る）・呼び出しを全部消す・変わったかもしれないと知らされる（返す関数でやめる）。
  // base のフックを通して使う。ホストが無いか、頼めなければ投げる
  developerLog(epoch: number, after: number): Promise<DeveloperLog>
  clearDeveloperLog(): Promise<void>
  watchDeveloperLog(told: () => void): () => void
  // 種類 subject の id のレコードのアーカイブ（zip）をホストに頼む。base のフックを通して使う。ホストが無いか、頼めなければ投げる
  exportArchive(subject: string, id: string, watch?: ArchiveWatch): Promise<Blob>
  // プロジェクトアーカイブの zip file の、元のレコードのフィールドを edits で直した、インポートの下見をホストに頼む。base のフックを通して使う。ホストが無いか、頼めなければ投げる
  previewArchive(
    file: Blob,
    edits: Readonly<Record<string, string>>,
    watch?: ArchiveWatch,
  ): Promise<ArchivePreviewAnswer>
  // プロジェクトアーカイブの zip file を、edits で直してインポートするようホストに頼む（replace は入れ替えると決めたか）。base のフックを通して使う
  importArchive(
    file: Blob,
    edits: Readonly<Record<string, string>>,
    replace: boolean,
    watch?: ArchiveWatch,
  ): Promise<ImportArchiveAnswer>
  // 窓を読み込み直す（画面の場所は URL に残る。書きかけ置き場の書きかけはホストクライアントが運ぶ）
  reloadWindow(): void
}
