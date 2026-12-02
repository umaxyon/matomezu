import { expect, test } from "bun:test"
import { VISITOR } from "../../web/src/core/actor"
import type { Annotation } from "../../web/src/core/annotation"
import { pagesOf } from "../../web/src/core/book"
import { BROKEN, HOME_ID, isHeld, pageMetaRowOf, TRASH_ID } from "../../web/src/core/folders"
import { recordsOf } from "../../web/src/core/folders-books"
import { rawBooksOf } from "../../web/src/core/folders-unreadable"
import { NOT_INSIDE, PURGED } from "../../web/src/core/library-settle"
import type { AnyPage, Book } from "../../web/src/core/schema/book"
import { NOTHING_OPENED, openedEntry } from "../../web/src/core/stage"
import { screenOf } from "../../web/src/core/window"
import { OFFLINE_MS, QUIET_MS } from "../../web/src/host-client/link-watch"
import { openClient } from "../../web/src/host-client/open"
import { type Events, NoServer, serverClient } from "../../web/src/host-client/server"
import { NO_DENIED_BY, NO_REFUSAL_KIND } from "../../web/src/store/actions"
import { drawingPage, IMAGE, SLIDE, testBinder, testBook, testPage } from "../lineup"
import { SAMPLE_BOOKS } from "../sample-books"
import { newStore, showCenter, worldRows } from "../support"

// 常駐が読まれたときに返すページとフォルダ: ブック books を分けた物（版は versions の id ごと。無ければ 1）
const dataOf = (books: readonly Book[], versions: Readonly<Record<string, number>> = {}) => ({
  pages: books.flatMap(b => recordsOf(b).pages).map(page => ({ id: page.id, page, version: versions[page.id] ?? 1 })),
  folders: books
    .flatMap(b => recordsOf(b).folders)
    .map(folder => ({ id: folder.id, folder, version: versions[folder.id] ?? 1 })),
})
// 知らせに添える、行った窓と順の番号
type Mark = { client?: string; seq?: number }
// ブック book のページ id だけが版 version に変わった知らせ（フォルダは変わらない）
const pageChangedOf = (book: Book, id: string, version: number, mark: Mark = {}) => ({
  pages: recordsOf(book)
    .pages.filter(page => page.id === id)
    .map(page => ({ id, page, version })),
  folders: [],
  books: [book.id],
  ...mark,
})
// ブック book のページとフォルダの全部が版 version に変わった知らせ
const changedOf = (book: Book, version: number, mark: Mark = {}) => ({
  pages: recordsOf(book).pages.map(page => ({ id: page.id, page, version })),
  folders: recordsOf(book).folders.map(folder => ({ id: folder.id, folder, version })),
  books: [book.id],
  ...mark,
})
// ブック book のページとフォルダの全部を消した知らせ
const removedOf = (book: Book) => ({
  pages: recordsOf(book).pages.map(page => ({ id: page.id, removed: true })),
  folders: recordsOf(book).folders.map(folder => ({ id: folder.id, removed: true })),
  books: [book.id],
})

// 常駐の代わり: 送られたアクションを覚え、知らせ（emit）を手で送る。perform はアクションを送られたときの答え（null は送れない）、
// read は読まれたときの答えの status、log はログを送られたときの答えの status、data は読まれたときに返す世界。待ち（later）は tick で進める。
// 知らせのつながりは、つなぐたびに新しく作り（opened は作った数、closed は閉じた数）、emit と fail は最後に作ったつながりに送る
// answer.hold は名乗られたときの答え（status と、返すページ。null は送れない）。answer.assetPages は、アセットを指すページを頼まれたときの答え
function fakeServer(data: unknown = { ...dataOf([SAMPLE_BOOKS[0]!]), settings: null }) {
  const sent: Record<string, unknown>[] = []
  const answer: {
    perform: () => number | null
    read: () => number
    log: () => number
    tickets: () => number | null
    hold: (entries: readonly string[]) => { status: number; pages: unknown[] } | null
    assetPages: (asset: string) => { status: number; pages: unknown[] }
    cookie: () => boolean // このブラウザの画面 cookie が通るか（無ければ画面 cookie の要る口は 403 cookie-required）
    data: unknown
  } = {
    perform: () => 200,
    read: () => 200,
    log: () => 200,
    tickets: () => 200,
    // 名乗りの答えは、既定では読んだ物の全部のページ（名乗りを確かめないテストの窓は、全部の中身を持つ）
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
  let focus = () => {}
  let reloads = 0
  const carries: (string | undefined)[] = [] // 読み直すときに運んだ物（読み直すごと）
  let carried: string | undefined // 読み直す前の窓が運んだ物（読んだら消える）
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
        url === "api/view" ||
        url === "api/warnings" ||
        url === "api/log" ||
        url === "api/ai-edit-tickets" ||
        url === "api/hold"
      )
        sent.push({ url, ...JSON.parse(String(init?.body)) })
      if (url.startsWith("api/data")) {
        reads++
        dataUrls.push(url)
      }
      if (url === "api/hold") {
        const held = answer.hold(JSON.parse(String(init?.body)).entries)
        if (held === null) throw new TypeError("Failed to fetch")
        return new Response(JSON.stringify({ pages: held.pages }), { status: held.status })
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
      if (url === "api/perform") {
        const status = answer.perform()
        if (status === null) throw new TypeError("Failed to fetch")
        return new Response("{}", { status })
      }
      const status = url.startsWith("api/data") ? answer.read() : url === "api/log" ? answer.log() : 200
      return new Response(typeof answer.data === "string" ? answer.data : JSON.stringify(answer.data), { status })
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
    carried: () => {
      const kept = carried
      carried = undefined
      return kept
    },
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
  const tickets = () => sent.filter(x => x.url === "api/ai-edit-tickets").map(({ url: _, ...ticket }) => ticket)
  // 名乗った窓の id と、中身を持つステージエントリ
  const holds = () => sent.filter(x => x.url === "api/hold").map(x => [x.client, x.entries])
  // 常駐のログに送った行（窓の id と文）
  const logged = () =>
    sent.filter(x => x.url === "api/log").flatMap(x => (x.lines as { text: string }[]).map(l => [x.client, l.text]))
  return {
    host,
    sent,
    answer,
    performs,
    tickets,
    holds,
    logged,
    emit,
    tick,
    fail: () => onError(),
    reads: () => reads,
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
    carry: (v: string) => {
      carried = v
    },
  }
}
// 送る・読むのを済ませる
const flush = () => Bun.sleep(1)

// 常駐から読んで作った store。最初の知らせ hello を先に送る
async function connected(server = fakeServer(), options: Parameters<typeof newStore>[0] = {}) {
  const loading = server.host.load()
  server.emit("hello", { client: "c1" })
  const saved = await loading
  const store = newStore({ books: [], saved: saved.saved, observe: bulk => server.host.observe(bulk), ...options })
  const stop = server.host.connect(store)
  return { ...server, store, stop }
}
// つなぎ直し（2 度目の hello）で送り直したアクション（確かめられていないアクションが無ければ空）
async function resentOnReconnect(s: Awaited<ReturnType<typeof connected>>, client: string) {
  const before = s.performs().length
  s.fail()
  s.emit("hello", { client })
  await flush()
  return s.performs().slice(before)
}
const itemsOf = (store: ReturnType<typeof newStore>) =>
  pagesOf(store.state.getState().books.b1 as Book)[0]!.items?.map(i => i.id) ?? []
const place = (store: ReturnType<typeof newStore>) =>
  store.actions.perform(
    "@matomezu/paper:item-place",
    { item: "@matomezu/box:shape-nest-box", at: { x: 0, y: 0 }, crowd: "push" },
    { page: "p1" },
  )
// アイテムを足した図面のページ p1
const p1With = (...ids: string[]) =>
  drawingPage("p1", { items: ids.map(id => ({ id, item: "@matomezu/box:shape-nest-box", x: 0, y: 0, props: {} })) })
// 常駐が知らせる、アイテムを足した b1
const b1With = (...ids: string[]): Book => ({ ...SAMPLE_BOOKS[0]!, lineup: [p1With(...ids)] })

test("知らせにつながらなければ NoServer", async () => {
  const s = fakeServer()
  const loading = s.host.load()
  s.fail()
  await expect(loading).rejects.toBeInstanceOf(NoServer)
})

test("画面 cookie を持たないブラウザは、読めずに、画面 cookie が要ると分かる E402 になる（ほかの断りは NoServer）", async () => {
  const s = fakeServer()
  s.answer.read = () => 403
  s.answer.data = "cookie-required"
  const loading = s.host.load()
  s.fail()
  await expect(loading).rejects.toMatchObject({ code: "E402" })
  s.answer.data = "forbidden"
  const again = s.host.load()
  s.fail()
  await expect(again).rejects.toBeInstanceOf(NoServer)
})

test("常駐がこのブラウザを知らない（E402）なら、openClient は読まずに unknown-browser を返し、画面には何も描かない", async () => {
  const s = fakeServer()
  s.answer.read = () => 403
  s.answer.data = "cookie-required"
  const before = document.body.innerHTML
  const opening = openClient(() => s.host)
  s.fail()
  expect(await opening).toEqual({ state: "unknown-browser" })
  expect(document.body.innerHTML).toBe(before)
})

test("読むと、置いてあるブックと設定を返す", async () => {
  const s = fakeServer({ ...dataOf([SAMPLE_BOOKS[0]!]), settings: { lang: "en" } })
  const loading = s.host.load()
  s.emit("hello", { client: "c1" })
  const loaded = await loading
  expect(rawBooksOf(loaded.saved.pages, loaded.saved.folders)).toEqual([SAMPLE_BOOKS[0]])
  expect({ ...loaded, saved: undefined }).toEqual({
    saved: undefined,
    settings: { lang: "en" },
    plugins: [],
    failed: [],
    disabled: [],
    closures: {},
  })
})

test("常駐が足した追加プラグインは、見た目の JS を読んで default で出したものを返し、CSS を読む。読み込めない物と、default で同じ id のプラグインを出さない物は外して理由を返す", async () => {
  const styles: string[] = []
  const imported: string[] = []
  const listeners = new Map<string, (data: string) => void>()
  const host = serverClient({
    fetch: async () =>
      new Response(
        JSON.stringify({
          pages: [],
          folders: [],
          settings: null,
          plugins: [
            { id: "a", version: "1.0.0", ui: "api/plugins/0/ui.js", css: "api/plugins/0/ui.css" },
            { id: "b", version: "1.0.0", ui: "api/plugins/1/ui.js" },
            { id: "c", version: "1.0.0", ui: "api/plugins/2/ui.js", css: "api/plugins/2/ui.css" },
            { id: "d", version: "1.0.0", ui: "api/plugins/3/ui.js", css: "api/plugins/3/ui.css" },
          ],
        }),
      ),
    events: () => ({ on: (name, l) => listeners.set(name, l), onError: () => {}, close: () => {} }),
    focused: () => false,
    onFocus: () => () => {},
    visible: () => true,
    onVisible: () => () => {},
    importModule: async url => {
      imported.push(url)
      if (url === "api/plugins/2/ui.js") throw new Error("broken")
      // b は default を出さず、d は manifest と違う id を出す
      if (url === "api/plugins/1/ui.js") return {}
      if (url === "api/plugins/3/ui.js") return { default: { id: "other" } }
      return { default: { id: "a" } }
    },
    addStyle: url => styles.push(url),
    reload: () => {},
    later: () => () => {},
    newKey: () => "k",
    carried: () => undefined,
    now: () => 0,
  })
  const loading = host.load()
  listeners.get("hello")?.(JSON.stringify({ client: "c1" }))
  const loaded = await loading
  // 読み込めない c と、default で同じ id のプラグインを出さない b・d は外して理由を返し、ほかは読む（外した物の CSS は足さない）
  expect(loaded.plugins).toEqual([{ id: "a" }])
  expect(loaded.failed).toMatchObject([
    { id: "b", error: { code: "E316" } },
    { id: "c", error: { message: "broken" } },
    { id: "d", error: { code: "E316" } },
  ])
  expect(imported).toEqual(["api/plugins/0/ui.js", "api/plugins/1/ui.js", "api/plugins/2/ui.js", "api/plugins/3/ui.js"])
  expect(styles).toEqual(["api/plugins/0/ui.css"])
})

test("追加プラグインが変わったと届いたら、画面を読み直す", async () => {
  const { emit, reloads } = await connected()
  expect(reloads()).toBe(0)
  emit("plugins", { version: 1 })
  expect(reloads()).toBe(1)
})

test("機能台帳が変わって読めない物が移った・戻ったと届いたら、その知らせを運んで読み直す。この窓が設定で無効にして移した物は運ばない", async () => {
  const { emit, carries } = await connected()
  const moved = [{ code: "W027", type: "ex2:flow", count: 2 }]
  emit("plugins", { version: 1 })
  emit("plugins", { version: 2, moved, returned: 1 })
  emit("plugins", { version: 3, moved, by: "c1" })
  emit("plugins", { version: 4, moved, returned: 1, by: "c1" })
  emit("plugins", { version: 5, moved, by: "c2" })
  expect(carries().map(c => (c === undefined ? c : JSON.parse(c)))).toEqual([
    undefined,
    { moved, returned: 1 },
    undefined,
    { moved: [], returned: 1 },
    { moved, returned: 0 },
  ])
})

test("読み直す前の窓が運んだ知らせを、読んだ物に添える（形に合わなければ添えない）", async () => {
  const notice = { moved: [{ code: "W027", type: "ex2:flow", count: 2 }], returned: 1 } as const
  const server = fakeServer()
  server.carry(JSON.stringify(notice))
  const loading = server.host.load()
  server.emit("hello", { client: "c1" })
  expect((await loading).unreadableNotice).toEqual(notice)
  const broken = fakeServer()
  broken.carry("{")
  const again = broken.host.load()
  broken.emit("hello", { client: "c1" })
  expect((await again).unreadableNotice).toBeUndefined()
})

test("同じ流れで行ったアクションは、振った id と並べて、1 つのアクションバルクとして、つながりの id と順の番号を添えて常駐に送る", async () => {
  const { store, sent } = await connected()
  sent.length = 0
  place(store)
  place(store)
  await flush()
  place(store)
  await flush()
  const item = { action: "@matomezu/paper:item-place", on: { page: "p1" }, lang: "ja" }
  expect(sent.filter(x => x.url === "api/perform")).toEqual([
    expect.objectContaining({
      actions: [expect.objectContaining({ ...item, ids: ["n1"] }), expect.objectContaining({ ...item, ids: ["n2"] })],
      client: "c1",
      seq: 1,
      key: "k1",
    }),
    expect.objectContaining({ actions: [expect.objectContaining({ ids: ["n3"] })], seq: 2, key: "k2" }),
  ])
})

test("ほかから変わったブックの上で、まだ確かめられていない自分のアクションを行い直す。自分の番号が返ると確かめ終わり", async () => {
  const { store, emit } = await connected()
  place(store)
  await Promise.resolve()
  expect(itemsOf(store)).toEqual(["n1"])
  emit("changed", pageChangedOf(b1With("o1"), "p1", 2, { client: "c2", seq: 5 }))
  expect(itemsOf(store)).toEqual(["o1", "n1"])
  emit("changed", pageChangedOf(b1With("o1", "n1"), "p1", 3, { client: "c1", seq: 1 }))
  expect(itemsOf(store)).toEqual(["o1", "n1"])
  // 確かめ終わったアクションは、ほかから変わったブックの上でも行い直さない
  emit("changed", pageChangedOf(b1With("o1"), "p1", 4, { client: "c2", seq: 6 }))
  expect(itemsOf(store)).toEqual(["o1"])
})

test("ゴミ箱に入ったブックはゴミ箱へ分け、消したと届いたブックは一覧から外れる（ほかのブックは同じ値のまま）", async () => {
  const { store, emit } = await connected(fakeServer({ ...dataOf(SAMPLE_BOOKS.slice(0, 3)), settings: null }))
  const bin = {
    folderRole: "trash",
    id: TRASH_ID,
    lineup: [{ kind: "book", id: "b1", trashed: "2026-10-29T00:00:00.000Z", from: [HOME_ID] }],
  }
  emit("changed", { pages: [], folders: [{ id: TRASH_ID, folder: bin, version: 1 }], books: ["b1"] })
  expect("b1" in store.state.getState().books).toBe(false)
  expect(store.state.getState().trash.b1?.id).toBe("b1")
  emit("changed", removedOf(b1With()))
  expect("b1" in store.state.getState().trash).toBe(false)
  // ゴミ箱に入っていないブックも、ページとフォルダが消えたと届けば外れる
  const before = store.state.getState().books
  emit("changed", removedOf(SAMPLE_BOOKS[1]!))
  const after = store.state.getState().books
  expect(Object.keys(after)).toEqual(["b3"])
  expect(after.b3).toBe(before.b3 as Book)
  expect(store.state.getState().trash).toEqual({})
})

test("ページ 1 枚だけが変わった知らせでは、そのページだけが入れ替わり、同じブックのほかのページとほかのブックは同じ値のまま", async () => {
  const p2 = drawingPage("p2", { title: "ページ 2" })
  const two = testBook("b1", "2 ページ", [p1With(), p2])
  const { store, emit } = await connected(fakeServer({ ...dataOf([two, SAMPLE_BOOKS[1]!]), settings: null }))
  const before = store.state.getState().books
  emit("changed", pageChangedOf(testBook("b1", "2 ページ", [p1With("x"), p2]), "p1", 2))
  const after = store.state.getState().books
  expect(itemsOf(store)).toEqual(["x"])
  expect(pagesOf(after.b1 as Book)[0]).not.toBe(pagesOf(before.b1 as Book)[0]!)
  expect(pagesOf(after.b1 as Book)[1]).toBe(pagesOf(before.b1 as Book)[1]!)
  expect(after.b2).toBe(before.b2 as Book)
})

test("形の合わない知らせは捨て、あとの知らせは受け続ける", async () => {
  const { store, emit } = await connected()
  emit("changed", { pages: [{ version: 2 }], folders: [], books: ["b1"] })
  emit("changed", pageChangedOf(b1With("x"), "p1", 3))
  expect(itemsOf(store)).toEqual(["x"])
})

test("古い版の知らせは使わない（版はページごと。ブックのフォルダの版は進まない）", async () => {
  const { store, emit } = await connected()
  emit("changed", pageChangedOf(b1With("x"), "p1", 3))
  emit("changed", pageChangedOf(b1With("old"), "p1", 2))
  expect(itemsOf(store)).toEqual(["x"])
})

// ページ p1 のページメタだけの行（中身を持たない窓に、常駐が送る形）の知らせ
const p1MetaChanged = (version: number) => ({
  pages: [{ id: "p1", page: { ...pageMetaRowOf(p1With()) }, version }],
  folders: [],
  books: ["b1"],
})
const p1Held = (store: ReturnType<typeof newStore>) => isHeld(store.state.getState().pages.p1!)

// 中身を持つ物を名乗る窓の試し: ブック b1（ページ p1）と b2（ページ q1）を読み、b1 を開く。常駐は名乗られた物の中のページだけを返す
// （ready の前に、最初の名乗りの答えを待たずにしておく事）
async function holdingWindow(
  ready: (c: Awaited<ReturnType<typeof connected>>) => void = () => {},
  options: Parameters<typeof newStore>[0] = {},
) {
  const s = fakeServer({ ...holdRows, settings: null })
  s.answer.hold = entries => ({ status: 200, pages: holdRows.pages.filter(p => entries.includes(bookOfPage(p.id))) })
  const c = await connected(s, options)
  ready(c)
  await flush()
  return c
}
const b2Rows = testBook("b2", "B2", [drawingPage("q1")])
const holdRows = dataOf([b1With("x"), b2Rows])
const bookOfPage = (id: string) => (id === "q1" ? "b2" : "b1")
const heldOf = (store: ReturnType<typeof newStore>, id: string) => isHeld(store.state.getState().pages[id]!)

test("名乗る窓は、開いている物を常駐に名乗り、答えに無いページの中身をページメタだけにする", async () => {
  const { store, holds } = await holdingWindow()
  expect(holds()).toEqual([["c1", ["b1"]]])
  expect(heldOf(store, "p1")).toBe(true)
  expect(heldOf(store, "q1")).toBe(false)
  expect(itemsOf(store)).toEqual(["x"])
})

test("名乗りの答えを待つ間に開く物が変わったら、答えのあとに最新の組を名乗る", async () => {
  // b2 は別のブックスクリーンに開く（b1 も開いたまま）
  const { store, holds } = await holdingWindow(c => expect(c.store.actions.showBook("b2")).toBe(true))
  await flush()
  expect(holds()).toEqual([
    ["c1", ["b1"]],
    ["c1", ["b1", "b2"]],
  ])
  expect(heldOf(store, "q1")).toBe(true)
  expect(heldOf(store, "p1")).toBe(true)
})

test("名乗りの答えを待つ間に持つ物を増やしたら、その答えでは中身をページメタに戻さず、次の答えで戻す（開いたステージが消えない）", async () => {
  const lost: boolean[] = []
  const { store, holds } = await holdingWindow(c => {
    // 最初の答え（b1 だけ）が届く前に、b2 を開いて持つ物を増やす（URL の場所を当てはめたときと同じ）
    expect(c.store.actions.showBook("b2")).toBe(true)
    c.store.state.subscribe(() => lost.push(!heldOf(c.store, "q1")))
  })
  await flush()
  expect(holds().at(-1)).toEqual(["c1", ["b1", "b2"]])
  expect(lost.includes(true)).toBe(false)
  // 次の名乗りで b2 を手放せば、その答えで戻す
  const b2Screen = store.state
    .getState()
    .window.screens.find(sc =>
      (sc.stages?.stages ?? []).some(st => st.opened !== NOTHING_OPENED && st.opened.outermost.id === "b2"),
    )
  store.actions.closeScreen(b2Screen!.id)
  await flush()
  expect(holds().at(-1)).toEqual(["c1", ["b1"]])
  expect(heldOf(store, "q1")).toBe(false)
})

test("名乗りの答えより先に、常駐が中身ごと知らせたページは、答えに無くてもページメタに戻さない（知らせと答えは別の道で届く）", async () => {
  const { store, emit, answer, fail } = await holdingWindow()
  // 次の名乗りの答えを常駐が決めた後に q1 が変わって中身ごと知らされ、その知らせが答えより先に届く
  answer.hold = () => {
    emit("changed", { pages: [{ id: "q1", page: drawingPage("q1"), version: 5 }], folders: [], books: ["b2"] })
    return { status: 200, pages: holdRows.pages.filter(p => p.id === "p1") }
  }
  fail()
  emit("hello", { client: "c2" })
  await flush()
  expect(heldOf(store, "q1")).toBe(true)
})

test("名乗る窓は窓の id を添えて読む。つなぎ直して、名乗りの答えが読み直しより先に来ても、開いている物は中身のまま", async () => {
  const s = await holdingWindow()
  expect(s.dataUrls()).toEqual(["api/data?client=c1"])
  // 常駐は、名乗った b1 のページを中身ごと、ほかをページメタだけで返す
  s.answer.data = {
    ...holdRows,
    pages: holdRows.pages.map(p => (p.id === "q1" ? { ...p, page: pageMetaRowOf(p.page as AnyPage) } : p)),
    settings: null,
  }
  s.fail()
  s.emit("hello", { client: "c2" })
  await flush()
  expect(s.dataUrls().at(-1)).toBe("api/data?client=c2")
  expect(s.holds().at(-1)).toEqual(["c2", ["b1"]])
  expect(heldOf(s.store, "p1")).toBe(true)
  expect(itemsOf(s.store)).toEqual(["x"])
  expect(heldOf(s.store, "q1")).toBe(false)
})

test("中身を持たないブックも開け、開くと常駐に名乗り、答えで中身を持つ", async () => {
  const { store, holds } = await holdingWindow()
  expect(heldOf(store, "q1")).toBe(false)
  expect(store.actions.showBook("b2")).toBe(true)
  const opened = store.state
    .getState()
    .window.screens.flatMap(sc => sc.stages?.stages ?? [])
    .map(st => st.opened)
  expect(
    opened.some(o => o !== NOTHING_OPENED && o.outermost.id === "b2" && o.kind === "page" && o.page === "q1"),
  ).toBe(true)
  await flush()
  expect(holds().at(-1)).toEqual(["c1", ["b1", "b2"]])
  expect(heldOf(store, "q1")).toBe(true)
})

test("中身を持ったら行う事は、ステージの開いている物の中身が届いてから行い、届く前に開いている物が替われば行わない", async () => {
  const { store } = await holdingWindow()
  const ran: string[] = []
  // b2 を開いたステージで待つ（中身はまだ）。持っている b1 のステージなら今すぐ
  const b2 = store.actions.showBookStage("b2")
  store.actions.whenContentsHeld(b2, () => ran.push("first"))
  store.actions.whenContentsHeld(b2, () => ran.push("b2"))
  const b1 = store.actions.showBookStage("b1")
  store.actions.whenContentsHeld(b1, () => ran.push("b1"))
  expect(ran).toEqual(["b1"])
  await flush()
  expect(ran).toEqual(["b1", "b2"])
  // 届く前に開いている物が替わったら行わない
  const s2 = await holdingWindow()
  const at = s2.store.actions.showBookStage("b2")
  s2.store.actions.whenContentsHeld(at, () => ran.push("dropped"))
  s2.store.actions.openBook(at, "b1")
  await flush()
  expect(ran).toEqual(["b1", "b2"])
})

test("アセットを指すページは、常駐に id を引いてもらう（窓の表は変えない）。常駐が断ったら、窓が中身を持つページから探す", async () => {
  const asset = "a".repeat(64)
  const image = testPage(IMAGE, "i1", { asset, width: 3, height: 3 })
  const rows = dataOf([b1With("x"), testBook("b3", "B3", [image as AnyPage])])
  const s = fakeServer({ ...rows, settings: null })
  s.answer.hold = entries => ({
    status: 200,
    pages: rows.pages.filter(p => entries.includes(p.id) || entries.includes(p.id === "i1" ? "b3" : "b1")),
  })
  const c = await connected(s, {
    assetsHost: { put: bytes => s.host.putAsset(bytes), url: id => id, pages: a => s.host.assetPages(a) },
  })
  await flush()
  expect(heldOf(c.store, "i1")).toBe(false)
  expect(await c.store.assetPages(asset)).toEqual([])
  s.answer.assetPages = a => ({ status: 200, pages: a === asset ? ["i1"] : [] })
  expect(await c.store.assetPages(asset)).toEqual(["i1"])
  expect(heldOf(c.store, "i1")).toBe(false)
  s.answer.assetPages = () => ({ status: 500, pages: [] })
  expect(await c.store.assetPages(asset)).toEqual([])
  // 中身を一時に持てば、同じ物か比べられる
  const seen: unknown[] = []
  c.store.actions.withContentsOf(["i1"], pageOf => seen.push(pageOf("i1") === "none" ? "none" : "i1"))
  await flush()
  expect(seen).toEqual(["i1"])
})

test("開いていない物の中身を一時に頼むと、名乗りに足して中身を取り、届いたら行って手放す。持っていれば今すぐ行う", async () => {
  const { store, holds } = await holdingWindow()
  expect(heldOf(store, "q1")).toBe(false)
  const read: string[] = []
  store.actions.withContentsOf(["b2"], pageOf => {
    const page = pageOf("q1")
    read.push(page === "none" ? "none" : page.id)
  })
  expect(read).toEqual([])
  await flush()
  expect(read).toEqual(["q1"])
  expect(holds()).toContainEqual(["c1", ["b1", "b2"]])
  // 行ったら手放す（次の名乗りの答えで、ページメタに戻る）
  await flush()
  expect(holds().at(-1)).toEqual(["c1", ["b1"]])
  expect(heldOf(store, "q1")).toBe(false)
  store.actions.withContentsOf(["b1"], () => read.push("b1"))
  expect(read).toEqual(["q1", "b1"])
})

test("一時に頼んだ物が届いて行う事の 1 つが投げても、残りも行い、どれも手放す", async () => {
  const { store, holds } = await holdingWindow()
  const read: string[] = []
  store.actions.withContentsOf(["b2"], () => {
    throw new Error("落ちた")
  })
  store.actions.withContentsOf(["b2"], () => read.push("2 つ目"))
  expect(store.state.getState().askedContents).toEqual(["b2", "b2"])
  await flush().catch(() => {})
  expect(read).toEqual(["2 つ目"])
  expect(store.state.getState().askedContents).toEqual([])
  await flush()
  expect(holds().at(-1)).toEqual(["c1", ["b1"]])
})

test("名乗れなかったら、同じつながりでは送り直さず、つなぎ直した hello で名乗り直す", async () => {
  // 最初の名乗りの答えのあと、b2 を開いた名乗りが断られる
  const s = await holdingWindow(c => {
    c.answer.hold = () => ({ status: 404, pages: [] })
    c.store.actions.showBook("b2")
  })
  await flush()
  expect(s.holds().length).toBe(2)
  // 窓が変わっても、同じつながりでは送らない
  s.store.actions.showBook("b1")
  await flush()
  expect(s.holds().length).toBe(2)
  s.answer.hold = entries => ({ status: 200, pages: holdRows.pages.filter(p => entries.includes(bookOfPage(p.id))) })
  s.fail()
  s.emit("hello", { client: "c2" })
  await flush()
  expect(s.holds().at(-1)).toEqual(["c2", ["b1", "b2"]])
  expect(heldOf(s.store, "q1")).toBe(true)
})

test("読み直した世界でも、中身を持たないページはページメタだけにし、常駐が中身ごと知らせたページは中身を持つ", async () => {
  const s = await holdingWindow()
  s.answer.hold = () => null
  s.fail()
  s.emit("hello", { client: "c2" })
  await flush()
  expect(s.reads()).toBe(2)
  expect(heldOf(s.store, "q1")).toBe(false)
  s.emit("changed", { pages: [{ id: "q1", page: recordsOf(b2Rows).pages[0], version: 2 }], folders: [], books: ["b2"] })
  expect(heldOf(s.store, "q1")).toBe(true)
})

test("中身を持たないブックへの AI の変更は、画面の履歴に入れず、そのブックを開いて見えたら、見えたとだけ知らせる", async () => {
  const outcomes: unknown[] = []
  const s = await holdingWindow(undefined, { aiEditTicket: t => outcomes.push(t) })
  const q1 = recordsOf(b2Rows).pages[0]!
  s.emit("changed", {
    pages: [{ id: "q1", page: pageMetaRowOf({ ...q1, title: "AI" }), version: 2 }],
    folders: [],
    books: ["b2"],
    by: "ai",
    act: "a1",
    actions: ["@matomezu/paper:item-place"],
    client: "other",
  })
  expect(outcomes).toEqual([])
  // 中身が届いてから開く
  s.emit("changed", { pages: [{ id: "q1", page: { ...q1, title: "AI" }, version: 2 }], folders: [], books: ["b2"] })
  expect(s.store.actions.showBook("b2")).toBe(true)
  expect(outcomes).toEqual([{ act: "a1", places: ["q1"], outcome: "seen" }])
  expect(s.store.state.getState().history.b2?.undo ?? []).toEqual([])
})

test("ページメタだけの知らせは、版が新しいときだけ中身を置き換え、中身を持つ行は、同じ版のページメタだけの行を置き換える", async () => {
  const { store, emit } = await connected()
  emit("changed", pageChangedOf(b1With("x"), "p1", 3))
  // 名乗る前に出た、同じ版のページメタだけの知らせが遅れて届いても、中身を持つ行を残す
  emit("changed", p1MetaChanged(3))
  expect(p1Held(store)).toBe(true)
  emit("changed", p1MetaChanged(4))
  expect(p1Held(store)).toBe(false)
  emit("changed", pageChangedOf(b1With("y"), "p1", 4))
  expect(p1Held(store)).toBe(true)
  expect(itemsOf(store)).toEqual(["y"])
})

test("断られた（ack で確かめ終わり、変わったブックが来ない）アクションは画面から消える", async () => {
  const { store, emit } = await connected()
  place(store)
  emit("ack", { seq: 1, ok: false, reason: "refused" })
  expect(itemsOf(store)).toEqual([])
})

test("断られたアクションを入れた画面の履歴の段は捨て、performConfirmed は常駐の断りの理由を返す", async () => {
  const { store, emit } = await connected()
  const answer = store.actions.performConfirmed(
    "@matomezu/paper:item-place",
    { item: "@matomezu/box:shape-nest-box", at: { x: 0, y: 0 }, crowd: "push" },
    { page: "p1" },
  )
  await Promise.resolve()
  expect(store.state.getState().history.b1?.undo).toHaveLength(1)
  emit("ack", { seq: 1, ok: false, reason: "being-edited" })
  expect(await answer).toEqual({
    ok: false,
    reason: "being-edited",
    kind: NO_REFUSAL_KIND,
    permission: NO_DENIED_BY,
    by: "host",
  })
  expect(itemsOf(store)).toEqual([])
  expect(store.state.getState().history.b1?.undo).toEqual([])
})

test("行えたアクションの画面の履歴の段は残し、performConfirmed は行った結果を返す", async () => {
  const { store, emit } = await connected()
  const answer = store.actions.performConfirmed(
    "@matomezu/paper:item-place",
    { item: "@matomezu/box:shape-nest-box", at: { x: 0, y: 0 }, crowd: "push" },
    { page: "p1" },
  )
  await Promise.resolve()
  const id = itemsOf(store)[0] as string
  emit("changed", pageChangedOf(b1With(id), "p1", 2, { client: "c1", seq: 1 }))
  emit("ack", { seq: 1, ok: true, reason: "" })
  expect(await answer).toMatchObject({ ok: true })
  expect(store.state.getState().history.b1?.undo).toHaveLength(1)
})

test("自分のバルクの changed に載った結果と書庫の前と後を、そのバルクの答えに渡す", async () => {
  const { host, emit } = await connected()
  const done = { action: "@matomezu/base:entry-trash", args: { entry: "b1" }, ids: [], lang: "ja", now: "", today: "" }
  const answer = host.observe([done as never])
  await flush()
  const library = { pages: { p1: { before: { id: "p1" }, after: "none" } }, folders: {} }
  emit("changed", { pages: [], folders: [], books: [], client: "c1", seq: 1, results: [{}], library })
  expect(await answer).toEqual({ ok: true, results: [{}], library })
})

test("ack に載った書庫の前と後を行えた答えに、断りの種類と止めた認可ステップを断りの答えに渡す", async () => {
  const { host, emit } = await connected()
  const done = { action: "@matomezu/base:entry-trash", args: { entry: "b1" }, ids: [], lang: "ja", now: "", today: "" }
  const library = { pages: {}, folders: { b1: { before: { id: "b1" }, after: "none" } } }
  const ok = host.observe([done as never])
  await flush()
  emit("ack", { seq: 1, ok: true, reason: "", results: [{}], library })
  expect(await ok).toEqual({ ok: true, results: [{}], library })
  const ng = host.observe([done as never])
  await flush()
  emit("ack", { seq: 2, ok: false, reason: "denied", kind: "k", permission: "p" })
  expect(await ng).toEqual({ ok: false, reason: "denied", kind: "k", permission: "p" })
})

test("つなぎ直したら（2 度目の hello）、読み直した世界の上に確かめられていないアクションを出し、新しいつながりで同じ番号で送り直す", async () => {
  const s = await connected()
  place(s.store)
  await flush()
  s.fail()
  s.emit("hello", { client: "c9" })
  await flush()
  expect(s.reads()).toBe(2)
  expect(itemsOf(s.store)).toEqual(["n1"])
  expect(s.performs().map(p => [p.client, p.seq, p.key])).toEqual([
    ["c1", 1, "k1"],
    ["c9", 1, "k1"],
  ])
  s.emit("ack", { seq: 1, ok: true, reason: "" })
  expect(await resentOnReconnect(s, "c10")).toEqual([])
})

test("常駐を起動し直して、つなぎ直した窓の id が前と同じでも、答えの来なかったアクションを送り直す", async () => {
  const s = await connected()
  place(s.store)
  await flush()
  s.fail()
  s.emit("hello", { client: "c1" })
  await flush()
  expect(s.performs().map(p => [p.client, p.seq, p.key])).toEqual([
    ["c1", 1, "k1"],
    ["c1", 1, "k1"],
  ])
})

test("つなぎ直したときに読めなければ、少し待って読み直し、その間に変わったブックも出す", async () => {
  const s = await connected()
  s.fail()
  s.answer.read = () => 404
  s.emit("hello", { client: "c2" })
  await flush()
  expect(s.reads()).toBe(2)
  expect(itemsOf(s.store)).toEqual([])
  s.answer.read = () => 200
  s.answer.data = { ...dataOf([b1With("later")], { p1: 5 }), settings: null }
  s.tick()
  await flush()
  expect(s.reads()).toBe(3)
  expect(itemsOf(s.store)).toEqual(["later"])
  expect(s.logged().map(l => l[1])).toEqual([
    "lost the connection to the server",
    "reconnected as c2 (was c1): sending 0 actions again",
    "could not read the server again: NoServer",
    "took page p1 v5; the window had v1",
  ])
})

test("つなぎ直して読み直すと、常駐に無くなったブックは消える。読んでいる間に届いたブックは残す", async () => {
  const s = await connected()
  s.answer.data = { pages: [], folders: [], settings: null }
  s.fail()
  s.emit("hello", { client: "c2" })
  await flush()
  expect("b1" in s.store.state.getState().books).toBe(false)
  expect(s.logged().map(l => l[1])).toContain("removed page p1; the server does not have it")
  expect(s.logged().map(l => l[1])).toContain("removed folder b1; the server does not have it")
  s.emit("changed", changedOf(b1With("x"), 7))
  s.fail()
  s.emit("hello", { client: "c3" })
  s.emit("changed", changedOf(b1With("y"), 8))
  await flush()
  expect(itemsOf(s.store)).toEqual(["y"])
})

test("送れなかったアクションは消さず、切れている間の編集とまとめて、つながったら順に送る", async () => {
  const s = await connected()
  s.answer.perform = () => null
  place(s.store)
  await flush()
  s.fail()
  place(s.store)
  await flush()
  expect(s.performs()).toHaveLength(1) // 切れている間は送らない
  expect(itemsOf(s.store)).toEqual(["n1", "n2"])
  s.answer.perform = () => 200
  s.emit("hello", { client: "c2" })
  await flush()
  expect(
    s
      .performs()
      .slice(1)
      .map(p => [p.client, p.seq, p.key]),
  ).toEqual([
    ["c2", 1, "k1"],
    ["c2", 2, "k2"],
  ])
})

test("常駐が 5xx を返したアクションは、しばらくして送り直し、何度も返したら外してトーストで知らせる", async () => {
  const s = await connected()
  s.answer.perform = () => 500
  place(s.store)
  await flush()
  s.tick()
  await flush()
  expect(s.performs()).toHaveLength(2)
  s.tick()
  await flush()
  expect(s.performs()).toHaveLength(3)
  s.answer.perform = () => 200
  expect(await resentOnReconnect(s, "c9")).toEqual([])
  expect(itemsOf(s.store)).toEqual([])
  expect(s.store.state.getState().toasts).toMatchObject([{ kind: "warn", message: "An edit could not be saved" }])
})

test("断られたアクションは、つなぎ直しても送り直さない", async () => {
  const s = await connected()
  place(s.store)
  await flush()
  s.emit("ack", { seq: 1, ok: false, reason: "refused" })
  s.fail()
  s.emit("hello", { client: "c2" })
  await flush()
  expect(s.performs()).toHaveLength(1)
})

test("つながりが長く切れたままなら store に知らせ、つながったら戻す（一瞬切れただけなら知らせない）", async () => {
  const s = await connected()
  s.fail()
  s.emit("hello", { client: "c2" })
  s.tick()
  expect(s.store.state.getState().offline).toBe(false)
  s.fail()
  s.tick(OFFLINE_MS)
  expect(s.store.state.getState().offline).toBe(true)
  s.emit("hello", { client: "c3" })
  expect(s.store.state.getState().offline).toBe(false)
})

// ページもフォルダも変えない changed（設定・アノテーション・レコードだけを載せる）
const quiet = (more: object) => ({
  pages: [],
  folders: [],
  books: [],
  actions: [],
  annotations: {},
  records: [],
  window: "",
  ...more,
})

test("changed に載った設定で設定を入れ替える", async () => {
  const { store, emit } = await connected()
  emit("changed", quiet({ settings: { lang: "en", skin: "@matomezu/base:dark" } }))
  expect(store.state.getState().settings).toMatchObject({ lang: "en", skin: "@matomezu/base:dark" })
})

test("アノテーションの知らせで、そのページのアノテーションを入れ替える（空の並びなら無くす）", async () => {
  const { store, emit } = await connected()
  const list: Annotation[] = [{ id: "c1", annotation: "@matomezu/base:note", anchors: ["x"], props: {} }]
  emit("annotations", { page: "p1", annotations: list })
  expect(store.state.getState().annotations).toEqual({ p1: list })
  emit("annotations", { page: "p1", annotations: [] })
  expect(store.state.getState().annotations).toEqual({})
})

test("changed に載ったレコードと進めた番号を当て、レコードが変わったときだけ、添えた窓がこの窓かで最後にフォーカスされた窓かを入れる", async () => {
  const { store, emit } = await connected()
  const MAIL = "@matomezu/base:mail"
  const mail = (id: string, order: number) => ({
    id,
    mail: "@matomezu/base:letter",
    from: "a",
    sentAt: "t",
    props: { title: id, body: "" },
    order,
  })
  emit(
    "changed",
    quiet({
      records: [
        { subject: MAIL, id: "m1", record: mail("m1", 1), version: 1 },
        { subject: MAIL, id: "m2", record: mail("m2", 2), version: 1 },
      ],
      counters: { [MAIL]: { mail: 3 } },
      window: "c1",
    }),
  )
  expect(Object.keys(store.state.getState().records[MAIL] ?? {})).toEqual(["m1", "m2"])
  expect(store.state.getState().counters).toEqual({ [MAIL]: { mail: 3 } })
  expect(store.state.getState().lastWindow).toBe(true)
  // レコードの変わらない知らせは、最後にフォーカスされた窓を変えない
  emit("changed", quiet({ settings: {}, window: "c2" }))
  expect(store.state.getState().lastWindow).toBe(true)
  emit(
    "changed",
    quiet({
      records: [
        { subject: MAIL, id: "m3", record: mail("m3", 3), version: 1 },
        { subject: MAIL, id: "m1", record: "removed", version: 0 },
      ],
      counters: { [MAIL]: { mail: 4 } },
      window: "c2",
    }),
  )
  expect(Object.keys(store.state.getState().records[MAIL] ?? {})).toEqual(["m2", "m3"])
  expect(store.state.getState().counters).toEqual({ [MAIL]: { mail: 4 } })
  expect(store.state.getState().lastWindow).toBe(false)
})

test("読んでいる間に届いた新しい版の知らせは、読んだ古い版で消さない", async () => {
  let answer = (_: Response) => {}
  const listeners = new Map<string, (data: string) => void>()
  const host = serverClient({
    fetch: () => new Promise<Response>(r => (answer = r)),
    events: () => ({ on: (name, l) => listeners.set(name, l), onError: () => {}, close: () => {} }),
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
    now: () => 0,
  })
  const loading = host.load()
  listeners.get("hello")?.(JSON.stringify({ client: "c1" }))
  await Bun.sleep(0)
  // ページだけが版 3 に進み、ブックのフォルダは読んだ版のまま
  listeners.get("changed")?.(JSON.stringify(pageChangedOf(b1With("new"), "p1", 3)))
  answer(new Response(JSON.stringify({ ...dataOf([b1With("old")], { p1: 2 }), settings: null })))
  const { saved } = await loading
  expect(rawBooksOf(saved.pages, saved.folders)).toEqual([b1With("new")])
})

test("読んでいる間に届いたレコード・番号・設定・アノテーションの知らせは、読んだ世界の上に当て直し、消さない", async () => {
  let answer = (_: Response) => {}
  const listeners = new Map<string, (data: string) => void>()
  const host = serverClient({
    fetch: () => new Promise<Response>(r => (answer = r)),
    events: () => ({ on: (name, l) => listeners.set(name, l), onError: () => {}, close: () => {} }),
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
    now: () => 0,
  })
  const ROOM = "@matomezu/base:workroom"
  const loading = host.load()
  listeners.get("hello")?.(JSON.stringify({ client: "c1" }))
  await Bun.sleep(0)
  // 読んだ世界より後に足されたレコード（読んだ世界には無い）
  listeners.get("changed")?.(
    JSON.stringify(
      quiet({
        records: [{ subject: ROOM, id: "r1", record: { id: "r1" }, version: 1 }],
        counters: { [ROOM]: { room: 2 } },
        settings: { a: 1 },
      }),
    ),
  )
  listeners.get("annotations")?.(JSON.stringify({ page: "p1", annotations: [] }))
  answer(new Response(JSON.stringify({ ...dataOf([b1With()]), settings: null, records: {}, counters: {} })))
  const saved = await loading
  expect(saved.settings).toEqual({ a: 1 })
  const store = newStore({ books: [], saved: saved.saved, observe: bulk => host.observe(bulk) })
  host.connect(store)
  expect(Object.keys(store.state.getState().records[ROOM] ?? {})).toEqual(["r1"])
  expect(store.state.getState().counters).toEqual({ [ROOM]: { room: 2 } })
})

test("窓が見ているものと、窓がフォーカスされたことを、増やす番号を付けて知らせる。変わらなければ知らせない", async () => {
  const s = await connected()
  const view = (selection: string[]) => ({
    current: "book-screen",
    entry: { kind: "book", id: "b1" },
    page: "p1",
    mode: "edit",
    selection,
    stage: "s1",
    stages: [{ id: "s1", entry: { kind: "book", id: "b1" }, page: "p1", mode: "edit" }],
    canSplit: true,
  })
  const views = () => s.sent.filter(x => x.url === "api/view")
  expect(views()).toEqual([
    { url: "api/view", client: "c1", view: view([]), editLocks: {}, recordLocks: {}, focused: true, seq: 1 },
  ])
  s.store.actions.select("s1", ["x"])
  s.store.actions.resizeStage("s1", { w: 100, h: 100 })
  s.focus()
  expect(views().slice(1)).toEqual([
    { url: "api/view", client: "c1", view: view(["x"]), editLocks: {}, recordLocks: {}, focused: false, seq: 2 },
    { url: "api/view", client: "c1", view: view(["x"]), editLocks: {}, recordLocks: {}, focused: true, seq: 3 },
  ])
})

test("利用者が直している物（useEditLock）を、その物のあるページかブックごとにまとめて見ているものと一緒に知らせる。まとめた物が変わったときだけ知らせ、全部外したら空で知らせる", async () => {
  const s = await connected()
  const views = () => s.sent.filter(x => x.url === "api/view")
  s.store.setEditLock("a", { within: "p1", ids: ["n1"] })
  s.store.setEditLock("b", { within: "p1", ids: ["n1", "n2"] })
  expect(views().at(-1)).toMatchObject({ editLocks: { p1: ["n1", "n2"] }, seq: 3 })
  s.store.setEditLock("a", { within: "p1", ids: ["n1"] })
  expect(views()).toHaveLength(3)
  // 外しても、まとめた物が変わらなければ知らせない
  s.store.setEditLock("a", null)
  expect(views()).toHaveLength(3)
  s.store.setEditLock("b", null)
  expect(views().at(-1)).toMatchObject({ editLocks: {}, seq: 4 })
})

test("分けた窓は、ステージごとに見ているものを知らせ、もう分けられない", async () => {
  const s = await connected()
  s.store.actions.split("s1")
  expect(s.sent.at(-1)?.view).toEqual({
    current: "book-screen",
    entry: { kind: "book", id: "b1" },
    page: "p1",
    mode: "edit",
    selection: [],
    stage: "s1",
    stages: [
      { id: "s1", entry: { kind: "book", id: "b1" }, page: "p1", mode: "edit" },
      { id: "s2", page: null, mode: "edit" },
    ],
    canSplit: false,
  })
})

test("show が届いたら、言われたステージでブックを開き、カレントにする", async () => {
  const s = await connected()
  s.store.actions.split("s1")
  s.emit("show", { to: "book", book: "b1", stage: "s2" })
  const ws = screenOf(s.store.state.getState().window)
  expect(ws.current).toBe("s2")
  expect(ws.stages.map(st => openedEntry(st.opened)?.id ?? null)).toEqual(["b1", "b1"])
})

test("show の mode が print-preview なら、印刷プレビューで開く", async () => {
  const s = await connected()
  s.emit("show", { to: "book", book: "b1", mode: "print-preview" })
  expect(screenOf(s.store.state.getState().window).stages[0]?.mode.kind).toBe("print-preview")
  expect(s.sent.at(-1)?.view).toMatchObject({ mode: "print-preview" })
})

test("show の split は、そのステージを分けて右にできたステージに開く", async () => {
  const s = await connected()
  s.emit("show", { to: "book", book: "b1", split: true })
  const ws = screenOf(s.store.state.getState().window)
  expect(ws.stages.map(st => st.id)).toEqual(["s1", "s2"])
  expect(ws.current).toBe("s2")
  expect(openedEntry(ws.stages[1]?.opened)?.id).toBe("b1")
})

test("show の to が binder なら、ブックの外のバインダを名指したページで出す。常駐に知らせる view の entry はそのバインダ", async () => {
  const n1 = testBinder("n1", "発表", SLIDE, testPage(SLIDE, "n1a", { title: "表紙" }), testPage(SLIDE, "n1b"))
  const rows = worldRows([SAMPLE_BOOKS[0]!], [n1])
  const versioned = <T extends { id: string }>(list: readonly unknown[], key: "page" | "folder") =>
    (list as T[]).map(row => ({ id: row.id, [key]: row, version: 1 }))
  const s = await connected(
    fakeServer({ pages: versioned(rows.pages, "page"), folders: versioned(rows.folders, "folder"), settings: null }),
  )
  s.emit("show", { to: "binder", binder: "n1", page: "n1b" })
  expect(s.sent.at(-1)?.view).toMatchObject({ entry: { kind: "binder", id: "n1" }, page: "n1b" })
  const stage = (s.sent.at(-1) as { view: { stage: string } }).view.stage
  s.emit("show", { to: "binder", binder: "n1", page: "n1a", stage })
  expect(s.sent.at(-1)?.view).toMatchObject({ entry: { kind: "binder", id: "n1" }, page: "n1a", stage })
})

test("show の to が page なら、ブックの外のページを出す（窓に・言われたステージに・分けて右に）。常駐に知らせる view の entry はそのページ", async () => {
  const rows = worldRows([SAMPLE_BOOKS[0]!], [drawingPage("h1", { title: "外" })])
  const versioned = <T extends { id: string }>(list: readonly unknown[], key: "page" | "folder") =>
    (list as T[]).map(row => ({ id: row.id, [key]: row, version: 1 }))
  const s = await connected(
    fakeServer({ pages: versioned(rows.pages, "page"), folders: versioned(rows.folders, "folder"), settings: null }),
  )
  const outermosts = () =>
    s.store.state
      .getState()
      .window.screens.flatMap(sc => ("stages" in sc ? (sc.stages?.stages ?? []) : []))
      .map(st => openedEntry(st.opened) ?? null)
  s.emit("show", { to: "page", page: "h1" })
  expect(outermosts()).toContainEqual({ kind: "page", id: "h1" })
  expect(s.sent.at(-1)?.view).toMatchObject({ entry: { kind: "page", id: "h1" }, page: "h1" })
  const stage = (s.sent.at(-1) as { view: { stage: string } }).view.stage
  s.emit("show", { to: "book", book: "b1", stage })
  expect(s.sent.at(-1)?.view).toMatchObject({ entry: { kind: "book", id: "b1" } })
  s.emit("show", { to: "page", page: "h1", stage })
  expect(s.sent.at(-1)?.view).toMatchObject({ entry: { kind: "page", id: "h1" }, stage })
  s.emit("show", { to: "page", page: "h1", split: true })
  const { view } = s.sent.at(-1) as { view: { stage: string; stages: { id: string; entry?: unknown }[] } }
  expect(view.stage).not.toBe(stage)
  expect(view.stages.map(st => st.entry)).toEqual([
    { kind: "page", id: "h1" },
    { kind: "page", id: "h1" },
  ])
})

test("画面が見つけた warning は、つながりの id を添えて常駐に知らせ、つなぎ直すたびに知らせ直す", async () => {
  const { host, sent, emit } = await connected()
  const w016 = { code: "W016" as const, plugin: "acme", params: { widget: "acme:w", target: "acme:x", slot: "top" } }
  host.reportWarnings([w016])
  emit("hello", { client: "c2" })
  await Promise.resolve()
  expect(sent.filter(x => x.url === "api/warnings")).toEqual([
    { url: "api/warnings", client: "c1", warnings: [w016] },
    { url: "api/warnings", client: "c2", warnings: [w016] },
  ])
})

test("ブックに触れた時刻は、読んだ一覧と touched の知らせで持ち、store に入れる（古い知らせでは戻さない）", async () => {
  const server = fakeServer({
    ...dataOf([SAMPLE_BOOKS[0]!]),
    settings: null,
    touched: { b1: "2026-10-27T01:00:00Z" },
  })
  const { store, emit } = await connected(server)
  expect(store.state.getState().touched).toEqual({ b1: "2026-10-27T01:00:00Z" })
  emit("touched", { book: "unsaved", at: "2026-10-27T02:00:00Z" })
  emit("touched", { book: "b1", at: "2026-10-27T00:00:00Z" })
  expect(store.state.getState().touched).toEqual({ b1: "2026-10-27T01:00:00Z", unsaved: "2026-10-27T02:00:00Z" })
})

test("切れている間に書き残した事は、つなぎ直してから新しいつながりの id で常駐のログに送る", async () => {
  const s = await connected()
  s.fail()
  expect(s.logged()).toEqual([])
  s.emit("hello", { client: "c2" })
  await flush()
  expect(s.logged()).toEqual([
    ["c2", "lost the connection to the server"],
    ["c2", "reconnected as c2 (was c1): sending 0 actions again"],
  ])
})

test("常駐のログに送れない（5xx）行は、つなぎ直したときに一緒に送る。4xx なら捨てる。読み直した版が画面の版より古ければ画面の版を残す", async () => {
  const s = await connected()
  s.answer.log = () => 400
  s.emit("changed", pageChangedOf(b1With("x"), "p1", 3))
  s.emit("changed", pageChangedOf(b1With("x"), "p1", 1))
  s.answer.log = () => 500
  s.emit("changed", pageChangedOf(b1With("old"), "p1", 2))
  await flush()
  s.answer.log = () => 200
  s.fail()
  s.emit("hello", { client: "c2" })
  await flush()
  expect(itemsOf(s.store)).toEqual(["x"])
  expect(s.logged().slice(2)).toEqual([
    ["c2", "kept page p1 v3; the notice had v2"],
    ["c2", "lost the connection to the server"],
    ["c2", "reconnected as c2 (was c1): sending 0 actions again"],
    ["c2", "kept page p1 v3; the server has v1"],
  ])
})

test("知らせが QUIET_MS 届かなければ、黙って切れたとみて閉じてつなぎ直し、読み直してアクションを送り直す", async () => {
  const s = await connected()
  s.answer.perform = () => null
  place(s.store)
  await flush()
  s.answer.perform = () => 200
  s.answer.data = { ...dataOf([b1With("ai")], { p1: 2 }), settings: null }
  s.tick(QUIET_MS)
  expect([s.opened(), s.closed()]).toEqual([2, 1])
  // つなぎ直したつながりが hello を返さなければ、また閉じてつなぎ直す（ログは 1 度だけ）
  s.tick(QUIET_MS)
  expect([s.opened(), s.closed()]).toEqual([3, 2])
  s.emit("hello", { client: "c2" })
  await flush()
  expect(s.reads()).toBe(2)
  expect(itemsOf(s.store)).toEqual(["ai", "n1"])
  expect(s.performs().map(p => p.client)).toEqual(["c1", "c2"])
  // 新しい版の p1 は、読み直しより先に、つなぎ直して名乗った答えで届く
  expect(s.logged().map(l => l[1])).toEqual([
    "no event for 60s; connecting again",
    "reconnected as c2 (was c1): sending 1 actions again",
  ])
})

test("keep などの知らせが届くたびに、黙って切れたとみるまでの待ちを始め直す", async () => {
  const s = await connected()
  expect([s.scheduled(QUIET_MS), s.waiting(QUIET_MS)]).toEqual([1, 1])
  s.emit("keep", {})
  s.emit("keep", {})
  expect([s.scheduled(QUIET_MS), s.waiting(QUIET_MS)]).toEqual([3, 1])
  expect(s.opened()).toBe(1)
  // 止めると見張りも止まる
  s.stop()
  expect(s.waiting(QUIET_MS)).toBe(0)
})

test("つなぎ直したら、見ているものを新しいつながりの id で知らせ直す", async () => {
  const s = await connected()
  s.fail()
  s.emit("hello", { client: "c2" })
  await flush()
  expect(s.sent.filter(x => x.url === "api/view").map(x => x.client)).toEqual(["c1", "c2"])
})

test("フォーカスされたとき、壁時計で QUIET_MS 何も届いていなければ、待ちを待たずにつなぎ直す", async () => {
  const s = await connected()
  s.pass(QUIET_MS - 1)
  s.focus()
  expect(s.opened()).toBe(1)
  s.emit("keep", {})
  s.pass(QUIET_MS)
  s.focus()
  expect([s.opened(), s.closed()]).toEqual([2, 1])
  expect(s.logged().map(l => l[1])).toEqual([])
  s.emit("hello", { client: "c2" })
  await flush()
  expect(s.reads()).toBe(2)
  expect(s.logged().map(l => l[1])).toEqual([
    "no event for 60s by the clock; connecting again",
    "reconnected as c2 (was c1): sending 0 actions again",
  ])
})

test("コントロールセンターがカレントスクリーンの間は、見ているものを current と hidden に分けて知らせる", async () => {
  const s = await connected()
  showCenter(s.store)
  expect(s.sent.at(-1)?.view).toEqual({
    current: "plain-screen",
    hidden: {
      entry: { kind: "book", id: "b1" },
      page: "p1",
      mode: "edit",
      selection: [],
      stage: "s1",
      stages: [{ id: "s1", entry: { kind: "book", id: "b1" }, page: "p1", mode: "edit" }],
      canSplit: true,
    },
  })
})

test("AI の変更を見た・見られず消えた知らせは、1 つずつ常駐に送る。送れない・5xx なら溜めて次に送るときに順に送り直し、4xx なら捨てる", async () => {
  const s = await connected()
  const seen = (act: string) => ({ act, places: ["p1"], outcome: "seen" }) as const
  s.host.reportAIEditTicket(seen("a1"))
  await flush()
  expect(s.tickets()).toEqual([seen("a1")])
  s.answer.tickets = () => 500
  s.host.reportAIEditTicket(seen("a2"))
  await flush()
  s.answer.tickets = () => null
  s.host.reportAIEditTicket(seen("a3"))
  await flush()
  expect(s.tickets().map(t => t.act)).toEqual(["a1", "a2", "a2"])
  s.answer.tickets = () => 400
  s.host.reportAIEditTicket(seen("a4"))
  await flush()
  s.answer.tickets = () => 200
  s.host.reportAIEditTicket(seen("a5"))
  await flush()
  expect(s.tickets().map(t => t.act)).toEqual(["a1", "a2", "a2", "a2", "a3", "a4", "a5"])
})

test("参加者の最後に呼ばれた時刻の知らせは、新しい物だけを使い、同じか古い物は捨てる", async () => {
  const s = await connected()
  const calls = () => s.store.state.getState().participantCalls
  s.emit("participant-calls", { participant: "p1", at: "2026-11-09T10:00:00Z" })
  s.emit("participant-calls", { participant: "p1", at: "2026-11-09T09:00:00Z" })
  s.emit("participant-calls", { participant: "p1", at: "2026-11-09T10:00:00Z" })
  expect(calls()).toEqual({ p1: "2026-11-09T10:00:00Z" })
  s.emit("participant-calls", { participant: "p1", at: "2026-11-09T11:00:00Z" })
  s.emit("participant-calls", { participant: "p2", at: "2026-11-09T08:00:00Z" })
  expect(calls()).toEqual({ p1: "2026-11-09T11:00:00Z", p2: "2026-11-09T08:00:00Z" })
})

test("準備中でない参加者の知らせは、同じ id を重ねて持たない", async () => {
  const s = await connected()
  const ready = () => s.store.state.getState().participantReady
  expect(ready()).toEqual([])
  s.emit("participant-ready", { participant: "p1" })
  s.emit("participant-ready", { participant: "p1" })
  s.emit("participant-ready", { participant: "p2" })
  expect(ready()).toEqual(["p1", "p2"])
})

// 画面だけの口 1 つを試すホストクライアント: path（既定は外す口 api/screen-plugins/remove）に answer を返し（null ならつながらない）、頼まれた本文と読み直した数を残す。
// 常駐と同じく、JSON の本文でない書く頼みは 415 で断る（internal/server の sameOrigin）
function removing(answer: { status: number; body: unknown } | null, path = "api/screen-plugins/remove") {
  const sent: unknown[] = []
  let reloads = 0
  const host = serverClient({
    fetch: async (url, init) => {
      if (url !== path) throw new Error(`unexpected ${url}`)
      if (new Headers(init?.headers).get("Content-Type") !== "application/json")
        return new Response("", { status: 415 })
      sent.push(JSON.parse(String(init?.body)))
      if (!answer) throw new TypeError("Failed to fetch")
      return new Response(JSON.stringify(answer.body), { status: answer.status })
    },
    events: () => ({ on: () => {}, onError: () => {}, close: () => {} }),
    focused: () => false,
    onFocus: () => () => {},
    visible: () => true,
    onVisible: () => () => {},
    importModule: async () => ({}),
    addStyle: () => {},
    reload: () => {
      reloads++
    },
    later: () => () => {},
    newKey: () => "k",
    carried: () => undefined,
    now: () => 0,
  })
  return { host, sent, reloads: () => reloads }
}

test("組み込めなかった追加プラグインを外すと頼み、全部外せたら窓を読み直して removed", async () => {
  const { host, sent, reloads } = removing({ status: 200, body: { ok: true } })
  expect(await host.removeScreenPlugins(["ex2", "ex3"])).toEqual({ state: "removed" })
  expect(sent).toEqual([{ ids: ["ex2", "ex3"] }])
  expect(reloads()).toBe(1)
})

test("外せなかった物があれば、その id と理由で refused（読み直さない）。つながらなければ unreachable、常駐が断れば E405", async () => {
  const refused = removing({ status: 200, body: { ok: false, id: "ex3", reason: "busy" } })
  expect(await refused.host.removeScreenPlugins(["ex2", "ex3"])).toEqual({
    state: "refused",
    id: "ex3",
    reason: "busy",
  })
  expect(refused.reloads()).toBe(0)
  expect(await removing(null).host.removeScreenPlugins(["ex2"])).toEqual({ state: "unreachable" })
  await expect(removing({ status: 403, body: {} }).host.removeScreenPlugins(["ex2"])).rejects.toMatchObject({
    code: "E405",
  })
})

test("読めない物のフォルダの直下の物を完全に消すと頼み、直下に無ければ not-inside。常駐が断るか、つながらなければ E407", async () => {
  const purged = removing({ status: 200, body: { ok: true } }, "api/unreadable/purge")
  expect(await purged.host.purgeUnreadable("p1")).toBe(PURGED)
  expect(purged.sent).toEqual([{ id: "p1" }])
  expect(purged.reloads()).toBe(0)
  const away = removing({ status: 200, body: { ok: false, reason: "not-inside" } }, "api/unreadable/purge")
  expect(await away.host.purgeUnreadable("p1")).toBe(NOT_INSIDE)
  for (const answer of [{ status: 403, body: {} }, null])
    await expect(removing(answer, "api/unreadable/purge").host.purgeUnreadable("p1")).rejects.toMatchObject({
      code: "E407",
    })
})

test("無効にしたら移る物を数えてもらい、移る物の並びか、読めない物のフォルダが形に合わなければ BROKEN。常駐が断るか、つながらなければ E408", async () => {
  const moved = { id: "p1", kind: "page", holder: "b1", code: "W027", type: "ex2:flow" } as const
  const asked = removing({ status: 200, body: { ok: true, moved: [moved], stops: ["ex3"] } }, "api/unreadable/if-off")
  expect(await asked.host.movedIfOff(["ex2"])).toEqual({ moved: [moved], stops: ["ex3"] })
  expect(asked.sent).toEqual([{ ids: ["ex2"] }])
  const broken = removing({ status: 200, body: { ok: false, reason: "broken" } }, "api/unreadable/if-off")
  expect(await broken.host.movedIfOff(["ex2"])).toEqual({ moved: BROKEN, stops: [] })
  for (const answer of [{ status: 500, body: {} }, null])
    await expect(removing(answer, "api/unreadable/if-off").host.movedIfOff(["ex2"])).rejects.toMatchObject({
      code: "E408",
    })
})

test("closeEvents は知らせのつながりを閉じる", async () => {
  const server = fakeServer()
  const loading = server.host.load()
  server.emit("hello", { client: "c1" })
  await loading
  const before = server.closed()
  server.host.closeEvents()
  expect(server.closed()).toBe(before + 1)
})

// 版 version・データの形 dataVersion の常駐から読んで作った store
async function connectedTo(version: string, dataVersion: number) {
  const server = fakeServer()
  const loading = server.host.load()
  server.emit("hello", { client: "c1", build: { version, dataVersion } })
  const saved = await loading
  const store = newStore({ books: [], saved: saved.saved, observe: bulk => server.host.observe(bulk) })
  const stop = server.host.connect(store)
  return { ...server, store, stop }
}

test("つなぎ直した常駐が同じ版なら、古い版の知らせを出さない", async () => {
  const s = await connectedTo("1.0.0", 7)
  s.fail()
  s.emit("hello", { client: "c2", build: { version: "1.0.0", dataVersion: 7 } })
  await flush()
  expect(s.store.state.getState().staleBuild).toBeNull()
})

test("つなぎ直した常駐が版だけ違えば、古い版の知らせを出し、確かめられていないアクションは同じ版のときと同じく送り直す", async () => {
  const s = await connectedTo("1.0.0", 7)
  place(s.store)
  await flush()
  s.fail()
  s.emit("hello", { client: "c2", build: { version: "1.0.1", dataVersion: 7 } })
  await flush()
  expect(s.store.state.getState().staleBuild).toEqual({
    from: { version: "1.0.0", dataVersion: 7 },
    to: { version: "1.0.1", dataVersion: 7 },
    dropped: 0,
  })
  expect(s.reads()).toBe(2)
  expect(s.performs().map(p => p.client)).toEqual(["c1", "c2"])
})

test("つなぎ直した常駐がデータの形も違えば、確かめられていないアクションを送らずに捨ててその数を知らせ、読み直さない", async () => {
  const s = await connectedTo("1.0.0", 7)
  place(s.store)
  await flush()
  s.fail()
  s.emit("hello", { client: "c2", build: { version: "1.0.1", dataVersion: 8 } })
  await flush()
  expect(s.store.state.getState().staleBuild?.dropped).toBe(1)
  expect(s.reads()).toBe(1)
  expect(s.performs().map(p => p.client)).toEqual(["c1"])
  // 読み込み直すまで、新しいアクションは断り、アクションでない書き込みの頼みも送らない
  expect(place(s.store)).toMatchObject({ ok: false, kind: "stale-build" })
  expect(await s.host.removeScreenPlugins(["ex2"])).toEqual({ state: "unreachable" })
})

test("つなぎ直した常駐が版もデータの形も同じで、配る画面の印だけ違えば、古い版の知らせを出し、アクションは捨てずに送り直す", async () => {
  const server = fakeServer()
  const loading = server.host.load()
  server.emit("hello", { client: "c1", build: { version: "dev", dataVersion: 7, web: "aaa" } })
  const saved = await loading
  const store = newStore({ books: [], saved: saved.saved, observe: bulk => server.host.observe(bulk) })
  server.host.connect(store)
  place(store)
  await flush()
  server.fail()
  server.emit("hello", { client: "c2", build: { version: "dev", dataVersion: 7, web: "bbb" } })
  await flush()
  expect(store.state.getState().staleBuild).toEqual({
    from: { version: "dev", dataVersion: 7, web: "aaa" },
    to: { version: "dev", dataVersion: 7, web: "bbb" },
    dropped: 0,
  })
  expect(server.performs().map(p => p.client)).toEqual(["c1", "c2"])
})

test("画面の印を片方の常駐しか持たなければ、画面の印は比べない", async () => {
  const s = await connectedTo("dev", 7)
  s.fail()
  s.emit("hello", { client: "c2", build: { version: "dev", dataVersion: 7, web: "bbb" } })
  await flush()
  expect(s.store.state.getState().staleBuild).toBeNull()
})

test("新しい版を確かめる頼みは JSON の本文で送り、答えの結果を返す", async () => {
  const status = { state: "newer", version: "1.0.0", latest: "1.0.1", checkedAt: "2026-11-22T00:00:00Z" }
  const { host, sent } = removing({ status: 200, body: status }, "api/update/check")
  await host.checkUpdate()
  expect(sent).toEqual([{}])
})

test("常駐が組んだこのホストの有効のプラグインと追加プラグインの版を、つないだ store に入れる（常駐が組まなければ入れない）", async () => {
  const enabled = [
    { id: "@matomezu/base", version: "1.4.0" },
    { id: "ex1", version: "0.2.0" },
  ]
  const data = {
    ...dataOf([SAMPLE_BOOKS[0]!]),
    settings: null,
    plugins: [
      { id: "ex1", version: "0.2.0", ui: "api/plugins/0/ui.js" },
      { id: "ex2", version: "1.0.0-beta.1", ui: "api/plugins/1/ui.js", disabled: true },
    ],
    enabledPlugins: enabled,
  }
  const s = await connected(fakeServer(data))
  expect(s.store.state.getState().hostPlugins).toEqual({ enabled, versions: { ex1: "0.2.0", ex2: "1.0.0-beta.1" } })
  const none = await connected()
  expect(none.store.state.getState().hostPlugins).toBeNull()
})

test("ほかのホストの様子の知らせは store に入れ、頼みはその口に JSON の本文で送る", async () => {
  const s = await connected()
  const peers = {
    paired: [
      {
        hostId: "b".repeat(64),
        label: "win-lan",
        userLabel: "win-lan",
        state: "connected",
        addr: "192.168.11.20:7240",
        name: "win-lan",
      },
    ],
    found: [],
    requests: [],
    pairing: { phase: "waiting", addr: "192.168.11.20:7240", code: "482913" },
  }
  s.emit("host-peers", peers)
  expect(s.store.state.getState().hostPeers).toEqual(peers as never)
  const { host, sent } = removing({ status: 200, body: { ok: true } }, "api/hosts/pair")
  await host.askHosts({ kind: "pair", addr: "192.168.11.20:7240", manual: true })
  expect(sent).toEqual([{ addr: "192.168.11.20:7240", manual: true }])
  const refused = removing({ status: 409, body: {} }, "api/hosts/port")
  await expect(refused.host.askHosts({ kind: "repick-port" })).rejects.toThrow("E413")
  const notStopped = removing({ status: 409, body: {} }, "api/hosts/wsl-proxy")
  await expect(notStopped.host.askHosts({ kind: "restart-wsl-proxy" })).rejects.toThrow("E413")
})

test("つながったあとで知らせが切れ、このブラウザの画面 cookie が取り消されていれば、窓を読み込み直す（開き方の案内になる）。ただ切れただけなら読み込み直さない", async () => {
  const s = await connected()
  s.fail()
  await flush()
  expect(s.reloads()).toBe(0)
  s.answer.cookie = () => false
  s.fail()
  await flush()
  expect(s.reloads()).toBe(1)
})

test("ビジターの窓（hello の役が visitor）は、役を名乗り、見ているもの・warning・ログを常駐に送らない（名乗りは送る）", async () => {
  const server = fakeServer()
  const loading = server.host.load()
  server.emit("hello", { client: "c1", role: "visitor" })
  const saved = await loading
  expect(server.host.role()).toBe("visitor")
  const store = newStore({ books: [], saved: saved.saved, actor: VISITOR })
  server.host.connect(store)
  server.host.reportWarnings([
    { code: "W016" as const, plugin: "acme", params: { widget: "acme:w", target: "acme:x", slot: "top" } },
  ])
  server.answer.data = { pages: [], folders: [], settings: null }
  server.fail()
  server.emit("hello", { client: "c2", role: "visitor" })
  await flush()
  const urls = new Set(server.sent.map(x => x.url))
  expect(urls.has("api/hold")).toBe(true)
  for (const url of ["api/view", "api/warnings", "api/log", "api/perform"]) expect(urls.has(url)).toBe(false)
})

test("役を名乗らない hello の窓は、利用者の窓", async () => {
  const s = await connected()
  expect(s.host.role()).toBe("user")
})
