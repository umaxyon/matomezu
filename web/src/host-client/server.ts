// ホストに頼むホストクライアント: 画面は自分で先にアクションを行い、同じアクションを常駐に送る（POST /api/perform）。
// 常駐はアクションを 1 つずつ順に行い、変わったブックと設定をつながっている全部の画面に知らせる（/api/events。internal/server/hub.go）。
// 画面は、常駐が決めた状態（確かめた状態）の上で、まだ確かめられていない自分のアクションを行い直したものを出す（store の receive）。
// 自分のアクションは、その番号（seq）が知らせに返ってきたら確かめ終わり。断られたものは行い直さないので、画面から消える。observe は、常駐の答え（ack の ok と reason）を返す。
// アクションは 1 つずつ順に送る。届かなかったもの（送れなかった・常駐が 5xx を返した）は消さずに送り直し、つなぎ直したら、確かめられていないものを全部
// 新しいつながりで送り直す（つながりは窓の中で振る番号で見分ける。常駐の窓の id は、常駐を起動し直すと前と同じ物がまた振られる）。常駐が同じアクションを二度行わないように、アクションごとに一意の番号（key）を振り、送り直しても変えない。
// 窓を読み直す・同じタブでほかのページへ移るときは、確かめられていないものを運び、読み直した窓が同じ番号で送る（書いた窓が開いたときとデータの形が違う常駐には送らない）。
// 窓を閉じるときのために、まだ送り届けていない最初の 1 つは、窓が閉じても届くように送る。
// 送り直しても届かなかったものだけを外してトーストで知らせる。つながりが OFFLINE_MS より長く切れたままなら store に知らせる（setOffline）。
// つながっていない間も画面の編集は止めず、つながったらまとめて送る。
// つなぎ直しはブラウザに任せるが、スリープなどで黙って切れたつながりはブラウザが気づかないので、知らせ（常駐が送る keep も）が QUIET_MS 届かなければ、自分で閉じてつなぎ直す。
// スリープの間は待ちが進まないことがあるので、窓がフォーカスされたときにも、壁時計で QUIET_MS 過ぎていれば、すぐつなぎ直す。
// 窓が見ているもの（ステージごとのブックとページ、カレントのステージの選択）と、窓がフォーカスされたことも知らせる（AI が「今の画面」を知るため）。
// 常駐から「ブックを出して」（show）と届いたら、言われたステージ（分けるなら、分けてできたステージ）でそのブックを開く。
// 常駐が足した追加プラグインは、読むときに見た目の JS を import() して、default で出したものを渡す（CSS も読む）。
// 追加プラグインが変わったと届いたら（plugins）、画面を読み直す（台帳アセンブルし直すため）。
// つながりが切れた・読み直せなかった・古い版を捨てた・中身を持つ物を名乗れなかった（答えが遅いときも）などは、常駐のログにも書き残す（POST /api/log。切れている間の分は、つながってから送る）

import type { z } from "zod"
import { fail, matomezuError, problem } from "../core/errors"
import { namesPageMetaRow, type PageRow, pageMetaRowOf } from "../core/folders"
import { type RecordAt, unheldRecordOf } from "../core/held-records"
import type { Lang } from "../core/i18n/i18n"
import type { UnreadableNotice } from "../core/library-settle"
import {
  type RecordAnnotationTable,
  recordAnnotationsList,
  restoreRecordAnnotationsChanges,
  withRecordAnnotations,
} from "../core/record-annotation"
import { recordKeyOf, recordOfKey, restoreCounters, withCounters } from "../core/records"
import type { Unfinished } from "../core/unfinished"
import type { Warning } from "../core/warnings"
import type {
  AiProgram,
  HostPeers,
  HostPlugins,
  HostStatus,
  InstallOrigin,
  PendingMessage,
  PermissionAsk,
  ToolDenial,
  UpdateStatus,
} from "../store/host-state"
import type { MatomezuInstance } from "../store/instance"
import type { Build, ForeignChange, ParticipantLive } from "../store/state"
import { type Carried, carriedOf, type Unconfirmed } from "./carried"
import type { HostClient, Loaded } from "./client"
import { createHolding, type HoldAnswer } from "./hold"
import { createLinkWatch } from "./link-watch"
import { browserNet, type Events, type Net } from "./net"
import { createRecordRows } from "./record-rows"
import { type RecordedCalls, withCall, withoutCalls, withReadCalls } from "./recorded-calls"
import { createSendQueue, RETRY_MS } from "./send-queue"
import { serverRequests } from "./server-requests"
import {
  AckSchema,
  AnnotationsSchema,
  BookAnnotationsSchema,
  ChangedSchema,
  DataSchema,
  HelloSchema,
  HostPeersSchema,
  HostStatusSchema,
  PaneStateSchema,
  ParticipantCallSchema,
  ParticipantLiveFieldsSchema,
  ParticipantLiveSchema,
  ParticipantReadySchema,
  PENDING_MESSAGES,
  PERMISSION_ASKS,
  PluginsSchema,
  RecordAnnotationsSchema,
  RecordedCallSchema,
  ShowSchema,
  TendedRecordsSchema,
  TOOL_DENIALS,
  UpdateStatusSchema,
} from "./server-schemas"
import {
  bookNoteLocksOf,
  editLocksOf,
  openedEntriesOf,
  recordLocksOf,
  recordNoteLocksOf,
  showIn,
  tendingOf,
  viewOf,
} from "./server-view"

// 常駐が答えなかった（常駐から開いていない）
export class NoServer {}

// 同じブラウザのビジターの窓が多すぎて、常駐がこの窓をつながなかった
export class TooManyWindows {}

export const TOO_MANY_WINDOWS_RETRY_MS = 10_000 // 窓が多すぎてつながらなかったとき、つなぎ直すまでの間

// 参加者の様子のうち、空でない項目だけの物（どの項目も空なら undefined。participant-live の知らせの participant などの、様子でない物は落とす）
const liveOf = (v: z.output<typeof ParticipantLiveFieldsSchema>): ParticipantLive | undefined => {
  const kept = Object.fromEntries(
    Object.keys(ParticipantLiveFieldsSchema.shape).flatMap(k => {
      const value = v[k as keyof typeof v]
      return value ? [[k, value]] : []
    }),
  )
  return Object.keys(kept).length > 0 ? (kept as ParticipantLive) : undefined
}

export function serverClient(net: Net = browserNet): HostClient {
  // 確かめた状態のページとフォルダ（id → 置き場所から読んだままの中身と版）
  type Rows = Map<string, { row: unknown; version: number }>
  // 届いた行 row（版 version）で、持っている行 have を置き換えるか: 版が新しいか、同じ版で、持っているのがページメタだけの行で、届いたのが中身を持つ行
  // （中身を持つ物を名乗ったあとに、名乗る前に出たページメタだけの知らせが遅れて届いても、中身をページメタに戻さない）
  const replaces = (have: { row: unknown; version: number } | undefined, row: unknown, version: number) =>
    !have ||
    have.version < version ||
    (have.version === version && namesPageMetaRow(have.row) && !namesPageMetaRow(row))
  const confirmed: { pages: Rows; folders: Rows } = { pages: new Map(), folders: new Map() }
  // 中身を持つページの id（常駐が最後に決めた物。null なら、名乗りの答えをまだ受けていない: 届いた行をそのまま持つ。窓の id を添えて読んだ行は、常駐がもうページメタだけにしている）
  let heldPages: Set<string> | null = null
  // 名乗りを送ってから答えまでに、常駐が中身ごと知らせたページ（答えに無くても、ページメタに戻さない。知らせの方が答えより先に届くことがある。送っていなければ null）
  let heldWhileAsking: Set<string> | null = null
  // 置き場所から読んだページの行 row を、中身を持たないページならページメタだけの行にする
  const heldRowOf = (id: string, row: unknown): unknown =>
    heldPages === null || heldPages.has(id) || namesPageMetaRow(row) ? row : pageMetaRowOf(row as PageRow)
  let settings: unknown
  let unreadableBooks: readonly Warning[] | undefined // 常駐が読めないと決めたブック（読んだか知らされた物。行と組で store に渡す）
  let startMigrated: UnreadableNotice["migrated"] // 常駐が起動したときに版を移し替えたページの数（この窓が最初に読んだときだけ来る）
  let annotations: Record<string, unknown> = {} // ページの id → アノテーションの並び
  let recordAnnotations: RecordAnnotationTable = {} // 種類の id → レコードの id → アノテーションの並び
  let bookAnnotations: Record<string, unknown> = {} // ブック・ブックの外のバインダの id → アノテーションの並び
  // 対象の定義が足した種類のレコード（種類の id → id → レコード。中身を持たない物は、後読みフィールドを抜いた行）
  const recordRows = createRecordRows((subject, record) =>
    unheldRecordOf(instance?.catalog.core.subjects.get(subject)?.heldLater, record as Record<string, unknown>),
  )
  let counters: unknown = {} // 番号を振る種類の、区切りごとの次の番号
  let participantCalls: Record<string, string> = {} // 参加者の id → 最後に呼ばれた時刻
  let permissionAsks: readonly PermissionAsk[] | undefined // 画面で答えられる許可の問い（知らされた物。つなぐときに入れる）
  let toolDenials: readonly ToolDenial[] | undefined // 自動の判定に断られて止まっている AI の断り（知らされた物。つなぐときに入れる）
  let pendingMessages: readonly PendingMessage[] | undefined // 承認待ちの AI 間メッセージ（知らされた物。つなぐときに入れる）
  let updateStatus: UpdateStatus | undefined // 新しい版の確かめの結果（読んだか知らされた物）
  let hostStatus: HostStatus | undefined // ホストどうしの入口の様子（読んだか知らされた物）
  let aiPrograms: readonly AiProgram[] | undefined // 部品を配る AI のプログラム（読んだ物）
  let hostPeers: HostPeers | undefined // ほかのホストの様子（読んだか知らされた物）
  let hostPlugins: HostPlugins | undefined // このホストのプラグインの版（読んだ物。常駐が組まなければ無い）
  let participantReady: string[] = [] // 準備中でない参加者の id（増えるだけ）
  let participantLive: Record<string, ParticipantLive> = {} // 参加者の id → 様子（モデル・ブランチ・起こす知らせの通り道・コンテキストの量・会話を空にできるという名乗り。どれも無い参加者は持たない）
  let tendedRecords: readonly string[] = [] // どこかの窓が進めているレコードの id
  // 実行ログを出している画面。呼び出しが足された・消されたときと、書庫などが変わった（warning が変わりうる）ときと、読み直したときに知らせる
  const developerLogWatchers = new Set<() => void>()
  const tellDeveloperLog = () => {
    for (const told of developerLogWatchers) told()
  }
  let recordedCalls: RecordedCalls = {} // 役 recorded-calls のレコードの id → 呼び出しの記録
  // 無効の物には ui が無い（コードを読まない）
  let plugins: {
    id: string
    version: string
    title: string
    description?: string
    ui?: string
    css?: string
    disabled?: boolean
    origin?: InstallOrigin
  }[] = []
  let closures: Record<string, string[]> = {} // 見た目を確かめる追加プラグインごとの依存先（常駐が決めた組。古い常駐は送らない）
  let client = ""
  let role: "user" | "visitor" = "user" // 最初の hello が知らせた、このブラウザの画面 cookie の役
  let warnings: readonly Warning[] = [] // 画面が見つけた warning（つなぎ直すたびに知らせ直す）
  // ビジターの窓は、常駐の、利用者の窓だけの口（warning・見ているもの）に送らない
  const tellWarnings = () => {
    if (!client || role === "visitor") return
    void net
      .fetch("api/warnings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client, warnings }),
      })
      .catch(() => {})
  }
  // 内蔵ブラウザの窓なら、つなぐたびに、タブの鍵の様子（pane）を受け始める。頼みが届かなければ、同じつながりの間は頼み直す
  const listenPane = () => {
    if (!net.pane) return
    const to = client
    const again = () => {
      net.later(() => client === to && listenPane(), RETRY_MS)
    }
    void net
      .fetch("api/pane/listen", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client }),
      })
      .then(res => res.status >= 500 && again(), again)
  }
  let retell: (() => void) | null = null // 見ているものを知らせ直す（connect で作る。常駐は窓の見ているものをつながりごとに持つので、つなぎ直したら知らせ直す）
  let instance: MatomezuInstance | null = null
  let events: Events | null = null
  let build: Build | undefined // 最初につないだ常駐の版とデータの形（つなぎ直したときに比べる）
  let formStale = false // データの形が違う常駐につながった。読み込み直すまで、データを変える頼みを送らない
  const queue = createSendQueue({
    net,
    client: () => client,
    online: () => watch.online(),
    onlineWithin: ms => watch.onlineWithin(ms),
    link: () => watch.link(),
    instance: () => instance,
    show: () => show(),
    visitor: () => role === "visitor",
    formStale: () => formStale,
  })
  const { settle, pump, tellAIEditTickets, tellLog, logLine } = queue
  const watch = createLinkWatch({
    net,
    events: () => events,
    attachAgain: () => attach(net.events("api/events"), null),
    instance: () => instance,
    logLine,
  })
  const { lost, heard, checkQuiet } = watch

  // change は、この窓のでない変更の知らせのとき（その変更を、まだ見ていない画面の履歴の段にする）
  const show = (change?: ForeignChange) => {
    instance?.receive(
      {
        pages: [...confirmed.pages.values()].map(e => e.row),
        folders: [...confirmed.folders.values()].map(e => e.row),
        ...(unreadableBooks ? { unreadableBooks } : {}),
        settings,
        annotations,
        recordAnnotations: recordAnnotationsList(recordAnnotations),
        bookAnnotations,
        records: recordRows.all(),
        counters,
        participantCalls,
        participantReady,
        participantLive,
        recordedCalls,
        tendedRecords,
      },
      queue.bulks(),
      change,
    )
    followLang()
  }
  // 言語が、この窓の訳を持たない言語に変わっていれば、窓を読み直す。まだ確かめられていないアクションがある間と、窓の中だけの書き込みの間は待つ
  // （先に読み直すと、次の窓が古い言語で開いて、もう一度読み直す。窓の中だけの書き込みは、読み直すと消える）
  const followLang = () => {
    if (!instance || reloading || queue.count() > 0 || instance.windowOnly()) return
    if (needsReload(instance.state.getState().lang)) reloadWindow()
  }
  // id → アノテーションの並びの all に、id の新しい並び list を当てた物（空の並びなら外す）
  const withListOf = (all: Record<string, unknown>, id: string, list: unknown) => {
    const { [id]: _, ...rest } = all
    return Array.isArray(list) && list.length === 0 ? rest : { ...rest, [id]: list }
  }
  // ページ page のアノテーションを list にした、ページごとのアノテーション（空の並びなら、そのページを持たない）
  const withPageAnnotations = (page: string, list: unknown) => withListOf(annotations, page, list)
  const withBookAnnotations = (changed: Record<string, unknown> | undefined) => {
    for (const [id, list] of Object.entries(changed ?? {})) bookAnnotations = withListOf(bookAnnotations, id, list)
  }
  // 読んでいる間に届いた知らせ（読むごとに 1 つ）: ids は知らせで変わった・消えたページとフォルダの id、
  // replays は版を比べずに当てる物（設定・アノテーション・レコード・番号・ホストとほかのホストの様子）を当てる処理で、読んだ状態の上に届いた順に当て直す
  interface During {
    ids: Set<string>
    replays: (() => void)[]
  }
  const reading = new Set<During>()
  const changed = (id: string) => {
    for (const d of reading) d.ids.add(id)
  }
  // 版を比べずに当てる物の知らせを今当て、読んでいる間なら、読み終えたときにも当て直す
  const noticed = (apply: () => void) => {
    apply()
    for (const d of reading) d.replays.push(apply)
  }
  const read = async () => {
    const during: During = { ids: new Set(), replays: [] }
    reading.add(during)
    try {
      // 窓の id があれば添え、中身を持たないページをページメタだけで受ける（まだ名乗っていなければ、何も中身を持たない窓として）。id が無ければ全部を中身ごと
      const res = await net
        .fetch(client ? `api/data?client=${encodeURIComponent(client)}` : "api/data")
        .catch(() => null)
      if (!res || res.status === 404) throw new NoServer()
      if (!res.ok) fail("E401", { status: `${res.status}` })
      take(DataSchema.parse(await res.json()), during)
    } finally {
      reading.delete(during)
    }
  }
  // 常駐に名乗るレコード: 一時に頼んだ物 asked のうち、常駐に在る物（窓の中だけで作った物の id は渡さない）。
  // まだ確かめられていないアクションバルクがある間は、前に名乗った物も持ち続ける（手放すと、行い直しが読む中身が無くなり、先に見せた変更が消える）
  const recordsToHold = (asked: readonly RecordAt[]): readonly RecordAt[] => {
    const all = queue.count() > 0 ? [...recordRows.named(), ...asked] : asked
    const keys = new Set(all.filter(r => recordRows.all()[r.subject]?.[r.id] !== undefined).map(recordKeyOf))
    return [...keys].sort().map(recordOfKey)
  }
  // 名乗ったステージエントリの中のページ held を、中身ごと確かめた状態に当て、持たなくなったページをページメタに戻す
  const holdPages = (held: NonNullable<HoldAnswer["pages"]>, current: boolean) => {
    heldPages = new Set([...held.map(p => p.id), ...(heldWhileAsking ?? [])])
    for (const p of held) {
      if (replaces(confirmed.pages.get(p.id), p.page, p.version))
        confirmed.pages.set(p.id, { row: p.page, version: p.version })
      changed(p.id)
    }
    // 答えを待つ間に窓が持つ物を変えた（URL の場所を当てはめたなど）なら、中身はページメタに戻さず、次の名乗りの答えで戻す
    // （戻すと、次の答えまで開いたステージが消える。戻さない間に常駐がページメタだけを知らせたページは、知らせで戻る）
    for (const [id, have] of confirmed.pages) {
      if (heldPages.has(id) || namesPageMetaRow(have.row)) continue
      if (current) confirmed.pages.set(id, { row: pageMetaRowOf(have.row as PageRow), version: have.version })
      else heldPages.add(id)
    }
  }
  // 名乗りの答え answer を確かめた状態に当てる（hold.ts の applied）。current は、答えを待つ間に窓が持つ物を変えなかったか
  const applyHeld = (asked: { records: readonly RecordAt[] }, answer: HoldAnswer, current: boolean) => {
    // 読んでいる間に来た答えは、読み終えたときにも当て直す（読みが名乗りより先に作られていれば、中身を抜いた行に戻るため）
    noticed(() => recordRows.held(asked.records, answer.records, current))
    if (answer.pages) holdPages(answer.pages, current)
    show()
  }
  // 読んだ状態を入れる。読んでいる間に届いた知らせの方が新しければ、そちらを残す
  const take = (data: z.infer<typeof DataSchema>, { ids: during, replays }: During) => {
    const takeRows = (what: string, rows: Rows, read: readonly { id: string; row: unknown; version: number }[]) => {
      const pages = rows === confirmed.pages
      const have = new Set(read.map(r => r.id))
      for (const id of [...rows.keys()])
        if (!have.has(id) && !during.has(id)) {
          rows.delete(id)
          logLine(`removed ${what} ${id}; the server does not have it`)
        }
      for (const r of read) {
        const now = rows.get(r.id)
        if (during.has(r.id) && !now) continue
        if (now && now.version < r.version)
          logLine(`took ${what} ${r.id} v${r.version}; the window had v${now.version}`)
        const row = pages ? heldRowOf(r.id, r.row) : r.row
        if (replaces(now, row, r.version)) rows.set(r.id, { row, version: r.version })
        else if (now && now.version > r.version)
          logLine(`kept ${what} ${r.id} v${now.version}; the server has v${r.version}`)
      }
    }
    takeRows(
      "page",
      confirmed.pages,
      data.pages.map(p => ({ id: p.id, row: p.page, version: p.version })),
    )
    takeRows(
      "folder",
      confirmed.folders,
      data.folders.map(f => ({ id: f.id, row: f.folder, version: f.version })),
    )
    settings = data.settings ?? undefined
    if (data.unreadableBooks) unreadableBooks = data.unreadableBooks
    if (data.migrated) startMigrated = data.migrated
    annotations = data.annotations ?? {}
    recordAnnotations = withRecordAnnotations({}, restoreRecordAnnotationsChanges(data.recordAnnotations))
    bookAnnotations = data.bookAnnotations ?? {}
    recordRows.read(data.records)
    counters = data.counters ?? {}
    if (data.host) {
      hostStatus = data.host
      instance?.setHostStatus(data.host)
    }
    if (data.aiPrograms) {
      aiPrograms = data.aiPrograms
      instance?.setAiPrograms(data.aiPrograms)
    }
    if (data.hostPeers) {
      hostPeers = data.hostPeers
      instance?.setHostPeers(data.hostPeers)
    }
    for (const replay of replays) replay()
    plugins = data.plugins ?? []
    closures = data.pluginClosures ?? {}
    if (data.enabledPlugins) {
      hostPlugins = {
        enabled: data.enabledPlugins,
        versions: Object.fromEntries(plugins.map(p => [p.id, p.version])),
        names: Object.fromEntries(
          plugins.map(p => [p.id, { title: p.title, ...(p.description ? { description: p.description } : {}) }]),
        ),
        origins: Object.fromEntries(plugins.flatMap(p => (p.origin ? [[p.id, p.origin]] : []))),
        ...(data.bundledPlugins ? { bundled: data.bundledPlugins } : {}),
        ...(data.pluginProblems ? { problems: data.pluginProblems } : {}),
      }
      instance?.setHostPlugins(hostPlugins)
    }
    // 読んでいる間に届いた知らせの方が新しければ、そちらを残す
    for (const [id, at] of Object.entries(data.participantCalls ?? {}))
      if ((participantCalls[id] ?? "") < at) participantCalls = { ...participantCalls, [id]: at }
    for (const id of data.participantReady ?? [])
      if (!participantReady.includes(id)) participantReady = [...participantReady, id]
    if (data.update) {
      updateStatus = data.update
      instance?.setUpdateStatus(data.update)
    }
    // 参加者の様子は、読んだ物で全部を入れ替える
    participantLive = {}
    for (const [id, live] of Object.entries(data.participantLive ?? {})) {
      const l = liveOf(live)
      if (l) participantLive[id] = l
    }
    recordedCalls = withReadCalls(recordedCalls, data.recordedCalls ?? {})
    tendedRecords = data.tendedRecords ?? []
    tellDeveloperLog()
  }
  // 読み直す前の窓が運んだ書きかけ（インスタンスとつなぐ前に読み直す窓（起動エラーの画面）は、これを運び直す）
  let carriedIn: readonly Unfinished[] = []
  // 読み直す前の窓が運べなかった・この窓が送らずに捨てた、運ばれたアクションバルクの数（まだ利用者に知らせていない物）
  let dropped = 0
  // 読み直す前の窓が運んだ、まだ列に戻すか捨てるかを決めていないアクションバルク（最初の hello を待つ間に読み直したら、運び直す）
  let carriedBulks: Unconfirmed | undefined
  let reloading = false
  let needsReload: (lang: Lang) => boolean = () => false // connect で渡された、この窓が訳を持たない言語か
  // 運ぶ物: 書きかけと知らせ notice と、まだ確かめられていないアクションバルク（形が違う常駐につながった窓は、もう捨てている）
  const carry = (notice?: UnreadableNotice) => {
    const unfinished = instance?.unfinishedToCarry() ?? carriedIn
    const bulks = queue.unconfirmed()
    // データの形を知らせない常駐につないだ窓のバルクは、次の窓が形を比べられないので運ばず、数だけ運ぶ
    const lost = dropped + (build ? 0 : bulks.length)
    const carried: Partial<Carried> = {
      ...(notice ? { notice } : {}),
      ...(unfinished.length ? { unfinished } : {}),
      ...(carriedBulks
        ? { unconfirmed: carriedBulks }
        : build && bulks.length
          ? {
              unconfirmed: {
                dataVersion: build.dataVersion,
                ...(build.restored ? { restored: build.restored } : {}),
                bulks,
              },
            }
          : {}),
      ...(lost ? { dropped: lost } : {}),
    }
    return Object.keys(carried).length > 0 ? JSON.stringify(carried) : undefined
  }
  // 窓を読み直す（書きかけ置き場の書きかけと、知らせ notice と、まだ確かめられていないアクションバルクを運ぶ）
  const reloadWindow = (notice?: UnreadableNotice) => {
    reloading = true
    net.reload(carry(notice))
  }
  // 利用者が窓を離れるときも運ぶ（matomezu が読み直すときは、もう運んだので運ばない）。窓を閉じたときのために、
  // まだ送り届けていないアクションバルクをまとめて、窓が閉じても届くように送る（運んだ物と重なっても、常駐は同じ番号の物を二度行わない）
  net.onLeave(() => {
    queue.sendOnLeave()
    return reloading ? undefined : carry()
  })
  // 窓を閉じると失うアクションがあれば、離れる前に確かめる（matomezu が読み直すときは運ぶので確かめない。ブラウザで読み直すときは見分けられず確かめる）
  net.onBeforeLeave(() => !reloading && queue.losesOnLeave())
  // つなぎ直したときに読み直し、読み直した状態の上に、まだ確かめられていないアクションを出して送り直す。
  // 読めなければ送り直しは先に済ませ、同じつながりのうちは少し待って読み直す（読めるまで、知らせで変わった物のほかは古いまま）
  const reread = (at: number) => {
    void read().then(
      () => {
        show()
        void pump()
      },
      e => {
        logLine("could not read the server again:", e)
        show()
        void pump()
        if (at === watch.link()) net.later(() => at === watch.link() && reread(at), RETRY_MS)
      },
    )
  }

  // 知らせを受ける処理を source に付ける。first はつながって最初の hello を待つ間だけの約束（hello で果たし、つながらなければ NoServer、窓が多すぎれば TooManyWindows で断る）
  const attach = (source: Events, first: { resolve: () => void; reject: (e: unknown) => void } | null) => {
    events = source
    const on = (name: string, listener: (data: string) => void) =>
      source.on(name, data => {
        if (events !== source) return
        heard(source)
        // 形の合わない知らせは、そのまま捨てる（例外を外に出さない）
        try {
          listener(data)
        } catch (e) {
          logLine(`ignored a malformed ${name} notice: ${e instanceof Error ? e.message : String(e)}`)
        }
      })
    if (!first) heard(source)
    source.onError(() => {
      if (events !== source) return
      if (first) {
        source.close()
        const rejected = first.reject
        // 知らせが断られたのは、常駐が止まっているからか、このブラウザを知らないからか
        void net
          .fetch("api/data")
          .then(async res =>
            res.status === 403 && (await res.text()).trim() === "cookie-required"
              ? matomezuError(problem("E402"))
              : new NoServer(),
          )
          .catch(() => new NoServer())
          .then(rejected)
        return
      }
      // つなぎ直しはブラウザに任せる（つながると hello が来る）
      lost("lost the connection to the server")
      // このブラウザの画面 cookie が取り消されていれば、もうつながらない。窓を読み込み直して開き方の案内を出す（軽い口で確かめる）
      void net
        .fetch("api/screen/browsers")
        .then(async res => {
          if (res.status === 403 && (await res.text()).trim() === "cookie-required") {
            logLine("this browser's screen cookie was revoked; reloading")
            reloadWindow()
          }
        })
        .catch(() => {})
    })
    // 常駐は訳を知らせてすぐ閉じる。ブラウザに任せるとすぐつなぎ直し続けるので、閉じて間をあける
    on("too-many-windows", () => {
      source.close()
      if (first) {
        first.reject(new TooManyWindows())
        return
      }
      lost("too many windows are open in this browser; connecting again later")
      net.later(() => {
        if (events === source) attach(net.events("api/events"), null)
      }, TOO_MANY_WINDOWS_RETRY_MS)
    })
    on("hello", data => {
      const was = client
      const hello = HelloSchema.parse(JSON.parse(data))
      client = hello.client
      watch.opened()
      listenPane()
      // 承認待ちは常駐がつないだ直後に、あるときだけ送り直す。持っている物は捨てる（切れていた間に、終わった承認待ちがある）
      if (pendingMessages?.length) {
        pendingMessages = []
        instance?.setPendingMessages(pendingMessages)
      }
      // 許可の問いと、自動判定の断りも同じ
      if (permissionAsks?.length) {
        permissionAsks = []
        instance?.setPermissionAsks(permissionAsks)
      }
      if (toolDenials?.length) {
        toolDenials = []
        instance?.setToolDenials(toolDenials)
      }
      if (first) {
        build = hello.build
        role = hello.role ?? "user"
        first.resolve()
        first = null
        return
      }
      // 常駐が別の版に替わったか、配る画面が変わった（画面の印は両方にあるときだけ比べる）: 読み込み直すよう促す。
      // データの形も違えば、まだ確かめられていないアクションを送らずに捨て、知らせも聞かない（古い画面で新しい形を読まない）
      const now = hello.build
      const webChanged = build?.web !== undefined && now?.web !== undefined && build.web !== now.web
      const restored = build && now && build.restored !== now.restored
      if (
        build &&
        now &&
        (build.version !== now.version || build.dataVersion !== now.dataVersion || restored || webChanged)
      ) {
        // データの形が違うか、データがリストアされたら、まだ確かめられていないアクションは前のデータの上で書いた物なので送らない
        const formChanged = build.dataVersion !== now.dataVersion || restored
        const reason =
          build.version !== now.version
            ? "version"
            : build.dataVersion !== now.dataVersion
              ? "form"
              : restored
                ? "restored"
                : "screen"
        const dropped = formChanged ? queue.discard() : 0
        logLine(
          `the server is now ${now.version} (data ${now.dataVersion}, web ${now.web ?? "-"}); this window has ${build.version} (data ${build.dataVersion}, web ${build.web ?? "-"})`,
        )
        instance?.setStaleBuild({ from: build, to: now, reason, dropped })
        if (formChanged) {
          // 常駐とはつながったので、切れていると見せるのはやめる（読み込み直すよう促すダイアログだけを出す）
          watch.recovered()
          formStale = true
          closeEvents()
          show()
          return
        }
      }
      // つなぎ直した: 読み直した状態の上に、まだ確かめられていないアクションを出し、新しいつながりで全部送り直す（送ったものの答えは前のつながりに届くので）。
      // warning と見ているものは新しいつながりで知らせ直す
      watch.recovered()
      logLine(`reconnected as ${client} (was ${was}): sending ${queue.count()} actions again`)
      tellWarnings()
      tellLog()
      void tellAIEditTickets()
      retell?.()
      reread(watch.link())
    })
    on("changed", data => {
      const e = ChangedSchema.parse(JSON.parse(data))
      tellDeveloperLog()
      const put = (
        what: string,
        rows: Rows,
        id: string,
        row: unknown,
        version: number | undefined,
        removed: boolean,
      ) => {
        const have = rows.get(id)
        if (removed) rows.delete(id)
        else if (version !== undefined && replaces(have, row, version)) rows.set(id, { row, version })
        else if (have && version !== undefined && have.version > version)
          logLine(`kept ${what} ${id} v${have.version}; the notice had v${version}`)
        changed(id)
      }
      for (const p of e.pages) {
        // 常駐が中身ごと知らせたページは、中身を持つ物に入れる（名乗ったステージエントリに足されたページなど）
        if (p.removed || namesPageMetaRow(p.page)) {
          heldPages?.delete(p.id)
          heldWhileAsking?.delete(p.id)
        } else {
          heldPages?.add(p.id)
          heldWhileAsking?.add(p.id)
        }
        put("page", confirmed.pages, p.id, p.page, p.version, p.removed === true)
      }
      for (const f of e.folders) put("folder", confirmed.folders, f.id, f.folder, f.version, f.removed === true)
      noticed(() => {
        if (e.unreadableBooks) unreadableBooks = e.unreadableBooks
        if (e.settings !== undefined) settings = e.settings
        for (const [page, list] of Object.entries(e.annotations ?? {})) annotations = withPageAnnotations(page, list)
        recordAnnotations = withRecordAnnotations(
          recordAnnotations,
          restoreRecordAnnotationsChanges(e.recordAnnotations),
        )
        withBookAnnotations(e.bookAnnotations)
        if (e.records && e.records.length > 0) recordRows.changed(e.records)
        if (e.counters) counters = withCounters(restoreCounters(counters), e.counters)
      })
      // レコードが変わったときだけ、最後にフォーカスされた窓を受ける（郵便が届いたことを、その窓がマーキーで知らせる）
      if (e.records && e.records.length > 0 && e.window !== undefined) instance?.setLastWindow(e.window === client)
      // 自分のバルクの答えには、アクションごとの結果と、書庫の履歴に入る分の前と後を添える（先に行わずに送ったアクションの結果と、書庫の履歴の段にする）
      settle(
        e,
        e.results || e.library
          ? { ok: true, ...(e.results ? { results: e.results } : {}), ...(e.library ? { library: e.library } : {}) }
          : undefined,
      )
      const act = e.act
      const foreign = e.client !== client && e.by !== undefined && act !== undefined
      show(
        foreign
          ? {
              by: e.by as "ai" | "window" | "host",
              act,
              actions: e.actions ?? [],
              ...(e.library ? { library: e.library } : {}),
              ...(e.actionRows ? { actionRows: e.actionRows } : {}),
              pages: e.pages.map(p => p.id),
            }
          : undefined,
      )
    })
    on("update-status", data => {
      updateStatus = UpdateStatusSchema.parse(JSON.parse(data))
      instance?.setUpdateStatus(updateStatus)
    })
    on("host-status", data => {
      const status = HostStatusSchema.parse(JSON.parse(data))
      noticed(() => {
        hostStatus = status
        instance?.setHostStatus(status)
      })
    })
    on("pending-messages", data => {
      pendingMessages = PENDING_MESSAGES.parse(JSON.parse(data))
      instance?.setPendingMessages(pendingMessages)
    })
    on("permission-asks", data => {
      permissionAsks = PERMISSION_ASKS.parse(JSON.parse(data))
      instance?.setPermissionAsks(permissionAsks)
    })
    on("tool-denials", data => {
      toolDenials = TOOL_DENIALS.parse(JSON.parse(data))
      instance?.setToolDenials(toolDenials)
    })
    on("host-peers", data => {
      const peers = HostPeersSchema.parse(JSON.parse(data))
      noticed(() => {
        hostPeers = peers
        instance?.setHostPeers(peers)
      })
    })
    on("annotations", data => {
      const e = AnnotationsSchema.parse(JSON.parse(data))
      noticed(() => {
        annotations = withPageAnnotations(e.page, e.annotations)
      })
      show()
    })
    on("record-annotations", data => {
      const e = RecordAnnotationsSchema.parse(JSON.parse(data))
      noticed(() => {
        recordAnnotations = withRecordAnnotations(
          recordAnnotations,
          restoreRecordAnnotationsChanges(e.recordAnnotations),
        )
      })
      show()
    })
    on("book-annotations", data => {
      const e = BookAnnotationsSchema.parse(JSON.parse(data))
      noticed(() => withBookAnnotations(e.bookAnnotations))
      show()
    })
    on("show", data => {
      if (instance) showIn(instance, ShowSchema.parse(JSON.parse(data)))
    })
    on("participant-calls", data => {
      const e = ParticipantCallSchema.parse(JSON.parse(data))
      if ((participantCalls[e.participant] ?? "") >= e.at) return
      participantCalls = { ...participantCalls, [e.participant]: e.at }
      show()
    })
    on("participant-ready", data => {
      const e = ParticipantReadySchema.parse(JSON.parse(data))
      if (participantReady.includes(e.participant)) return
      participantReady = [...participantReady, e.participant]
      show()
    })
    on("participant-live", data => {
      const e = ParticipantLiveSchema.parse(JSON.parse(data))
      const { [e.participant]: _, ...rest } = participantLive
      const l = liveOf(e)
      participantLive = l ? { ...rest, [e.participant]: l } : rest
      show()
    })
    on("recorded-call", data => {
      const e = RecordedCallSchema.parse(JSON.parse(data))
      recordedCalls = e.call ? withCall(recordedCalls, e.record, e.call) : withoutCalls(recordedCalls, e.record)
      show()
    })
    on("developer-log", () => tellDeveloperLog())
    on("tended-records", data => {
      tendedRecords = TendedRecordsSchema.parse(JSON.parse(data)).records
      show()
    })
    on("pane", data => net.pane?.told(PaneStateSchema.parse(JSON.parse(data))))
    // 待ちを始め直すためだけに受ける（ブックに触れた時刻 touched は、窓では使わない）
    on("keep", () => {})
    on("touched", () => {})
    // 機能台帳が変わった: 読めない物のフォルダへ移った・戻った物と、版を移し替えたページがあれば、読み直したあとの窓に運ぶ（この窓が設定で無効にして移した物は、確かめたので運ばない）
    on("plugins", data => {
      const told = PluginsSchema.parse(JSON.parse(data))
      const moved = told.by === client ? [] : (told.moved ?? [])
      const returned = told.returned ?? 0
      const migrated = told.migrated ?? []
      reloadWindow(
        moved.length > 0 || returned > 0 || migrated.length > 0
          ? { moved, returned, ...(migrated.length > 0 ? { migrated } : {}) }
          : undefined,
      )
    })
    on("ack", data => {
      const ack = AckSchema.parse(JSON.parse(data))
      settle(
        { client, seq: ack.seq },
        ack.ok
          ? {
              ok: true,
              ...(ack.results ? { results: ack.results } : {}),
              ...(ack.library ? { library: ack.library } : {}),
            }
          : {
              ok: false,
              reason: ack.reason,
              ...(ack.kind ? { kind: ack.kind } : {}),
              ...(ack.message ? { message: ack.message } : {}),
              ...(ack.permission ? { permission: ack.permission } : {}),
            },
      )
      show()
    })
  }
  // ブックのデータを変える頼み（アクションのほか）を送る。formStale の間は送らずに、届かなかったのと同じに返す
  // （この口を通さず直に送る物は server-requests.ts の頭に書く。更新は形の違いを直す道でもあるので、直に送る）
  const sendWrite = (path: string, body: unknown) => sendWriteBody(path, "application/json", JSON.stringify(body))
  const sendWriteBody = (path: string, type: string, body: BodyInit, signal?: AbortSignal) =>
    formStale
      ? Promise.resolve(null)
      : net.fetch(path, { method: "POST", headers: { "Content-Type": type }, body, signal }).catch(() => null)
  // 知らせのつながりを閉じ、見張りを止める
  const closeEvents = () => {
    watch.stop()
    events?.close()
  }
  // 知らせにつなぎ、最初の hello を待つ。つながらなければ NoServer、窓が多すぎれば TooManyWindows
  const listen = () => new Promise<void>((resolve, reject) => attach(net.events("api/events"), { resolve, reject }))

  // 読んだブックと設定に、追加プラグインのコードを読んで添える（load・loadToDraw）
  const withPlugins = async (
    notice: UnreadableNotice | undefined,
    unfinished: readonly Unfinished[],
  ): Promise<Loaded> => {
    // 1 つが読み込めなくても、ほかのプラグインとブックは読み、読み込めなかった物は理由と一緒に返す（読み込めた物だけ CSS も足す。画面の入口は、それが在れば起動を止める）
    const settled = await Promise.allSettled(
      plugins.map(async p => {
        // 無効の物はコードを読まず、id だけで組む（画面と同じ権限で動くので、無効の間に動けば自分を有効にできる）
        if (p.ui === undefined) return { id: p.id, ui: {} }
        const ui: unknown = (await net.importModule(p.ui)).default
        // default で、manifest と同じ id のプラグインを出していなければ、読み込めなかった物にする（ホストのエンジンと同じ確かめ）
        if (typeof ui !== "object" || ui === null || (ui as { id?: unknown }).id !== p.id)
          fail("E316", { plugin: p.id })
        if (p.css) net.addStyle(p.css)
        return ui
      }),
    )
    const added: unknown[] = []
    const failed: { id: string; error: unknown }[] = []
    plugins.forEach((p, i) => {
      const r = settled[i]
      if (r?.status === "fulfilled") added.push(r.value)
      else failed.push({ id: p.id, error: r?.reason })
    })
    return {
      // 残しておいたページとフォルダの行（形は store が確かめる）
      saved: {
        pages: [...confirmed.pages.values()].map(e => e.row),
        folders: [...confirmed.folders.values()].map(e => e.row),
        ...(unreadableBooks ? { unreadableBooks } : {}),
      },
      settings,
      plugins: added,
      failed,
      disabled: plugins.filter(p => p.disabled).map(p => p.id),
      closures,
      ...(notice ? { unreadableNotice: notice } : {}),
      ...(unfinished.length ? { unfinished } : {}),
    }
  }

  // 確かめた状態を読まない頼み（server-requests.ts）
  const requests = serverRequests(net, {
    sendWrite,
    sendWriteBody,
    updated: status => {
      updateStatus = status
      instance?.setUpdateStatus(status)
    },
    reloadWindow: () => reloadWindow(),
  })
  return {
    load: async (): Promise<Loaded> => {
      const { notice, unfinished, unconfirmed, dropped: notCarried = 0 } = carriedOf(net.carried())
      carriedIn = unfinished
      carriedBulks = unconfirmed
      dropped = notCarried
      await listen()
      // 運ばれたアクションバルクは、同じ形の常駐の利用者の窓なら列に戻す（送るのはインスタンスとつないでから）。ほかは送らずに捨てる
      carriedBulks = undefined
      if (
        unconfirmed &&
        role !== "visitor" &&
        build?.dataVersion === unconfirmed.dataVersion &&
        build.restored === unconfirmed.restored
      )
        queue.restore(unconfirmed.bulks)
      else if (unconfirmed) {
        dropped += unconfirmed.bulks.length
        logLine(
          `dropped ${unconfirmed.bulks.length} carried actions: written for data ${unconfirmed.dataVersion} (restored ${unconfirmed.restored ?? "-"}), the server has ${build?.dataVersion ?? "-"} (restored ${build?.restored ?? "-"}) (${role})`,
        )
      }
      if (notCarried) logLine(`${notCarried} actions were not carried: the window's storage was full`)
      // 知らせにはつながったが読めなかったら、つながりを閉じる（読み直すときは新しく作る）
      await read().catch(e => {
        closeEvents()
        throw e
      })
      // 常駐が起動したときに版を移し替えた分は、運んだ知らせに添える（無ければ、その分だけの知らせ）
      const migrated = startMigrated
      startMigrated = undefined
      return withPlugins(
        migrated
          ? { ...(notice ?? { moved: [], returned: 0 }), migrated: [...(notice?.migrated ?? []), ...migrated] }
          : notice,
        unfinished,
      )
    },
    loadToDraw: async (): Promise<Loaded> => {
      await read()
      return withPlugins(undefined, [])
    },
    observe: (done, answered) => queue.add(done, answered),
    log: logLine,
    reportWarnings: list => {
      warnings = list
      tellWarnings()
    },
    closeEvents: () => closeEvents(),
    ...requests,
    watchDeveloperLog: told => {
      developerLogWatchers.add(told)
      return () => developerLogWatchers.delete(told)
    },
    visible: () => net.visible(),
    role: () => role,
    reportAIEditTicket: change => queue.reportAIEditTicket(change),
    reload: () => reloadWindow(),
    connect: (next, unloaded = () => false) => {
      instance = next
      needsReload = unloaded
      show()
      // 読み直す前の窓から運んだアクションバルクを送る。運べなかった・送らずに捨てた物があれば、送れなかったときと同じトーストで 1 回知らせる
      void pump()
      if (dropped) {
        dropped = 0
        next.actions.showToast({ kind: "warn", message: "An edit could not be saved" })
      }
      if (updateStatus) next.setUpdateStatus(updateStatus)
      if (hostStatus) next.setHostStatus(hostStatus)
      if (aiPrograms) next.setAiPrograms(aiPrograms)
      if (hostPeers) next.setHostPeers(hostPeers)
      if (hostPlugins) next.setHostPlugins(hostPlugins)
      if (pendingMessages) next.setPendingMessages(pendingMessages)
      if (permissionAsks) next.setPermissionAsks(permissionAsks)
      if (toolDenials) next.setToolDenials(toolDenials)
      let told = ""
      let viewSeq = 0 // 知らせの番号（届く順が入れ替わっても、常駐が古い方を捨てられるように増やす）
      // 見ているものと、利用者が直している物と、窓が進めているレコード（どちらかが変わったときと、フォーカスされたときに知らせる）。
      // 窓の中だけの書き込みの間は知らせない（窓の中だけで作った物の id を常駐に渡さない。捨てて戻ったら、変わっていれば知らせる）
      const tell = (focused: boolean) => {
        if (role === "visitor" || next.windowOnly()) return
        const state = next.state.getState()
        const now = JSON.stringify({
          view: viewOf(next.catalog.core, state),
          editLocks: editLocksOf(state),
          recordLocks: recordLocksOf(state),
          recordNoteLocks: recordNoteLocksOf(state),
          bookNoteLocks: bookNoteLocksOf(state),
          tending: tendingOf(state),
          opened: openedEntriesOf(state),
          // 今の言語（常駐が裏窓と AI のアクションの言語にする。view の外なので AI の view には出ない）
          lang: state.lang,
        })
        if (now === told && !focused) return
        told = now
        viewSeq += 1
        // 送れなかったら（常駐がまだこのつながりを知らないときも）、知らせていないことにして、次に変わったときと次の hello で送り直す
        // （送らないままだと、利用者が直している物を常駐が知らず、AI の変更を断らない）
        const failed = () => {
          if (told === now) told = ""
        }
        void net
          .fetch("api/view", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ client, ...JSON.parse(now), focused, seq: viewSeq }),
          })
          .then(res => {
            if (!res.ok) failed()
          })
          .catch(failed)
      }
      tell(net.focused())
      // 中身を持つステージエントリを名乗る（hold.ts。つなぐたびに作る。答えは applyHeld で確かめた状態に当てる）
      const holding = createHolding(net, {
        client: () => client,
        entries: () => next.heldEntries(),
        records: () => recordsToHold(next.state.getState().askedRecords),
        paused: () => next.windowOnly(),
        online: () => watch.online(),
        logLine,
        asking: on => {
          heldWhileAsking = on ? new Set() : null
        },
        applied: applyHeld,
      })
      const tellHeld = holding.tell
      tellHeld()
      retell = () => {
        told = ""
        tell(net.focused())
        tellHeld()
      }
      let windowOnly = next.windowOnly()
      const stopView = next.state.subscribe(() => {
        tell(false)
        tellHeld()
        // 窓の中だけの書き込みの間に変わった言語は、終わってから確かめる
        if (windowOnly && !next.windowOnly()) followLang()
        windowOnly = next.windowOnly()
      })
      const stopFocus = net.onFocus(() => {
        checkQuiet()
        tell(true)
      })
      // 裏のタブから前に出たら、まだ見ていない変更が見えたかを確かめ直す
      const stopVisible = net.onVisible(() => next.checkSeen())
      return () => {
        stopView()
        holding.stop()
        stopFocus()
        stopVisible()
        instance = null
        retell = null
        closeEvents()
      }
    },
  }
}
