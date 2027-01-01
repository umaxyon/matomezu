// 常駐とつなぐホストクライアント（server.ts）: 中身を持つ物を名乗る窓: 名乗りと答え、ページメタだけのページ、一時に頼む中身、アセットを指すページ
import { expect, test } from "bun:test"
import { isHeld, pageMetaRowOf } from "../../web/src/core/folders"
import { recordsOf } from "../../web/src/core/folders-books"
import type { AnyPage } from "../../web/src/core/schema/book"
import { NOTHING_OPENED } from "../../web/src/core/stage"
import { RETRY_MS } from "../../web/src/host-client/send-queue"
import { drawingPage, IMAGE, testBook, testPage } from "../lineup"
import type { newStore } from "../support"
import { b1With, connected, dataOf, fakeServer, flush, itemsOf, p1With, pageChangedOf } from "./fake-server"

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

test("名乗れなかったら、名乗っている間のまま少し待ち、同じつながりで名乗り直す", async () => {
  // 最初の名乗りの答えのあと、b2 を開いた名乗りが断られる
  const s = await holdingWindow(c => {
    c.answer.hold = () => ({ status: 404, pages: [] })
    c.store.actions.showBook("b2")
  })
  await flush()
  expect(s.holds().length).toBe(2)
  expect(s.logged()).toEqual([
    ["c1", `could not hold 2 entries and 0 records as c1: status 404; asking again in ${RETRY_MS}ms`],
  ])
  // 待つ間は、窓が変わっても送らない
  s.store.actions.showBook("b1")
  await flush()
  expect(s.holds().length).toBe(2)
  s.answer.hold = entries => ({ status: 200, pages: holdRows.pages.filter(p => entries.includes(bookOfPage(p.id))) })
  s.tick(RETRY_MS)
  await flush()
  expect(s.holds().at(-1)).toEqual(["c1", ["b1", "b2"]])
  expect(heldOf(s.store, "q1")).toBe(true)
  // 答えのあった名乗りは、答えが遅いとは書かない
  s.tick()
  await flush()
  expect(s.logged().length).toBe(1)
})

test("起動し直した常駐が前と同じ窓の id を振っても、開いている物を名乗り直す（答えを待つ間に替わったときも）", async () => {
  const s = await holdingWindow()
  s.fail()
  s.emit("hello", { client: "c1" })
  await flush()
  expect(s.holds()).toEqual([
    ["c1", ["b1"]],
    ["c1", ["b1"]],
  ])
  // b2 も開いて名乗り、その答えを待つ間に替わる
  s.store.actions.showBook("b2")
  s.fail()
  s.emit("hello", { client: "c1" })
  await flush()
  expect(s.holds().slice(2)).toEqual([
    ["c1", ["b1", "b2"]],
    ["c1", ["b1", "b2"]],
  ])
  expect(itemsOf(s.store)).toEqual(["x"])
})

test("名乗れずに待つ間につなぎ直したら、待ったあと新しいつながりで名乗る", async () => {
  const s = await holdingWindow(c => {
    c.answer.hold = () => null
    c.store.actions.showBook("b2")
  })
  await flush()
  expect(s.logged()).toEqual([
    ["c1", `could not hold 2 entries and 0 records as c1: Failed to fetch; asking again in ${RETRY_MS}ms`],
  ])
  s.answer.hold = entries => ({ status: 200, pages: holdRows.pages.filter(p => entries.includes(bookOfPage(p.id))) })
  s.fail()
  s.emit("hello", { client: "c2" })
  await flush()
  s.tick(RETRY_MS)
  await flush()
  expect(s.holds().at(-1)).toEqual(["c2", ["b1", "b2"]])
  expect(heldOf(s.store, "q1")).toBe(true)
})

test("名乗れずに待つ間につながりが切れたら、待ったあとは名乗らず、つなぎ直した hello で名乗る", async () => {
  const s = await holdingWindow(c => {
    c.answer.hold = () => null
    c.store.actions.showBook("b2")
  })
  await flush()
  expect(s.holds().length).toBe(2)
  s.fail()
  for (let i = 0; i < 3; i++) {
    s.tick(RETRY_MS)
    await flush()
  }
  expect(s.holds().length).toBe(2)
  expect(s.logged().length).toBe(1)
  s.answer.hold = entries => ({ status: 200, pages: holdRows.pages.filter(p => entries.includes(bookOfPage(p.id))) })
  s.emit("hello", { client: "c2" })
  await flush()
  expect(s.holds().at(-1)).toEqual(["c2", ["b1", "b2"]])
  expect(heldOf(s.store, "q1")).toBe(true)
})

test("読み直した状態でも、中身を持たないページはページメタだけにし、常駐が中身ごと知らせたページは中身を持つ", async () => {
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
