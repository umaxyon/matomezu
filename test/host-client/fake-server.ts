// 常駐の代わり（fakeServer）と、それとつないだ store を試す手伝い: 常駐が返す状態と知らせの形、つなぐ・アクションを置く・送るのを済ませる
import { pagesOf } from "../../web/src/core/book"
import { recordsOf } from "../../web/src/core/folders-books"
import type { Book } from "../../web/src/core/schema/book"
import { QUIET_MS } from "../../web/src/host-client/link-watch"
import type { Events, Net } from "../../web/src/host-client/net"
import { serverClient } from "../../web/src/host-client/server"
import { drawingPage } from "../lineup"
import { SAMPLE_BOOKS } from "../sample-books"
import { newStore } from "../support"

// 常駐が読まれたときに返すページとフォルダ: ブック books を分けた物（版は versions の id ごと。無ければ 1）
export const dataOf = (books: readonly Book[], versions: Readonly<Record<string, number>> = {}) => ({
  pages: books.flatMap(b => recordsOf(b).pages).map(page => ({ id: page.id, page, version: versions[page.id] ?? 1 })),
  folders: books
    .flatMap(b => recordsOf(b).folders)
    .map(folder => ({ id: folder.id, folder, version: versions[folder.id] ?? 1 })),
})
// 知らせに添える、行った窓と順の番号
type Mark = { client?: string; seq?: number }
// ブック book のページ id だけが版 version に変わった知らせ（フォルダは変わらない）
export const pageChangedOf = (book: Book, id: string, version: number, mark: Mark = {}) => ({
  pages: recordsOf(book)
    .pages.filter(page => page.id === id)
    .map(page => ({ id, page, version })),
  folders: [],
  books: [book.id],
  ...mark,
})
// ブック book のページとフォルダの全部が版 version に変わった知らせ
export const changedOf = (book: Book, version: number, mark: Mark = {}) => ({
  pages: recordsOf(book).pages.map(page => ({ id: page.id, page, version })),
  folders: recordsOf(book).folders.map(folder => ({ id: folder.id, folder, version })),
  books: [book.id],
  ...mark,
})
// ブック book のページとフォルダの全部を消した知らせ
export const removedOf = (book: Book) => ({
  pages: recordsOf(book).pages.map(page => ({ id: page.id, removed: true })),
  folders: recordsOf(book).folders.map(folder => ({ id: folder.id, removed: true })),
  books: [book.id],
})

// 何も起きない作り物の Net（窓は見えていて焦点は無く、時計は進まない）。試す所だけ over に書く（fetch は必ず書く）
export const quietNet = (over: Partial<Net> & Pick<Net, "fetch">): Net => ({
  events: () => ({ on: () => {}, onError: () => {}, close: () => {} }),
  focused: () => false,
  onFocus: () => () => {},
  visible: () => true,
  onVisible: () => () => {},
  importModule: async () => ({}),
  addStyle: () => {},
  reload: () => {},
  later: () => () => {},
  newKey: () => "k",
  carried: () => undefined,
  onLeave: () => {},
  onBeforeLeave: () => {},
  now: () => 0,
  ...over,
})

// 常駐の代わり: 送られたアクションを覚え、知らせ（emit）を手で送る。perform はアクションを送られたときの答え（null は送れない）、
// read は読まれたときの答えの status、log はログを送られたときの答えの status、data は読まれたときに返す状態。待ち（later）は tick で進める。
// 知らせのつながりは、つなぐたびに新しく作り（opened は作った数、closed は閉じた数）、emit と fail は最後に作ったつながりに送る
// answer.view は見ているものを知らされたときの答えの status（null は送れない）。answer.hold は名乗られたときの答え（status と、返すページ。null は送れない）。answer.holdRecords は、名乗られたレコードの答えの行。answer.assetPages は、アセットを指すページを頼まれたときの答え
export function fakeServer(data: unknown = { ...dataOf([SAMPLE_BOOKS[0]!]), settings: null }) {
  const sent: Record<string, unknown>[] = []
  const answer: {
    perform: () => number | null
    view: () => number | null
    read: () => number
    log: () => number
    tickets: () => number | null
    holdRecords: (records: readonly { subject: string; id: string }[]) => unknown[]
    hold: (entries: readonly string[]) => { status: number; pages: unknown[] } | null
    assetPages: (asset: string) => { status: number; pages: unknown[] }
    cookie: () => boolean // このブラウザの画面 cookie が通るか（無ければ画面 cookie の要る口は 403 cookie-required）
    data: unknown
  } = {
    perform: () => 200,
    view: () => 200,
    read: () => 200,
    log: () => 200,
    tickets: () => 200,
    // 名乗りの答えは、既定では読んだ物の全部のページ（名乗りを確かめないテストの窓は、全部の中身を持つ）
    holdRecords: () => [],
    hold: () => ({ status: 200, pages: (answer.data as { pages?: unknown[] } | null)?.pages ?? [] }),
    assetPages: () => ({ status: 200, pages: [] }),
    cookie: () => true,
    data,
  }
  const dataUrls: string[] = [] // 読んだ api/data の URL
  let timers: { run: () => void; ms: number }[] = []
  const made = new Map<number, number>() // 待ちの長さ → 作った数
  let clock = 0 // 壁時計（待ちとは別に、pass で進める。スリープの間に待ちが進まないのを真似る）
  let keys = 0
  let listeners = new Map<string, (data: string) => void>()
  let onError = () => {}
  let opened = 0
  let closed = 0
  let reads = 0
  let heldReads: (() => void)[] | null = null // 止めている読みの答えを返す処理（読まれた順。null なら止めずに返す）
  let focus = () => {}
  let reloads = 0
  const carries: (string | undefined)[] = [] // 読み直すときに運んだ物（読み直すごと）
  let carried: string | undefined // 読み直す前の窓が運んだ物（窓の中では何度読んでも同じ）
  let leave: () => string | undefined = () => undefined // 利用者が窓を離れるときに運ぶ物
  let ask: () => boolean = () => false // 利用者が窓を離れる前に、離れる確かめを出すか
  const events = (): Events => {
    const mine = new Map<string, (data: string) => void>()
    listeners = mine
    opened++
    return {
      on: (name, l) => mine.set(name, l),
      onError: l => {
        if (listeners === mine) onError = l
      },
      close: () => {
        closed++
      },
    }
  }
  const host = serverClient({
    fetch: async (url, init) => {
      if (
        url === "api/perform" ||
        url === "api/perform-bulks" ||
        url === "api/view" ||
        url === "api/warnings" ||
        url === "api/log" ||
        url === "api/ai-edit-tickets" ||
        url === "api/hold"
      )
        sent.push({ url, ...JSON.parse(String(init?.body)), ...(init?.keepalive ? { keepalive: true } : {}) })
      if (url.startsWith("api/data")) {
        reads++
        dataUrls.push(url)
      }
      if (url === "api/hold") {
        const asked = JSON.parse(String(init?.body))
        const held = answer.hold(asked.entries ?? [])
        if (held === null) throw new TypeError("Failed to fetch")
        return new Response(
          JSON.stringify({
            ...(asked.entries ? { pages: held.pages } : {}),
            records: answer.holdRecords(asked.records),
          }),
          {
            status: held.status,
          },
        )
      }
      if (url === "api/screen/browsers")
        return answer.cookie()
          ? new Response(JSON.stringify({ browsers: [] }), { status: 200 })
          : new Response("cookie-required\n", { status: 403 })
      if (url === "api/asset-pages") {
        const found = answer.assetPages(JSON.parse(String(init?.body)).asset)
        return new Response(JSON.stringify({ pages: found.pages }), { status: found.status })
      }
      if (url === "api/ai-edit-tickets") {
        const status = answer.tickets()
        if (status === null) throw new TypeError("Failed to fetch")
        return new Response("{}", { status })
      }
      if (url === "api/view") {
        const status = answer.view()
        if (status === null) throw new TypeError("Failed to fetch")
        return new Response("{}", { status })
      }
      if (url === "api/perform") {
        const status = answer.perform()
        if (status === null) throw new TypeError("Failed to fetch")
        return new Response("{}", { status })
      }
      const status = url.startsWith("api/data") ? answer.read() : url === "api/log" ? answer.log() : 200
      const res = new Response(typeof answer.data === "string" ? answer.data : JSON.stringify(answer.data), { status })
      const held = url.startsWith("api/data") ? heldReads : null
      if (held) await new Promise<void>(r => held.push(r))
      return res
    },
    events,
    focused: () => true,
    visible: () => true,
    onVisible: () => () => {},
    onFocus: l => {
      focus = l
      return () => {}
    },
    importModule: async url => ({ default: { id: url } }),
    addStyle: () => {},
    reload: carry => {
      reloads++
      carries.push(carry)
    },
    onLeave: l => {
      leave = l
    },
    onBeforeLeave: a => {
      ask = a
    },
    carried: () => carried,
    later: (run, ms) => {
      made.set(ms, (made.get(ms) ?? 0) + 1)
      const timer = { run, ms }
      timers.push(timer)
      return () => {
        timers = timers.filter(t => t !== timer)
      }
    },
    newKey: () => `k${++keys}`,
    now: () => clock,
  })
  const emit = (name: string, v: unknown) => listeners.get(name)?.(JSON.stringify(v))
  // ms 以下の待ちを全部進める（黙って切れたとみる QUIET_MS の待ちは、言われたときだけ）
  const tick = (ms = QUIET_MS - 1) => {
    const due = timers.filter(t => t.ms <= ms)
    timers = timers.filter(t => t.ms > ms)
    for (const t of due) t.run()
  }
  const performs = () => sent.filter(x => x.url === "api/perform")
  // 窓を離れるときに、まとめて送った頼み
  const leftBulks = () =>
    sent
      .filter(x => x.url === "api/perform-bulks")
      .map(x => ({
        client: x.client,
        keepalive: x.keepalive,
        bulks: (x.bulks as { seq: number; key: string }[]).map(b => [b.seq, b.key]),
      }))
  const tickets = () => sent.filter(x => x.url === "api/ai-edit-tickets").map(({ url: _, ...ticket }) => ticket)
  // 名乗った窓の id と、中身を持つステージエントリ
  const holds = () => sent.filter(x => x.url === "api/hold" && x.entries).map(x => [x.client, x.entries])
  // 名乗ったレコードの id
  const heldRecords = () =>
    sent.filter(x => x.url === "api/hold").map(x => (x.records as { id: string }[]).map(r => r.id))
  // 常駐のログに送った行（窓の id と文）
  const logged = () =>
    sent.filter(x => x.url === "api/log").flatMap(x => (x.lines as { text: string }[]).map(l => [x.client, l.text]))
  return {
    host,
    sent,
    answer,
    performs,
    leftBulks,
    tickets,
    holds,
    heldRecords,
    logged,
    emit,
    tick,
    fail: () => onError(),
    reads: () => reads,
    // 今からの読みの答えを、読まれたときの状態のまま止める。返す並び（読まれた順）の物を呼ぶと、その答えが届く
    holdReads: () => {
      heldReads = []
      return heldReads
    },
    dataUrls: () => dataUrls,
    opened: () => opened,
    closed: () => closed,
    waiting: (ms: number) => timers.filter(t => t.ms === ms).length,
    scheduled: (ms: number) => made.get(ms) ?? 0,
    pass: (ms: number) => {
      clock += ms
    },
    focus: () => focus(),
    reloads: () => reloads,
    carries: () => carries,
    leave: () => leave(), // 利用者が窓を離れる（運ぶ物を返す）
    asksOnLeave: () => ask(), // 利用者が窓を離れる前に、離れる確かめを出すか
    carry: (v: string) => {
      carried = v
    },
  }
}
// 送る・読むのを済ませる
export const flush = () => Bun.sleep(1)

// 常駐から読んで作った store。最初の知らせ hello を先に送る
export async function connected(server = fakeServer(), options: Parameters<typeof newStore>[0] = {}) {
  const loading = server.host.load()
  server.emit("hello", { client: "c1" })
  const saved = await loading
  const store = newStore({
    books: [],
    saved: saved.saved,
    observe: (bulk, answered) => server.host.observe(bulk, answered),
    ...options,
  })
  const stop = server.host.connect(store)
  return { ...server, store, stop }
}
// つなぎ直し（2 度目の hello）で送り直したアクション（確かめられていないアクションが無ければ空）
export async function resentOnReconnect(s: Awaited<ReturnType<typeof connected>>, client: string) {
  const before = s.performs().length
  s.fail()
  s.emit("hello", { client })
  await flush()
  return s.performs().slice(before)
}
export const itemsOf = (store: ReturnType<typeof newStore>) =>
  pagesOf(store.state.getState().books.b1 as Book)[0]!.items?.map(i => i.id) ?? []
export const place = (store: ReturnType<typeof newStore>) =>
  store.actions.perform(
    "@matomezu/paper:item-place",
    { item: "@matomezu/box:shape-nest-box", at: { x: 0, y: 0 }, crowd: "push" },
    { page: "p1" },
  )
// アイテムを足した図面のページ p1
export const p1With = (...ids: string[]) =>
  drawingPage("p1", { items: ids.map(id => ({ id, item: "@matomezu/box:shape-nest-box", x: 0, y: 0, props: {} })) })
// 常駐が知らせる、アイテムを足した b1
export const b1With = (...ids: string[]): Book => ({ ...SAMPLE_BOOKS[0]!, lineup: [p1With(...ids)] })
