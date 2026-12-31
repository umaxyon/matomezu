// 常駐だけが持つホストの様子の形: 新しい版の確かめ・ホストどうしの入口（ファイアウォール・WSLプロキシ・LAN の画面の入口）・画面 cookie を持つブラウザ・ペアリングしたホストと見つけたホスト・プラグインの版・承認待ちの AI 間メッセージと、ほかのホストについてホストに頼む事

import type { ImportPreview } from "../core/archive-import"
import type { IfOff } from "../core/library-settle"

// 実行ログ（常駐の developer_log.go の DeveloperLog）: on は設定が入か、epoch は消すたびに変わる番号、calls は呼び出し（古い順）、warnings は今の warning。
// 呼び出しの workroom は呼んだときのワークルームの名前、at は並べて頼んだアクションのうち断られた物の番号、permission は止めた認可ステップの id、
// args は断られた・失敗したアクションの引数の文（argsCut なら長いので途中まで）。無いフィールドは、その事が無い
export interface DeveloperLogCall {
  seq: number
  time: string
  tool: string
  read?: string | undefined
  actions: readonly { action: string; on?: Readonly<Record<string, unknown>> | undefined }[]
  outcome: "ok" | "refused" | "failed"
  reason?: string | undefined
  detail?: string | undefined
  at?: number | undefined
  workroom?: string | undefined
  permission?: string | undefined
  args?: string | undefined
  argsCut?: boolean | undefined
}
export interface DeveloperLogWarning {
  code: string
  plugin: string
  text: string
}
export interface DeveloperLog {
  on: boolean
  epoch: number
  calls: readonly DeveloperLogCall[]
  warnings: readonly DeveloperLogWarning[]
}
// バックアップの一覧と設定（常駐の backup.go の BackupList）: database は常駐が使う データベースの接続文字列（パスワードは伏せた物）、daily は毎日取るか、keep は残す数（毎日の分と今すぐ取った分）、dir は今の置き場、
// defaultDir は既定の置き場。entries は今の置き場のバックアップ（新しい順）: name は常駐がリストアする物を見分ける名前、kind は取ったきっかけ、
// at は取った時刻（ISO 8601）、size はバイト数、newer はこの版より新しい版のデータの形（リストアできない）。
// restoreFailed は、画面から頼んだリストアが入れ替えられずに終わり、常駐が元のデータのまま立ち直った（次にリストアを頼むまで）
export interface BackupList {
  database: string
  daily: "on" | "off"
  keep: number
  dir: string
  defaultDir: string
  entries: readonly BackupEntry[]
  restoreFailed: boolean
}
export interface BackupEntry {
  name: string
  kind: string
  at: string
  size: number
  newer: boolean
}
// 変えるバックアップの設定（無い項目はそのまま。置き場 dir は空なら既定の置き場）
export interface BackupSettings {
  daily?: "on" | "off"
  keep?: number
  dir?: string
}
// 設定を変えた答え: 変えた（今の一覧）か、置き場に書けなかった
export type BackupConfigured = { ok: true; backups: BackupList } | { ok: false; reason: "not-writable" }
// プロジェクトアーカイブの、インポートの下見の答え（常駐の archive_import.go）: 下見（core/archive-import.ts の ImportPreview と、入れてよいか importable と、
// 入れる物か入れ替える物をどこかの窓で利用者が直しているか beingEdited と、抜いて入れる画像 leftOutImages）か、
// 受けなかった訳（プロジェクトアーカイブでない・この版より新しい版が書き出した）
export type ArchivePreviewAnswer =
  | { ok: true; preview: ArchivePreview }
  | { ok: false; reason: "not-archive" | "newer" }
export type ArchivePreview = ImportPreview & { importable: boolean; beingEdited?: true; leftOutImages?: LeftOut }
// この常駐が受けないので抜いて入れる画像: 枚数と、それを指すレコードかページのあるブックの題名（分からない画像の分は無い。同じ画像がもう置いてあれば数えない）
type LeftOut = { count: number; places: readonly string[] }
// プロジェクトアーカイブのインポートの答え: 入れた（ok）か、受けなかった訳（下見と同じ訳と、書く前に確かめ直して入れられなかった not-importable と、
// 入れる物か入れ替える物をどこかの窓で利用者が直している being-edited と、書き込みを始める前にやめた cancelled。どれも何も変わっていない）
export type ImportArchiveAnswer =
  | { ok: true }
  | { ok: false; reason: "not-archive" | "newer" | "not-importable" | "being-edited" | "cancelled" }
// エクスポート・インポートの下見・インポートの進み具合: している事（reading 下見がファイルを確かめている・checking インポートが入れる前の確かめをしている・
// writing インポートが書き込んでいる。やめられない・exporting エクスポート）と、全体の割合（%）
export interface ArchiveProgress {
  step: "reading" | "checking" | "writing" | "exporting"
  percent: number
}
// 進み具合を受ける関数 told と、やめる合図 signal（インポートは、書き込みを始める前ならやめて cancelled と答え、始めた後なら入れ終えて ok と答える）
export interface ArchiveWatch {
  told?: (progress: ArchiveProgress) => void
  signal?: AbortSignal
}
// リストアを頼んだ答え: 始めた（常駐は止まって立ち直る）か、一覧に無い・この版より新しい版のデータの形
export type BackupRestoring = { ok: true } | { ok: false; reason: "unknown" | "newer" }

// 版の確認結果: state は unchecked（未確認）・current（使用中の版が最新）・newer（使用中の版より後の版 latest がある）・dev（開発の版なので確かめない）。
// checkedAt は最後に聞けた時刻（ISO 8601 の UTC）。
// run は画面から版を上げる様子: ready（上げられる）・running（上げている）・failed（上げられなかったか、上げる途中でできなかった事がある。もう一度上げられる）。無ければ、画面から上げられない
export interface UpdateStatus {
  state: "unchecked" | "current" | "newer" | "dev"
  version: string
  latest?: string
  checkedAt?: string
  run?: "ready" | "running" | "failed"
  // 更新した matomezu のフックを、利用者が承認し直すまで止めている AI のプログラム（AiProgram の id）。無ければ無い
  hooksStopped?: readonly string[]
}

// ホストどうしの入口の様子: hostId はこのホストの id（鍵の指紋）、name はホスト名（設定か、無ければ OS のホスト名 osHostName）、
// open は入口が開いているか（port と、待ち受けアドレスの番地 addrs）、wsl は WSL で動いているか、failed は開こうとして開けなかったときの理由、
// wslProxy は WSLプロキシの様子と wslProxyAddrs はその待ち受けアドレスの番地（NAT の WSL で入口が開いているときだけ）、
// firewall は Windows のファイアウォールの規則の様子（Windows で直に動き、つなぐが入のときだけ。許可している間だけ入口を開く）、
// macFirewall は Mac のファイアウォールが matomezu を止めている様子（止めているとはっきり読めて、LAN で待つ物が要る間だけ。blocked は matomezu の行が止めている、block-all はすべてブロック）、
// connect は入口がどちらの「ほかのホストとつなぐ」に合わせ終えたか（無ければ切）
// （port-in-use は覚えたポート port がほかに使われていた、listen はそのほか。覚えたポートは取り直さない。足してもらったファイアウォールの規則や相手が覚えた番号を壊さないため）
export interface HostStatus {
  hostId: string
  name: string
  osHostName: string
  open: boolean
  port?: number
  addrs?: readonly string[]
  wsl?: boolean
  failed?: "port-in-use" | "listen"
  wslProxy?: WslProxyState
  wslProxyAddrs?: readonly string[]
  firewall?: FirewallState
  macFirewall?: "blocked" | "block-all"
  connect?: boolean
  screen?: LanScreenStatus
}

// LAN の画面の入口（ほかのマシンのブラウザから画面を使う入口）の様子: open は開いているか、port はそのポート、addrs はほかのマシンのブラウザが開く番地（開いているときだけ。
// NAT の WSL では WSLプロキシが待つ Windows の番地）、failed は開けなかった理由、firewall はそのポートの規則の様子（規則を見る常駐で、ほかのマシンのブラウザから使うが入のときだけ）、
// wslProxy は WSLプロキシがそのポートで待つ様子（NAT の WSL で開いているときだけ）
export interface LanScreenStatus {
  open: boolean
  port?: number
  addrs?: readonly string[]
  failed?: "port-in-use" | "listen"
  firewall?: FirewallState
  wslProxy?: WslProxyState
}

// 画面コード（code）と、使える期限（expiry。ISO の時刻）
export interface BrowserCode {
  code: string
  expiry: string
}

// 画面 cookie を持つブラウザ 1 つ: id（取り消すときに渡す）、browser・os は User-Agent から決めた名前（分からなければ無い）、from はコードを受けた番地（このマシンなら無い）、
// used は最後に使った時刻（ISO）、current は頼んだブラウザ自身か
export interface BrowserListed {
  id: string
  browser?: string
  os?: string
  from?: string
  used: string
  current: boolean
}

// Windows のファイアウォールの規則の様子: allowed は規則がそろって効いている、absent は matomezu の規則が無い（許可していない）、
// ineffective は許可しようとしたがつなげない（UAC が通らない・PC の設定で効かない など。理由は分けない）
type FirewallState = "allowed" | "absent" | "ineffective"

// WSLプロキシ（NAT の WSL の常駐が Windows で立てる matomezu）の様子: starting は立てている（終わって立て直しを待つ間も）、
// not-listening は版を確かめ合ったが Windows の LAN で待っていない（許可する前。規則は読み書きできる）、running は Windows の LAN で待っている、
// unavailable は立たない（Windows に matomezu が無い・古い）、update-windows・update-this はやり取りの版が合わない（古い方を更新する）、
// port-in-use は Windows でそのポートがほかに使われている、listen は Windows で待てない（そのほか）、stopped は版を確かめ合ったあとで終わり、立て直しも使い切った
type WslProxyState =
  | "starting"
  | "not-listening"
  | "running"
  | "unavailable"
  | "update-windows"
  | "update-this"
  | "port-in-use"
  | "listen"
  | "stopped"

// ペアリングしたホストの、常駐だけが持つ様子: state はつながりの様子（確かめた時点で）、addr は待ち受けアドレス（番地:ポート）、
// reverseOnly は相手が張ったリバース接続でだけつながっている（相手の待ち受けアドレスへは届かない）、
// name と userName は相手の今のホスト名と利用者名（つながったときに聞いた物）、
// label はホストエイリアス（常駐が組む。利用者名@ホスト名とホスト id の頭）、userLabel は参加者リストの行に出す名前（常駐が組む。利用者名で、重なればホスト id の頭を添える）、workrooms は相手のワークルームの一覧の写し（つながっていて写しのあるときだけ）、
// screenPort と os は相手の画面のポートと動いている OS（同じ機の常駐を見分ける。名乗らない古い版の相手は無し）、
// acceptsPluginMessages は相手がこのホストからのプラグインメッセージを許可しているか、enabledPlugins は相手の有効のプラグインの id と版（どちらも、つながっていて写しのあるときだけ）
export interface PeerLive {
  hostId: string
  label: string
  userLabel: string
  state: "connected" | "unreachable" | "key-mismatch" | "update-this" | "update-that"
  workrooms?: readonly {
    name: string
    activity: "working" | "idle" | "unknown"
    alive: "alive" | "lapsed" | "unknown" // そこにいる AI が生きているか（分からなければ unknown）
  }[]
  addr?: string
  reverseOnly?: boolean
  name?: string
  userName?: string
  avatar?: string // 相手のアバターのアセットの id（ペアリングしたホストのレコードの物。無ければ送られない）
  screenPort?: number
  os?: "windows" | "wsl" | "darwin" | "linux"
  acceptsPluginMessages?: boolean
  enabledPlugins?: readonly EnabledPlugin[]
  heldMessages?: readonly { id: string; from: string; to: string; gist: string; sentAt: string }[]
  heldWhy?: { reason: string; screen?: string }
}

// 有効のプラグイン 1 つ: id と、プラグインの版（追加プラグインは matomezu.json の version、ビルトインプラグインは常駐の版。semver とは限らない）
export interface EnabledPlugin {
  id: string
  version: string
}

// 追加プラグインの名乗り（matomezu.json の title と description。追加プラグインはコードに名乗りを書かない）
interface PluginNaming {
  title: string
  description?: string
}

// このホストのプラグインの版: enabled は有効のプラグイン（ペアリングしたホストに伝える物と同じ）、versions は追加プラグインの id → 版（無効の物も）、
// names は追加プラグインの id → 名乗り（matomezu.json の title・description。無効の物も）、
// problems は設定画面の追加プラグインの行に出す問題（常駐が送らなければ無い）。
// どれも、プラグインが変われば窓を読み直すので、窓を開いている間は変わらない（problems の読めない物は、手元の読めない物のフォルダにある物だけ数える）
export interface HostPlugins {
  enabled: readonly EnabledPlugin[]
  versions: Readonly<Record<string, string>>
  names: Readonly<Record<string, PluginNaming>>
  origins?: Readonly<Record<string, InstallOrigin>> // 追加プラグインごとのインストール元（記録のある物だけ）
  bundled?: readonly BundledPlugin[] // 同梱プラグイン（無ければ無い）
  problems?: PluginProblems
}

// 同梱プラグインの、入っている物と比べた様子: absent 入っていない・newer 同梱プラグインから入れた物より同梱の版が新しい・
// installed 同梱プラグインから入れた、同じか新しい版が入っている・elsewhere 同じ id をほかのインストール元から入れてある
type BundledState = "absent" | "newer" | "installed" | "elsewhere"

// 同梱プラグインの 1 つ: 名乗りと、入っている物と比べた様子
export interface BundledPlugin extends PluginNaming {
  id: string
  version: string
  state: BundledState
}

// アンインストールを頼んだ答え: uninstalled は外せた（窓はホストの知らせで読み直す）、refused は断られた理由の文
export type Uninstalled = { state: "uninstalled" } | { state: "refused"; reason: string }

// 画面からの入れる元: text は入力Formに打った物（このマシンの場所・npm の名前・URL。常駐が見分ける）、zip は窓から送る zip、bundled は同梱プラグインの id
export type PluginSource = { text: string } | { zip: Blob } | { bundled: string }

// インストール元: path このマシンの場所・npm npm のレジストリ registry と名前 name・url URL・upload 窓から送った zip・bundled 同梱プラグイン
export type InstallOrigin =
  | { kind: "path"; path: string }
  | { kind: "npm"; registry: string; name: string }
  | { kind: "url"; url: string }
  | { kind: "upload" }
  | { kind: "bundled" }

// 入っている版からの変わり方（first は入っていない）
export type VersionChange = "first" | "newer" | "same" | "older"

// 常駐が読んだ入れる元（インストールの確かめに出す）: 名乗り、入っている同じ id の物の版 installed とそこからの変わり方 change、
// インストール元 origin と入っている物のインストール元 installedOrigin（記録が無ければ無い）、同じ所から来たか sameOrigin、
// 有効のまま入れ替わるか keepsOn、足りない依存先 unmet と、入れると無効に戻るので読めない物のフォルダへ移る物と止まる物
// （同じ id の物が足してないか keepsOn なら、どれも無い）。staged はインストールを頼む印
export interface StagedPlugin extends IfOff {
  staged: string
  id: string
  title: string
  version: string
  description?: string
  installed?: string
  change: VersionChange
  origin: InstallOrigin
  installedOrigin?: InstallOrigin
  sameOrigin: boolean
  keepsOn: boolean
  unmet: readonly UnmetDependency[]
}

// 入れる元を読んでもらった答え: staged は読めた、not-found は場所が無い、too-large は送った zip が大きすぎる、api-version はプラグイン API の版が合わない、refused はほかの理由で読めない（理由は常駐のログに）
export type Staged =
  | { state: "staged"; plugin: StagedPlugin }
  | { state: "not-found" | "too-large" | "api-version" | "refused" }

// インストールを頼んだ答え: installed は入れた（窓はホストの知らせで読み直す）、refused は断られた理由の文
export type InstalledStaged = { state: "installed" } | { state: "refused"; reason: string }

// 設定画面の追加プラグインの行に出す問題: 立つときに読めずに外した追加プラグイン（名乗った id とフォルダの名前）・読めない物のフォルダの直下の物の id ごとの、
// 読めない原因の定義のプラグイン・定義の一部が効いていないプラグイン・依存先が足りないプラグインごとの足りない依存先（利用者が無効にしたプラグインの物は入らない）
export interface PluginProblems {
  dropped: readonly { id?: string; folder: string; uninstall?: string }[] // uninstall は、保管庫フォルダに入れた物の、アンインストールに渡す id
  owners: Readonly<Record<string, readonly string[]>>
  warned: readonly string[]
  unmet?: Readonly<Record<string, readonly UnmetDependency[]>>
  // 利用者が有効にしたのに組めず、無効のままのプラグインごとの訳（訳は AI の warning W037 に出す）
  failed?: Readonly<Record<string, string>>
  // failed のうち、計算が決まった時間で終わらなかった物と、その計算（assembly 組む計算・data 組んだあとにデータを確かめる計算）
  timedOut?: Readonly<Record<string, "assembly" | "data">>
}

// 足りない依存先 1 つ: kind は訳（missing 足されていない・off 無効・version 版が範囲に合わない・cycle 依存が輪になっている）。
// dependency は依存先の id（輪のときは無い）、range と version は版が合わないときの、書いた範囲と依存先の版
// causes は、依存先が動かない元（off で、依存先も依存先が足りないときだけ）
export interface UnmetDependency {
  kind: "missing" | "off" | "version" | "cycle"
  dependency?: string
  range?: string
  version?: string
  causes?: readonly UnmetCause[]
}

// 依存先が動かない元 1 つ: 入っている plugin の足りない依存先
export interface UnmetCause extends Omit<UnmetDependency, "causes"> {
  plugin: string
}

// mDNS で見つけた、ペアリングしていないホスト（相手が名乗ったまま）。label は出す名前（常駐が組む。ホスト名を名乗っていなければ空）、addr は待ち受けアドレス（番地:ポート）
export interface FoundHost {
  hostId: string
  name: string
  userName: string
  label: string
  addr: string
}

// 受け付け中のペアリングの頼み 1 つ（request は頼みのレコードの id）に出す名前（常駐が組む）
interface PairingRequestLabel {
  request: string
  label: string
}

// このホストが頼んでいるペアリングの様子: asking は相手に届けている所、waiting は相手の利用者の答えを待っている所（code は接続確認コード）、
// accepted・declined・timed-out は相手の答え、unreachable は届かなかった、refused は相手が受けなかった（reason は相手の理由。self は自分自身）、key-mismatch は 2 回目で鍵が変わった
export interface HostPairing {
  phase: "asking" | "waiting" | "accepted" | "declined" | "timed-out" | "unreachable" | "refused" | "key-mismatch"
  addr: string
  hostId?: string
  name?: string
  userName?: string
  label?: string // 出す名前（常駐が組む。相手が名乗ってから）
  code?: string
  reason?: string
}

// 部品を配る AI のプログラム 1 つ（常駐の AIProgram）: 名前・利用者に見せる名前・部品を入れる、端末で打つコマンド・初めの会話でフックの承認を利用者に聞くか
export interface AiProgram {
  id: string
  title: string
  command: string
  asksHookTrust: boolean
  // 部品を入れる利用者に知らせておく事の名前（常駐の AIProgram の Tips）。無ければ無い
  tips?: readonly string[]
  // 参加する会話を開く、端末で打つコマンド。決まった開き方が無ければ無い
  open?: string
  // 止まったフックを承認する、端末のほかの所の名前（文は画面が持つ）。無ければ無い
  trustTip?: string
}

// ほかのホストの様子（常駐だけが持つ）: ペアリングしたホストの様子・mDNS で見つけたホスト・受け付け中のペアリングの頼みに出す名前・頼んでいるペアリング
export interface HostPeers {
  paired: readonly PeerLive[]
  found: readonly FoundHost[]
  requests: readonly PairingRequestLabel[]
  pairing?: HostPairing
}

// 承認待ちの AI 間メッセージ 1 通（ほかのホストから届いた物。常駐だけが持つ）。receiver は送り先の参加者 id、
// senderRoom は送り手のワークルームの名前、senderHost は送り手のホスト id で senderHostName はそのホストエイリアス
export interface PendingMessage {
  id: string
  receiver: string
  senderRoom: string
  senderHost: string
  senderHostName: string
  body: string
  at: string
}

// 画面で答えられる許可の問い 1 件（AI のプログラムのフックが答えを待っている。常駐だけが持つ）。participant は許可を求めた参加者の id。中身は開いたときに読む（PermissionCall）
export interface PermissionAsk {
  id: string
  participant: string
  at: string
}

// AI のプログラムの自動の判定にツールの使用を断られて、AI が止まっている 1 件（常駐だけが持つ）。participant は止まった参加者の id。中身は開いたときに読む（DeniedCall）
export interface ToolDenial {
  id: string
  participant: string
  at: string
}

// 断りの中身: 断られた操作 call と、断ったわけ why（AI のプログラムの言葉のまま。無ければ省く）
export interface DeniedCall {
  call: PermissionCall
  why?: string | undefined
}

// 許可の問いの中身: AI がしようとしている、ツールの 1 回の使用。command はコマンドの実行（text はコマンド）、edit はファイルの編集（name はファイル、
// text は変わる所。頭が - の行は消え、+ の行は足す）、tool はほかのツールの使用（name はツールの名前、text は渡す入力）。
// reason は AI が書いた、何のための使用か。extra はほかの所に出していない入力。subagent はサブエージェントの使用か
export interface PermissionCall {
  kind: "command" | "edit" | "tool"
  name?: string | undefined
  reason?: string | undefined
  text: string
  extra?: string | undefined
  subagent?: boolean | undefined
}

// 許可の問いへの利用者の答え: その 1 回を許す（allow）か断る（deny。message は断るわけ）
export interface PermissionAnswer {
  decision: "allow" | "deny"
  message?: string
}

// ほかのホストについてホストに頼む事: pair は addr（番地:ポート）のホストにペアリングを頼む（manual は利用者が手で入れたか）、end-pairing は頼んでいるのをやめる（終わった様子も消す）、
// check はペアリングしたホストとつながっているか確かめる、discover は mDNS で今すぐ問う、repick-port は覚えたポートが使われているとき別の番号で開き直す（repick-screen-port は LAN の画面の入口の分）、
// restart-wsl-proxy は止まった WSLプロキシを立て直す
export type HostRequest =
  | { kind: "pair"; addr: string; manual: boolean }
  | { kind: "end-pairing" }
  | { kind: "check" }
  | { kind: "discover" }
  | { kind: "repick-port" }
  | { kind: "repick-screen-port" }
  | { kind: "restart-wsl-proxy" }
  | { kind: "firewall"; allow: boolean }
  | { kind: "drop-held"; host: string; id: string }
