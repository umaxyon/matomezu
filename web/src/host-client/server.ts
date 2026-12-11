// ホストに頼むホストクライアント: 画面は自分で先にアクションを行い、同じアクションを常駐に送る（POST /api/perform）。
// 常駐はアクションを 1 つずつ順に行い、変わったブックと設定をつながっている全部の画面に知らせる（/api/events。internal/server/hub.go）。
// 画面は、常駐が決めた世界（確かめた世界）の上で、まだ確かめられていない自分のアクションを行い直したものを出す（store の receive）。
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
import { BROKEN, namesPageMetaRow, type PageRow, pageMetaRowOf } from "../core/folders"
import { NOT_INSIDE, PURGED, type UnreadableNotice } from "../core/library-settle"
import {
  type RecordAnnotations,
  recordAnnotationsList,
  restoreRecordAnnotationsChanges,
  withRecordAnnotations,
} from "../core/record-annotation"
import { restoreCounters, restoreRecords, withCounters, withRecords } from "../core/records"
import { type Unfinished, unfinishedOf } from "../core/unfinished"
import type { Warning } from "../core/warnings"
import type {
  BrowserCode,
  BrowserListed,
  HostPeers,
  HostPlugins,
  HostRequest,
  HostStatus,
  PendingMessage,
  UpdateStatus,
} from "../store/host-state"
import type { Build, DoneBulk, ForeignChange, MatomezuInstance, ParticipantLive } from "../store/state"
import type { HostClient, Loaded } from "./client"
import { createLinkWatch } from "./link-watch"
import { pluginFileReader, pluginFileUrl } from "./plugin-files"
import { WIDE_SEARCH_ANSWER, wideSearchParams } from "./search"
import { createSendQueue, RETRY_MS } from "./send-queue"
import {
  AckSchema,
  AnnotationsSchema,
  ASSET_PAGES_ANSWER,
  ASSET_PUT,
  BookAnnotationsSchema,
  BrowserCodeSchema,
  BrowsersInUseSchema,
  ChangedSchema,
  DataSchema,
  HelloSchema,
  HOLD_ANSWER,
  HostPeersSchema,
  HostStatusSchema,
  IF_UNINSTALLED_ANSWER,
  MESSAGE_ANSWER,
  MOVED_IF_OFF_ANSWER,
  NoticeSchema,
  OkSchema,
  PAGE_USERS_ANSWER,
  ParticipantCallSchema,
  ParticipantLiveFieldsSchema,
  ParticipantLiveSchema,
  ParticipantReadySchema,
  PENDING_MESSAGES,
  PluginsSchema,
  PURGE_ANSWER,
  RecordAnnotationsSchema,
  RUN_UPDATE_ANSWER,
  SCREEN_PLUGINS_DISABLED,
  ShowSchema,
  TouchedSchema,
  UNINSTALL_ANSWER,
  UnconfirmedSchema,
  UPDATE_LOG_ANSWER,
  UpdateStatusSchema,
} from "./server-schemas"
import {
  bookNoteLocksOf,
  editLocksOf,
  openedEntriesOf,
  recordLocksOf,
  recordNoteLocksOf,
  showIn,
  viewOf,
} from "./server-view"

// 常駐が答えなかった（常駐から開いていない）
export class NoServer {}

// 外とのやり取り（テストでは差し替える）
export interface Net {
  fetch(url: string, init?: RequestInit): Promise<Response>
  events(url: string): Events
  focused(): boolean // 窓がフォーカスされているか
  onFocus(listener: () => void): () => void // 窓がフォーカスされたら呼ぶ。止める関数を返す
  visible(): boolean // 窓が見えているか（裏のタブでないか）
  onVisible(listener: () => void): () => void // 窓が見えるようになったら呼ぶ。止める関数を返す
  importModule(url: string): Promise<{ default?: unknown }> // ES モジュールを読む
  addStyle(url: string): void // CSS を読む
  // 画面を読み直す。carry を渡すと、読み直したあとの窓の carried が 1 回だけそれを返す（そのタブの sessionStorage に置く）
  reload(carry?: string): void
  // 読み直す前の窓が reload に渡した物（無ければ undefined）。窓の中では何度読んでも同じ物を返す（常駐につながるまで読み直す間も運んだ物を失わない）
  carried(): string | undefined
  // 利用者が窓を離れる（ブラウザで読み直す・ほかのページへ移る）ときに carry を呼び、返した物を reload に渡した物と同じに運ぶ（undefined なら運ばない）。
  // 呼ぶのは最後に渡した carry だけ
  onLeave(carry: () => string | undefined): void
  // 利用者が窓を離れる（閉じる・読み直す・ほかのページへ移る）前に ask を呼び、true ならブラウザの離れる確かめを出す。呼ぶのは最後に渡した ask だけ
  onBeforeLeave(ask: () => boolean): void
  later(run: () => void, ms: number): () => void // ms 後に run を呼ぶ。取り消す関数を返す
  newKey(): string // アクションの一意の番号
  now(): number // 壁時計の時刻（ミリ秒。スリープの間も進む）
}
export interface Events {
  on(name: string, listener: (data: string) => void): void
  onError(listener: () => void): void
  close(): void
}

// ほかのホストについての頼みごとの、常駐の口（internal/server/server.go）
const HOSTS_PATHS: Record<HostRequest["kind"], string> = {
  pair: "api/hosts/pair",
  "end-pairing": "api/hosts/pair/end",
  check: "api/hosts/check",
  discover: "api/hosts/discover",
  "repick-port": "api/hosts/port",
  "repick-screen-port": "api/screen/port",
  "restart-wsl-proxy": "api/hosts/wsl-proxy",
  firewall: "api/hosts/firewall",
  "drop-held": "api/hosts/held/drop",
}

// 読み直しをまたいで運ぶ物（Carried）の、sessionStorage の鍵
const CARRY_KEY = "matomezu:carried"

// 中身を持つ物の名乗り（POST /api/hold）の答えがこれより長く来なければ、常駐のログに書く
const HOLD_SLOW_MS = 5_000

// この窓に、読み直す前の窓が運んだ物（まだ読んでいなければ null）
let carriedHere: string | undefined | null = null
// 窓を離れるときに運ぶ物を返す関数（最後に作ったホストクライアントの物。つながるまで作り直した、使わないホストクライアントの物は呼ばない）
let leaveCarry: (() => string | undefined) | null = null
let leaveAsk: (() => boolean) | null = null // 窓を離れる前に、離れる確かめを出すか

// 運ぶ物 carry（Carried の JSON）を set で置く。置き場に入らなければ、まだ確かめられていなかったアクションバルクを外して数だけにし、
// それでも入らなければ知らせだけを置く（それも入らなければ何も運ばない）
export function keepCarried(carry: string, set: (value: string) => void): void {
  const read = JSON.parse(carry) as Partial<Carried>
  const dropped = (read.dropped ?? 0) + (read.unconfirmed?.bulks.length ?? 0)
  const counted = dropped > 0 ? { dropped } : {}
  const tries = [
    carry,
    JSON.stringify({ ...read, unconfirmed: undefined, ...counted }),
    JSON.stringify({ notice: read.notice, ...counted }),
  ]
  for (const value of tries) {
    try {
      set(value)
      return
    } catch {}
  }
}

const browserNet: Net = {
  fetch: (url, init) => fetch(url, init),
  events: url => {
    const source = new EventSource(url)
    return {
      on: (name, listener) => source.addEventListener(name, e => listener((e as MessageEvent<string>).data)),
      onError: listener => {
        source.onerror = listener
      },
      close: () => source.close(),
    }
  },
  focused: () => document.hasFocus(),
  onFocus: listener => {
    window.addEventListener("focus", listener)
    return () => window.removeEventListener("focus", listener)
  },
  visible: () => document.visibilityState !== "hidden",
  onVisible: listener => {
    const changed = () => document.visibilityState !== "hidden" && listener()
    document.addEventListener("visibilitychange", changed)
    return () => document.removeEventListener("visibilitychange", changed)
  },
  importModule: url => import(new URL(url, document.baseURI).href),
  addStyle: url => {
    const link = document.createElement("link")
    link.rel = "stylesheet"
    link.href = url
    document.head.append(link)
  },
  reload: carry => {
    if (carry !== undefined) keepCarried(carry, v => sessionStorage.setItem(CARRY_KEY, v))
    window.location.reload()
  },
  onLeave: carry => {
    if (!leaveCarry) {
      window.addEventListener("pagehide", () => {
        const kept = leaveCarry?.()
        if (kept !== undefined) keepCarried(kept, v => sessionStorage.setItem(CARRY_KEY, v))
      })
      // 戻る・進むで離れる前の窓がそのまま戻ったら、運ぶはずだった物は要らない
      window.addEventListener("pageshow", e => {
        if (e.persisted) sessionStorage.removeItem(CARRY_KEY)
      })
    }
    leaveCarry = carry
  },
  onBeforeLeave: ask => {
    if (!leaveAsk)
      window.addEventListener("beforeunload", e => {
        if (leaveAsk?.()) e.preventDefault()
      })
    leaveAsk = ask
  },
  carried: () => {
    if (carriedHere === null) {
      carriedHere = sessionStorage.getItem(CARRY_KEY) ?? undefined
      sessionStorage.removeItem(CARRY_KEY)
    }
    return carriedHere
  },
  later: (run, ms) => {
    const timer = setTimeout(run, ms)
    return () => clearTimeout(timer)
  },
  newKey: () => crypto.randomUUID(),
  now: () => Date.now(),
}

// 常駐につながる前に止めた窓（開き方の案内・起動エラーの画面）を読み直す。運ぶ物は無い
export const reloadStoppedWindow = (): void => browserNet.reload()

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

// 読み直しをまたいで運ぶ物: 読み直す前に知らされた、読めない物のフォルダへ移った・戻った物の知らせ（notice）と、書きかけ置き場の書きかけ（unfinished）と、
// まだ確かめられていなかったアクションバルク（unconfirmed）と、置き場に入らずに運べなかったアクションバルクの数（dropped）
interface Carried {
  notice?: UnreadableNotice
  unfinished: readonly Unfinished[]
  unconfirmed?: Unconfirmed
  dropped?: number
}
interface Unconfirmed {
  dataVersion: number // バルクを書いた窓が開いたときの、常駐のデータの形
  bulks: readonly { key: string; done: DoneBulk }[]
}

// 読み直す前の窓が運んだ物 carried（形に合わない所は無い）
function carriedOf(carried: string | undefined): Carried {
  if (carried === undefined) return { unfinished: [] }
  let read: { notice?: unknown; unfinished?: unknown; unconfirmed?: unknown; dropped?: unknown }
  try {
    read = JSON.parse(carried)
  } catch {
    return { unfinished: [] }
  }
  const notice = NoticeSchema.safeParse(read?.notice)
  const unconfirmed = UnconfirmedSchema.safeParse(read?.unconfirmed)
  const dropped = typeof read?.dropped === "number" && read.dropped > 0 ? read.dropped : 0
  return {
    ...(notice.success
      ? {
          notice: {
            ...notice.data,
            moved: notice.data.moved.map(({ type, ...m }) => (type === undefined ? m : { ...m, type })),
          },
        }
      : {}),
    unfinished: unfinishedOf(read?.unfinished),
    ...(unconfirmed.success && unconfirmed.data.bulks.length > 0
      ? { unconfirmed: unconfirmed.data as unknown as Unconfirmed }
      : {}),
    ...(dropped ? { dropped } : {}),
  }
}

// browserCodeRedeemer は、この窓が画面コードを打てるなら（HTTPS で開いた窓。ほかのマシンのブラウザ）、打って画面 cookie を受ける物（redeemBrowserCode）。打てなければ無し
export const browserCodeRedeemer = (): { redeemCode?: (code: string) => Promise<boolean> } =>
  location.protocol === "https:" ? { redeemCode: code => redeemBrowserCode(code) } : {}

// redeemBrowserCode は、画面 cookie の無いブラウザが、画面コード code を打って画面 cookie を受ける（POST cookie/code）。受けたら true。
// 違う・期限切れなら false（違った回数は常駐が数える）、つながらなければ投げる
async function redeemBrowserCode(code: string, net: Net = browserNet): Promise<boolean> {
  const res = await net.fetch("cookie/code", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  })
  if (!res.ok) fail("E422", { request: "redeem", status: `${res.status}` })
  return OkSchema.parse(await res.json()).ok
}

export function serverClient(net: Net = browserNet): HostClient {
  // 確かめた世界のページとフォルダ（id → 置き場所から読んだままの中身と版）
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
  let annotations: Record<string, unknown> = {} // ページの id → アノテーションの並び
  let recordAnnotations: RecordAnnotations = {} // 種類の id → レコードの id → アノテーションの並び
  let bookAnnotations: Record<string, unknown> = {} // ブック・ブックの外のバインダの id → アノテーションの並び
  let records: unknown = {} // 対象の定義が足した種類のレコード（種類の id → id → レコード）
  let counters: unknown = {} // 番号を振る種類の、区切りごとの次の番号
  let touched: Record<string, string> = {} // ブックの id → 触れた（開いたか書いた）時刻
  let participantCalls: Record<string, string> = {} // 参加者の id → 最後に呼ばれた時刻
  let pendingMessages: readonly PendingMessage[] | undefined // 承認待ちの AI 間メッセージ（知らされた物。つなぐときに入れる）
  let updateStatus: UpdateStatus | undefined // 新しい版の確かめの結果（読んだか知らされた物）
  let hostStatus: HostStatus | undefined // ホストどうしの入口の様子（読んだか知らされた物）
  let hostPeers: HostPeers | undefined // ほかのホストの様子（読んだか知らされた物）
  let hostPlugins: HostPlugins | undefined // このホストのプラグインの版（読んだ物。常駐が組まなければ無い）
  let participantReady: string[] = [] // 準備中でない参加者の id（増えるだけ）
  let participantLive: Record<string, ParticipantLive> = {} // 参加者の id → 様子（モデル・ブランチ・起こす知らせの通り道・コンテキストの量・会話を空にできるという名乗り。どれも無い参加者は持たない）
  // 無効の物には ui が無い（コードを読まない）
  let plugins: {
    id: string
    version: string
    title: string
    description?: string
    ui?: string
    css?: string
    disabled?: boolean
    installed?: boolean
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
  const show = (change?: ForeignChange) =>
    instance?.receive(
      {
        pages: [...confirmed.pages.values()].map(e => e.row),
        folders: [...confirmed.folders.values()].map(e => e.row),
        ...(unreadableBooks ? { unreadableBooks } : {}),
        settings,
        annotations,
        recordAnnotations: recordAnnotationsList(recordAnnotations),
        bookAnnotations,
        records,
        counters,
        touched,
        participantCalls,
        participantReady,
        participantLive,
      },
      queue.bulks(),
      change,
    )
  // ページ page のアノテーションを list にした、ページごとのアノテーション（空の並びなら、そのページを持たない）
  // id → アノテーションの並びの all に、id の新しい並び list を当てた物（空の並びなら外す）
  const withListOf = (all: Record<string, unknown>, id: string, list: unknown) => {
    const { [id]: _, ...rest } = all
    return Array.isArray(list) && list.length === 0 ? rest : { ...rest, [id]: list }
  }
  const withPageAnnotations = (page: string, list: unknown) => withListOf(annotations, page, list)
  const withBookAnnotations = (changed: Record<string, unknown> | undefined) => {
    for (const [id, list] of Object.entries(changed ?? {})) bookAnnotations = withListOf(bookAnnotations, id, list)
  }
  // 読んでいる間に届いた知らせ（読むごとに 1 つ）: ids は知らせで変わった・消えたページとフォルダの id、
  // replays は版を比べずに当てる物（設定・アノテーション・レコード・番号・ホストとほかのホストの様子）を当てる処理で、読んだ世界の上に届いた順に当て直す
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
  // 読んだ世界を入れる。読んでいる間に届いた知らせの方が新しければ、そちらを残す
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
    annotations = data.annotations ?? {}
    recordAnnotations = withRecordAnnotations({}, restoreRecordAnnotationsChanges(data.recordAnnotations))
    bookAnnotations = data.bookAnnotations ?? {}
    records = data.records ?? {}
    counters = data.counters ?? {}
    if (data.host) {
      hostStatus = data.host
      instance?.setHostStatus(data.host)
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
        installed: plugins.filter(p => p.installed).map(p => p.id),
        ...(data.pluginProblems ? { problems: data.pluginProblems } : {}),
      }
      instance?.setHostPlugins(hostPlugins)
    }
    // 読んでいる間に届いた知らせの方が新しければ、そちらを残す
    for (const [id, at] of Object.entries(data.touched ?? {}))
      if ((touched[id] ?? "") < at) touched = { ...touched, [id]: at }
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
  }
  // 読み直す前の窓が運んだ書きかけ（インスタンスとつなぐ前に読み直す窓（起動エラーの画面）は、これを運び直す）
  let carriedIn: readonly Unfinished[] = []
  // 読み直す前の窓が運べなかった・この窓が送らずに捨てた、運ばれたアクションバルクの数（まだ利用者に知らせていない物）
  let dropped = 0
  // 読み直す前の窓が運んだ、まだ列に戻すか捨てるかを決めていないアクションバルク（最初の hello を待つ間に読み直したら、運び直す）
  let carriedBulks: Unconfirmed | undefined
  let reloading = false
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
          ? { unconfirmed: { dataVersion: build.dataVersion, bulks } }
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
  // まだ送り届けていない最初のアクションバルクを、窓が閉じても届くように送る（運んだ物と重なっても、常駐は同じ番号の物を二度行わない）
  net.onLeave(() => {
    queue.sendOnLeave()
    return reloading ? undefined : carry()
  })
  // 窓を閉じると失うアクションがあれば、離れる前に確かめる（matomezu が読み直すときは運ぶので確かめない。ブラウザで読み直すときは見分けられず確かめる）
  net.onBeforeLeave(() => !reloading && queue.losesOnLeave())
  // つなぎ直したときに読み直し、読み直した世界の上に、まだ確かめられていないアクションを出して送り直す。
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

  // 知らせを受ける処理を source に付ける。first はつながって最初の hello を待つ間だけの約束（hello で果たし、つながらなければ NoServer で断る）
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
    on("hello", data => {
      const was = client
      const hello = HelloSchema.parse(JSON.parse(data))
      client = hello.client
      watch.opened()
      // 承認待ちは常駐がつないだ直後に、あるときだけ送り直す。持っている物は捨てる（常駐を起動し直したら、前の承認待ちは消えている）
      if (pendingMessages?.length) {
        pendingMessages = []
        instance?.setPendingMessages(pendingMessages)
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
      if (build && now && (build.version !== now.version || build.dataVersion !== now.dataVersion || webChanged)) {
        const formChanged = build.dataVersion !== now.dataVersion
        const dropped = formChanged ? queue.discard() : 0
        logLine(
          `the server is now ${now.version} (data ${now.dataVersion}, web ${now.web ?? "-"}); this window has ${build.version} (data ${build.dataVersion}, web ${build.web ?? "-"})`,
        )
        instance?.setStaleBuild({ from: build, to: now, dropped })
        if (formChanged) {
          // 常駐とはつながったので、切れていると見せるのはやめる（読み込み直すよう促すダイアログだけを出す）
          watch.recovered()
          formStale = true
          closeEvents()
          show()
          return
        }
      }
      // つなぎ直した: 読み直した世界の上に、まだ確かめられていないアクションを出し、新しいつながりで全部送り直す（送ったものの答えは前のつながりに届くので）。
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
        if (e.records && e.records.length > 0) records = withRecords(restoreRecords(records), e.records)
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
    on("touched", data => {
      const e = TouchedSchema.parse(JSON.parse(data))
      if ((touched[e.book] ?? "") >= e.at) return
      touched = { ...touched, [e.book]: e.at }
      show()
    })
    on("keep", () => {}) // 待ちを始め直すためだけに受ける
    // 機能台帳が変わった: 読めない物のフォルダへ移った・戻った物があれば、読み直したあとの窓に運ぶ（この窓が設定で無効にして移した物は、確かめたので運ばない）
    on("plugins", data => {
      const told = PluginsSchema.parse(JSON.parse(data))
      const moved = told.by === client ? [] : (told.moved ?? [])
      const returned = told.returned ?? 0
      reloadWindow(moved.length > 0 || returned > 0 ? { moved, returned } : undefined)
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
  // データを変える頼み（アクションのほか）を送る。formStale の間は送らずに、届かなかったのと同じに返す
  const sendWrite = (path: string, body: unknown) =>
    formStale
      ? Promise.resolve(null)
      : net
          .fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
          .catch(() => null)
  // 知らせのつながりを閉じ、見張りを止める
  const closeEvents = () => {
    watch.stop()
    events?.close()
  }
  // 知らせにつなぎ、最初の hello を待つ。つながらなければ NoServer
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

  return {
    load: async (): Promise<Loaded> => {
      const { notice, unfinished, unconfirmed, dropped: notCarried = 0 } = carriedOf(net.carried())
      carriedIn = unfinished
      carriedBulks = unconfirmed
      dropped = notCarried
      await listen()
      // 運ばれたアクションバルクは、同じ形の常駐の利用者の窓なら列に戻す（送るのはインスタンスとつないでから）。ほかは送らずに捨てる
      carriedBulks = undefined
      if (unconfirmed && role !== "visitor" && build?.dataVersion === unconfirmed.dataVersion)
        queue.restore(unconfirmed.bulks)
      else if (unconfirmed) {
        dropped += unconfirmed.bulks.length
        logLine(
          `dropped ${unconfirmed.bulks.length} carried actions: written for data ${unconfirmed.dataVersion}, the server has ${build?.dataVersion ?? "-"} (${role})`,
        )
      }
      if (notCarried) logLine(`${notCarried} actions were not carried: the window's storage was full`)
      // 知らせにはつながったが読めなかったら、つながりを閉じる（読み直すときは新しく作る）
      await read().catch(e => {
        closeEvents()
        throw e
      })
      return withPlugins(notice, unfinished)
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
    disableScreenPlugins: async ids => {
      const res = await sendWrite("api/screen-plugins/disable", { ids })
      if (!res) return { state: "unreachable" }
      if (!res.ok) fail("E405", { status: `${res.status}` })
      const answer = SCREEN_PLUGINS_DISABLED.parse(await res.json())
      if (!answer.ok) return { state: "refused", id: answer.id, reason: answer.reason }
      reloadWindow()
      return { state: "disabled" }
    },
    checkUpdate: async () => {
      const res = await net
        .fetch("api/update/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })
        .catch(() => null)
      if (!res?.ok) fail("E410", { status: res ? `${res.status}` : "no answer" })
      updateStatus = UpdateStatusSchema.parse(await res.json())
      instance?.setUpdateStatus(updateStatus)
    },
    runUpdate: async () => {
      const res = await net
        .fetch("api/update/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })
        .catch(() => null)
      if (!res?.ok) fail("E429", { status: res ? `${res.status}` : "no answer" })
      return RUN_UPDATE_ANSWER.parse(await res.json()).ok
    },
    updateLog: async () => {
      const res = await net.fetch("api/update/log").catch(() => null)
      if (!res?.ok) fail("E430", { status: res ? `${res.status}` : "no answer" })
      return UPDATE_LOG_ANSWER.parse(await res.json()).log
    },
    askHosts: async request => {
      const { kind, ...body } = request
      const res = await net
        .fetch(HOSTS_PATHS[kind], {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        })
        .catch(() => null)
      if (!res?.ok) fail("E413", { request: kind, status: res ? `${res.status}` : "no answer" })
    },
    browserCode: async (): Promise<BrowserCode> => {
      const res = await sendWrite("api/screen/code", {})
      if (!res?.ok) fail("E422", { request: "code", status: res ? `${res.status}` : "no answer" })
      return BrowserCodeSchema.parse(await res.json())
    },
    browsersInUse: async (): Promise<readonly BrowserListed[]> => {
      const res = await net.fetch("api/screen/browsers").catch(() => null)
      if (!res?.ok) fail("E422", { request: "list", status: res ? `${res.status}` : "no answer" })
      return BrowsersInUseSchema.parse(await res.json()).browsers
    },
    revokeBrowser: async id => {
      const res = await sendWrite("api/screen/browsers/revoke", { id })
      if (!res?.ok) fail("E422", { request: "revoke", status: res ? `${res.status}` : "no answer" })
      return OkSchema.parse(await res.json()).ok
    },
    answerMessage: async (id, answer) => {
      const res = await net
        .fetch(`api/message/${answer}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id }),
        })
        .catch(() => null)
      if (!res?.ok) fail("E415", { id, answer, status: res ? `${res.status}` : "no answer" })
      MESSAGE_ANSWER.parse(await res.json())
    },
    uninstallPlugin: async id => {
      const res = await sendWrite("api/screen-plugins/uninstall", { id })
      if (!res?.ok) fail("E427", { id, status: res ? `${res.status}` : "no answer" })
      const answer = UNINSTALL_ANSWER.parse(await res.json())
      return answer.ok ? { state: "uninstalled" } : { state: "refused", reason: answer.reason }
    },
    ifUninstalled: async id => {
      const res = await sendWrite("api/screen-plugins/if-uninstalled", { id })
      if (!res?.ok) fail("E428", { id, status: res ? `${res.status}` : "no answer" })
      const answer = IF_UNINSTALLED_ANSWER.parse(await res.json())
      return {
        moved: answer.ok ? answer.moved.map(({ type, ...m }) => (type === undefined ? m : { ...m, type })) : BROKEN,
        stops: answer.stops ?? [],
        annotations: answer.annotations,
      }
    },
    purgeUnreadable: async id => {
      const res = await sendWrite("api/unreadable/purge", { id })
      if (!res?.ok) fail("E407", { id, status: res ? `${res.status}` : "no answer" })
      return PURGE_ANSWER.parse(await res.json()).ok ? PURGED : NOT_INSIDE
    },
    movedIfOff: async ids => {
      const res = await net
        .fetch("api/unreadable/if-off", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids }),
        })
        .catch(() => null)
      if (!res?.ok) fail("E408", { status: res ? `${res.status}` : "no answer" })
      const answer = MOVED_IF_OFF_ANSWER.parse(await res.json())
      return {
        moved: answer.ok ? answer.moved.map(({ type, ...m }) => (type === undefined ? m : { ...m, type })) : BROKEN,
        stops: answer.stops ?? [],
      }
    },
    pageUsers: async ids => {
      const res = await net
        .fetch("api/page-users", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids }),
        })
        .catch(() => null)
      if (!res?.ok) fail("E419", { status: res ? `${res.status}` : "no answer" })
      return PAGE_USERS_ANSWER.parse(await res.json())
    },
    assetPages: async asset => {
      const res = await net
        .fetch("api/asset-pages", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ asset }),
        })
        .catch(() => null)
      if (!res?.ok) fail("E420", { status: res ? `${res.status}` : "no answer" })
      return ASSET_PAGES_ANSWER.parse(await res.json()).pages
    },
    visible: () => net.visible(),
    role: () => role,
    putAsset: async bytes => {
      const res = await net
        .fetch("api/assets", { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: bytes })
        .catch(() => null)
      if (!res?.ok) fail("E417", { status: res ? `${res.status}` : "no answer" })
      return ASSET_PUT.parse(await res.json())
    },
    assetUrl: id => `api/assets/${encodeURIComponent(id)}`,
    pluginFileUrl,
    readPluginFile: pluginFileReader(pluginFileUrl, url => net.fetch(url)),
    assetType: async id => {
      const res = await net.fetch(`api/assets/${encodeURIComponent(id)}`, { method: "HEAD" }).catch(() => null)
      return res?.ok ? (res.headers.get("Content-Type") ?? undefined) : undefined
    },
    search: async q => {
      const res = await net.fetch(`api/search?${wideSearchParams(q)}`)
      if (!res.ok) fail("E403", { status: `${res.status}` })
      return WIDE_SEARCH_ANSWER.parse(await res.json())
    },
    reportAIEditTicket: change => queue.reportAIEditTicket(change),
    reload: () => reloadWindow(),
    connect: next => {
      instance = next
      show()
      // 読み直す前の窓から運んだアクションバルクを送る。運べなかった・送らずに捨てた物があれば、送れなかったときと同じトーストで 1 回知らせる
      void pump()
      if (dropped) {
        dropped = 0
        next.actions.showToast({ kind: "warn", message: "An edit could not be saved" })
      }
      if (updateStatus) next.setUpdateStatus(updateStatus)
      if (hostStatus) next.setHostStatus(hostStatus)
      if (hostPeers) next.setHostPeers(hostPeers)
      if (hostPlugins) next.setHostPlugins(hostPlugins)
      if (pendingMessages) next.setPendingMessages(pendingMessages)
      let told = ""
      let viewSeq = 0 // 知らせの番号（届く順が入れ替わっても、常駐が古い方を捨てられるように増やす）
      // 見ているものと、利用者が直している物（どちらかが変わったときと、フォーカスされたときに知らせる）
      const tell = (focused: boolean) => {
        if (role === "visitor") return
        const state = next.state.getState()
        const now = JSON.stringify({
          view: viewOf(next.catalog.core, state),
          editLocks: editLocksOf(state),
          recordLocks: recordLocksOf(state),
          recordNoteLocks: recordNoteLocksOf(state),
          bookNoteLocks: bookNoteLocksOf(state),
          opened: openedEntriesOf(state),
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
      // 中身を持つステージエントリを名乗る（1 つずつ送り、答えが来たら最新の組を送る）。heldAs は答えを受けた名乗り。
      // 名乗れなかったら、名乗っている間のまま RETRY_MS 待ち、そのときのつながりで名乗り直す（切れていれば、次の hello で名乗る。stopRetry はその待ちを止める）
      let heldAs: { client: string; entries: string } | null = null
      let holding = false
      let stopRetry = () => {}
      const tellHeld = () => {
        if (holding || !client) return
        const entries = next.heldEntries()
        const now = JSON.stringify(entries)
        if (heldAs?.client === client && heldAs.entries === now) return
        holding = true
        heldWhileAsking = new Set()
        const as = client
        // 答えが HOLD_SLOW_MS 来なければ、常駐のログに書く（答えないまま残ると、つなぎ直しても名乗り直さず、開いた物の中身が出ない）
        const stopWaiting = net.later(
          () => logLine(`no answer in ${HOLD_SLOW_MS}ms to holding ${entries.length} entries as ${as}`),
          HOLD_SLOW_MS,
        )
        const settled = () => {
          stopWaiting()
          holding = false
          heldWhileAsking = null
          tellHeld()
        }
        // 名乗れなかった訳を常駐のログに書いて、少し待って名乗り直す（待つ間につなぎ直したら、新しいつながりで名乗る）
        const refused = (why: string) => {
          stopWaiting()
          heldWhileAsking = null
          logLine(`could not hold ${entries.length} entries as ${as}: ${why}; asking again in ${RETRY_MS}ms`)
          stopRetry = net.later(() => {
            holding = false
            if (watch.online()) tellHeld()
          }, RETRY_MS)
        }
        void net
          .fetch("api/hold", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ client: as, entries }),
          })
          .then(async res => {
            if (!res.ok) return refused(`status ${res.status}`)
            const answer = HOLD_ANSWER.parse(await res.json())
            // 答えの前につなぎ直した: 新しいつながりで名乗り直す
            if (as !== client) return settled()
            heldPages = new Set([...answer.pages.map(p => p.id), ...(heldWhileAsking ?? [])])
            for (const p of answer.pages) {
              if (replaces(confirmed.pages.get(p.id), p.page, p.version))
                confirmed.pages.set(p.id, { row: p.page, version: p.version })
              changed(p.id)
            }
            // 答えを待つ間に窓が持つ物を変えた（URL の場所を当てはめたなど）なら、中身はページメタに戻さず、次の名乗りの答えで戻す
            // （戻すと、次の答えまで開いたステージが消える。戻さない間に常駐がページメタだけを知らせたページは、知らせで戻る）
            const current = JSON.stringify(next.heldEntries()) === now
            for (const [id, have] of confirmed.pages) {
              if (heldPages.has(id) || namesPageMetaRow(have.row)) continue
              if (current) confirmed.pages.set(id, { row: pageMetaRowOf(have.row as PageRow), version: have.version })
              else heldPages.add(id)
            }
            heldAs = { client: as, entries: now }
            show()
            settled()
          })
          .catch(e => refused(e instanceof Error ? e.message : String(e)))
      }
      tellHeld()
      retell = () => {
        told = ""
        tell(net.focused())
        tellHeld()
      }
      const stopView = next.state.subscribe(() => {
        tell(false)
        tellHeld()
      })
      const stopFocus = net.onFocus(() => {
        checkQuiet()
        tell(true)
      })
      // 裏のタブから前に出たら、まだ見ていない変更が見えたかを確かめ直す
      const stopVisible = net.onVisible(() => next.checkSeen())
      return () => {
        stopView()
        stopRetry()
        stopFocus()
        stopVisible()
        instance = null
        retell = null
        closeEvents()
      }
    },
  }
}
