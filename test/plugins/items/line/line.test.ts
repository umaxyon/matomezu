// 線のアクション（line-connect・line-update）と、線と形の決まり（組ごとの間隔・消すと線も消える・引けなくなった区間・関係の検査）

import { expect, test } from "bun:test"
import { USER } from "../../../../web/src/core/actor"
import { pagesOf } from "../../../../web/src/core/book"
import { checkBooks } from "../../../../web/src/core/book-read"
import { buildCoreCatalog } from "../../../../web/src/core/core-catalog"
import { NO_CONTROL_CENTER } from "../../../../web/src/core/def/action"
import { perform } from "../../../../web/src/core/perform"
import { shapesOf } from "../../../../web/src/core/placed"
import type { Book } from "../../../../web/src/core/schema/book"
import { portAreasOf, rectsOf } from "../../../../web/src/plugins/base"
import { ownSettings } from "../../../../web/src/plugins/base/book-settings"
import { GAP } from "../../../../web/src/plugins/base/place/push"
import { alignedEndsOf, routeInputOf } from "../../../../web/src/plugins/items/line/drawn"
import { elbowAt, usesLines } from "../../../../web/src/plugins/items/line/line"
import { CAPTION_GAP, LINK_GAP, linesOf } from "../../../../web/src/plugins/items/line/placed"
import { BUILTIN_PARTS, CORE_CATALOG, NAMING, sequence, sizedStore } from "../../../support"

const ready = () => sizedStore()
type Store = ReturnType<typeof ready>
const book = (store: Store) => store.state.getState().books.b1 as Book
const page = (store: Store) => pagesOf(book(store))[0]!
const shape = (store: Store, id: string) => shapesOf(page(store)).find(i => i.id === id)!
const lines = (store: Store) => linesOf(page(store))
const place = (store: Store, x: number, y: number, item = "@matomezu/box:shape-nest-box") =>
  store.actions.perform(
    "@matomezu/paper:item-place",
    { item, at: { x, y }, ...(item === "@matomezu/box:shape-nest-box" ? { w: 100, h: 64 } : {}) },
    { page: "p1" },
  )
const connect = (store: Store, from: string, to: string, props: Record<string, unknown> = {}) =>
  store.actions.perform("@matomezu/line:line-connect", { from, to, props }, { page: "p1" })
const update = (store: Store, line: string, props: Record<string, unknown>) =>
  store.actions.perform("@matomezu/line:line-update", { line, props }, { page: "p1" })

test("線を引くと、ページの items に id・item・from・to・props の並びで残り、線の id を返す", () => {
  const store = ready()
  place(store, 100, 100)
  place(store, 400, 100)
  const done = connect(store, "n1", "n2", { endHead: "arrow" })
  expect(done).toMatchObject({ ok: true, result: { line: "n3" } })
  expect(lines(store)).toEqual([
    { id: "n3", item: "@matomezu/line:connector-line", from: "n1", to: "n2", props: { endHead: "arrow" } },
  ])
  expect(Object.keys(lines(store)[0]!)).toEqual(["id", "item", "from", "to", "props"])
})

test("引けない相手: 無い形・リストの行・同じ向きの 2 本目。逆向きの線は別に引け、自分に戻る線は何本でも引ける", () => {
  const store = ready()
  place(store, 100, 100)
  place(store, 400, 100)
  expect(place(store, 100, 300, "@matomezu/list:shape-list").ok).toBe(true)
  store.actions.perform("@matomezu/list:row-add", { list: "n3" }, { page: "p1" })
  expect(connect(store, "n1", "x").ok).toBe(false)
  expect(connect(store, "n1", "n4").ok).toBe(false) // n4 はリストの行
  expect(connect(store, "n1", "n3").ok).toBe(true) // リストの枠にはつながる
  expect(connect(store, "n1", "n2").ok).toBe(true)
  expect(connect(store, "n1", "n2").ok).toBe(false)
  expect(connect(store, "n2", "n1").ok).toBe(true)
  expect(connect(store, "n1", "n1").ok).toBe(true)
  expect(connect(store, "n1", "n1").ok).toBe(true)
  expect(lines(store).map(l => [l.from, l.to])).toEqual([
    ["n1", "n3"],
    ["n1", "n2"],
    ["n2", "n1"],
    ["n1", "n1"],
    ["n1", "n1"],
  ])
})

test("線でつなぐと間隔の下限が 32 になり、近すぎれば始点はそのままで終点の側をどける。キャプションを付けると 40", () => {
  const store = ready()
  place(store, 100, 100)
  place(store, 200 + GAP, 100)
  expect(connect(store, "n1", "n2").ok).toBe(true)
  expect(shape(store, "n1").x).toBe(100)
  expect(shape(store, "n2").x).toBe(200 + LINK_GAP)
  expect(update(store, "n3", { caption: "申請" }).ok).toBe(true)
  expect(shape(store, "n2").x).toBe(200 + CAPTION_GAP)
  // キャプションを消しても、詰め直しはしない（間隔の下限が狭まるだけ）
  expect(update(store, "n3", { caption: null }).ok).toBe(true)
  expect(shape(store, "n2").x).toBe(200 + CAPTION_GAP)
})

test("線でつながった箱を押すときも、つながった組は 32 空ける。つながっていない組は 8 のまま", () => {
  const store = ready()
  place(store, 100, 100)
  place(store, 240, 100)
  place(store, 380, 100)
  connect(store, "n1", "n2")
  expect(store.actions.perform("@matomezu/paper:item-resize", { item: "n1", w: 150 }, { page: "p1" }).ok).toBe(true)
  expect(shape(store, "n2").x).toBe(250 + LINK_GAP)
  expect(shape(store, "n3").x).toBe(250 + LINK_GAP + 100 + GAP)
})

test("形を消すと、つながる線も消える。線だけを消すこともできる", () => {
  const store = ready()
  place(store, 100, 100)
  place(store, 400, 100)
  place(store, 100, 400)
  connect(store, "n1", "n2")
  connect(store, "n1", "n3")
  connect(store, "n2", "n2")
  expect(store.actions.perform("@matomezu/paper:item-remove", { items: ["n2"] }, { page: "p1" }).ok).toBe(true)
  expect(lines(store).map(l => l.id)).toEqual(["n5"])
  expect(store.actions.perform("@matomezu/paper:item-remove", { items: ["n5"] }, { page: "p1" }).ok).toBe(true)
  expect(lines(store)).toEqual([])
  expect(shapesOf(page(store)).map(s => s.id)).toEqual(["n1", "n3"])
})

test("線は動かせず、大きさも項目（@matomezu/paper:item-update）も変えられない", () => {
  const store = ready()
  place(store, 100, 100)
  place(store, 400, 100)
  connect(store, "n1", "n2")
  expect(
    store.actions.perform("@matomezu/paper:item-move", { items: ["n3"], by: { x: 10, y: 0 } }, { page: "p1" }).ok,
  ).toBe(false)
  expect(store.actions.perform("@matomezu/paper:item-resize", { item: "n3", w: 200 }, { page: "p1" }).ok).toBe(false)
  expect(
    store.actions.perform("@matomezu/paper:item-update", { item: "n3", props: { caption: "x" } }, { page: "p1" }).ok,
  ).toBe(false)
  expect(
    store.actions.perform(
      "@matomezu/paper:item-place",
      { item: "@matomezu/line:connector-line", at: { x: 0, y: 0 } },
      { page: "p1" },
    ).ok,
  ).toBe(false)
})

test("@matomezu/line:line-update: 書いた項目だけを変え、null は消す。項目の形に合わなければ断る", () => {
  const store = ready()
  place(store, 100, 100)
  place(store, 400, 100)
  connect(store, "n1", "n2", { endHead: "arrow", dash: "dashed" })
  expect(update(store, "n3", { dash: null, startHead: "diamond", route: "straight" }).ok).toBe(true)
  expect(lines(store)[0]!.props).toEqual({ endHead: "arrow", startHead: "diamond", route: "straight" })
  expect(update(store, "n3", { route: "curve" }).ok).toBe(false)
  expect(update(store, "n3", { exitAt: 1.5 }).ok).toBe(false)
  expect(update(store, "n1", { dash: "dashed" }).ok).toBe(false) // n1 は箱
})

test("手で直した区間（via）は、両端が固定で引けるときだけ書ける。形を動かして引けなくなると消える", () => {
  const store = ready()
  place(store, 100, 100)
  place(store, 400, 300)
  // 両端を、n1 の右の辺の真ん中と n2 の左の辺の真ん中に固定（ふち一周 328 の上で 132 と 296）
  const ends = { exitAt: 132 / 328, enterAt: 296 / 328 }
  expect(connect(store, "n1", "n2", { via: [300] }).ok).toBe(false) // 端が自由
  expect(connect(store, "n1", "n2", { ...ends, via: [150] }).ok).toBe(false) // n1 の中を通る
  expect(connect(store, "n1", "n2", { ...ends, via: [300] }).ok).toBe(true)
  expect(lines(store)[0]!.props.via).toEqual([300])
  // n2 を n1 の左へ動かすと、右の辺から出て左の辺へ入る形は引けない
  expect(
    store.actions.perform("@matomezu/paper:item-move", { items: ["n2"], by: { x: -380, y: 0 } }, { page: "p1" }).ok,
  ).toBe(true)
  expect(lines(store)[0]!.props.via).toBeUndefined()
  expect(lines(store)[0]!.props.exitAt).toBe(132 / 328)
})

test("関係の決まりを守らないページ（線の端が無い・行につながる・同じ向きに 2 本）は、restoreBooks がタイプの決まりを守らない読めないページ（W029）にする（線だけを捨てるのではなく、ページごと。ブックは読める）", () => {
  const store = ready()
  place(store, 100, 100)
  place(store, 400, 100)
  connect(store, "n1", "n2")
  const good = book(store)
  const withLines = (items: unknown[]) => ({
    ...good,
    lineup: [{ ...pagesOf(good)[0]!, items: [...shapesOf(pagesOf(good)[0]!), ...items] }],
  })
  const line = (id: string, from: string, to: string) => ({
    id,
    item: "@matomezu/line:connector-line",
    from,
    to,
    props: {},
  })
  // 読んだブックの最初のページ: 読めれば "page"、読めなければブックごと読めない理由の番号
  const readAs = (saved: unknown) => {
    const read = checkBooks(CORE_CATALOG, [saved])
    return read.books[0]?.lineup[0]?.kind ?? read.warnings[0]?.code
  }
  expect(readAs(good)).toBe("page")
  expect(readAs(withLines([line("l1", "n1", "zz")]))).toBe("W029")
  expect(readAs(withLines([line("l1", "n1", "n2"), line("l2", "n1", "n2")]))).toBe("W029")
  expect(readAs(withLines([line("l1", "n1", "n2"), line("l2", "n2", "n1")]))).toBe("page")
  expect(readAs(withLines([line("l1", "n1", "n1"), line("l2", "n1", "n1")]))).toBe("page")
})

test("@matomezu/line:line-update: via を持つ線を直線にする・端を自由に戻すと、引けなくなった via を消す（断らない）。via を書いて引けなければ断る", () => {
  const store = ready()
  place(store, 100, 100)
  place(store, 400, 300)
  const ends = { exitAt: 132 / 328, enterAt: 296 / 328 }
  connect(store, "n1", "n2", { ...ends, via: [300] })
  expect(update(store, "n3", { via: [150] }).ok).toBe(false)
  expect(lines(store)[0]!.props.via).toEqual([300])
  expect(update(store, "n3", { route: "straight" }).ok).toBe(true)
  expect(lines(store)[0]!.props).toEqual({ ...ends, route: "straight" })
  expect(update(store, "n3", { route: null, via: [300] }).ok).toBe(true)
  expect(update(store, "n3", { exitAt: null }).ok).toBe(true)
  expect(lines(store)[0]!.props).toEqual({ enterAt: ends.enterAt })
})

test("@matomezu/base:page-update（ページの設定の項目 lineRoute）: ページの線の既定の通り方を直線にすると、通り方を持たない線が直線になり、引けなくなった via を消す。null で既定（折れ線）に戻す", () => {
  const store = ready()
  place(store, 100, 100)
  place(store, 400, 300)
  const ends = { exitAt: 132 / 328, enterAt: 296 / 328 }
  connect(store, "n1", "n2", { ...ends, via: [300] })
  const pageUpdate = (lineRoute: "elbow" | "straight" | null) =>
    store.actions.perform(
      "@matomezu/base:page-update",
      { settings: { "@matomezu/line:line-route": lineRoute } },
      { page: "p1" },
    )
  expect(pageUpdate("straight").ok).toBe(true)
  expect(ownSettings(page(store))["@matomezu/line:line-route"]).toBe("straight")
  expect(lines(store)[0]!.props).toEqual(ends)
  expect(pageUpdate(null).ok).toBe(true)
  expect("settings" in page(store)).toBe(false)
  expect(
    store.actions.perform(
      "@matomezu/base:page-update",
      { settings: { "@matomezu/line:line-route": "curve" } },
      { page: "p1" },
    ).ok,
  ).toBe(false)
})

test("整列の位置: 横に並ぶ箱どうしは、向き合う辺の重なる範囲の真ん中。整列済みなら null", () => {
  const store = ready()
  place(store, 100, 100)
  place(store, 400, 120)
  connect(store, "n1", "n2", { exitAt: 104 / 328 }) // n1 の右の辺の上の端の近く（y = 104）
  const rects = rectsOf(CORE_CATALOG, page(store))
  const ends = alignedEndsOf(lines(store)[0]!, rects, true)!
  expect(ends).toBeDefined()
  expect(update(store, "n3", ends).ok).toBe(true)
  expect(alignedEndsOf(lines(store)[0]!, rectsOf(CORE_CATALOG, page(store)), true)).toBeNull()
})

test("線の既定の通り方は、ページ → 折れ線の順に決まる。全部のページを直線にすると（@matomezu/base:pages-update）、そのページの線が直線になり、引けなくなった via を消す", () => {
  const store = ready()
  place(store, 100, 100)
  place(store, 400, 300)
  const ends = { exitAt: 132 / 328, enterAt: 296 / 328 }
  connect(store, "n1", "n2", { ...ends, via: [300] })
  const elbow = () => elbowAt(CORE_CATALOG, page(store))
  expect(elbow()).toBe(true)
  expect(
    store.actions.perform(
      "@matomezu/base:pages-update",
      { pages: "all", settings: { "@matomezu/line:line-route": "straight" } },
      { book: "b1" },
    ).ok,
  ).toBe(true)
  expect(ownSettings(page(store))["@matomezu/line:line-route"]).toBe("straight")
  expect(elbow()).toBe(false)
  expect(lines(store)[0]!.props).toEqual(ends)
  // 値を外せば、設定の既定（折れ線）に戻る
  store.actions.perform(
    "@matomezu/base:page-update",
    { settings: { "@matomezu/line:line-route": null } },
    { page: "p1" },
  )
  expect(elbow()).toBe(true)
  expect("settings" in page(store)).toBe(false)
})

test("線と線の既定の通り方を選ばないタイプのページでは、線を引けず、線の既定の通り方も変えられない", () => {
  const store = ready()
  place(store, 100, 100)
  place(store, 400, 100)
  const book = store.state.getState().books.b1 as Book
  // 図面のタイプから、線と線の既定の通り方を外した機能台帳
  const noLines = buildCoreCatalog({
    ...BUILTIN_PARTS,
    pageTypes: BUILTIN_PARTS.pageTypes.map(t =>
      t.id === "@matomezu/drawing:drawing"
        ? {
            ...t,
            items: {
              allowed: ["@matomezu/box:shape-nest-box", "@matomezu/list:shape-list"],
            },
            settings: [],
          }
        : t,
    ),
  })
  const ctx = {
    catalog: noLines,
    controlCenter: NO_CONTROL_CENTER,
    lang: "ja",
    newId: sequence("x"),
    now: "2026-10-26T00:00:00.000Z",
    today: "2026-10-26",
    actor: USER,
    naming: NAMING,
  }
  expect(usesLines(CORE_CATALOG, pagesOf(book)[0]!)).toBe(true)
  expect(usesLines(noLines, pagesOf(book)[0]!)).toBe(false)
  expect(perform({ book, page: "p1" }, "@matomezu/line:line-connect", { from: "n1", to: "n2" }, ctx).ok).toBe(false)
  expect(
    perform(
      book,
      "@matomezu/base:pages-update",
      { pages: "all", settings: { "@matomezu/line:line-route": "straight" } },
      ctx,
    ).ok,
  ).toBe(false)
  expect(
    perform(
      { book, page: "p1" },
      "@matomezu/base:page-update",
      { settings: { "@matomezu/line:line-route": "straight" } },
      ctx,
    ).ok,
  ).toBe(false)
  // 同じ操作は、線が使えるブックなら通る
  const ok = { ...ctx, catalog: CORE_CATALOG }
  expect(perform({ book, page: "p1" }, "@matomezu/line:line-connect", { from: "n1", to: "n2" }, ok).ok).toBe(true)
  expect(
    perform(
      book,
      "@matomezu/base:pages-update",
      { pages: "all", settings: { "@matomezu/line:line-route": "straight" } },
      ok,
    ).ok,
  ).toBe(true)
})

test("line-connect の説明のとおり、route を書かない線はページの設定 line-route に従い（既定は折れ線）、route を書いた線はそれに従う", () => {
  const store = ready()
  place(store, 100, 100)
  place(store, 400, 300)
  connect(store, "n1", "n2")
  connect(store, "n2", "n1", { route: "elbow" })
  const elbows = () =>
    lines(store).map(
      l => routeInputOf(l, portAreasOf(CORE_CATALOG, page(store)), elbowAt(CORE_CATALOG, page(store)))?.elbow,
    )
  expect(elbows()).toEqual([true, true])
  store.actions.perform(
    "@matomezu/base:page-update",
    { settings: { "@matomezu/line:line-route": "straight" } },
    { page: "p1" },
  )
  expect(elbows()).toEqual([false, true])
  const description = CORE_CATALOG.actions.get("@matomezu/line:line-connect")?.aiDescription ?? ""
  expect(description).toContain("without it, the page's line-route setting, elbow by default")
})

test("絵と字を分けて持つ形（シェイプ）の線の端は、絵のつながる範囲につなぐ（形のつながる範囲は枠のまま）", () => {
  const store = ready()
  place(store, 100, 100)
  store.actions.perform(
    "@matomezu/paper:item-place",
    { item: "@matomezu/art:shape-person", at: { x: 400, y: 100 }, props: { caption: "とても長いお客様の名前" } },
    { page: "p1" },
  )
  expect(connect(store, "n1", "n2").ok).toBe(true)
  const areas = portAreasOf(CORE_CATALOG, page(store))
  const person = areas.get("n2")!
  expect(person.figure).toBeDefined()
  expect(person.figure!.h).toBeLessThan(person.h)
  const input = routeInputOf(lines(store)[0]!, areas, false)!
  expect(input.b).toMatchObject({ x: person.figure!.x, y: person.figure!.y, w: person.figure!.w, h: person.figure!.h })
  expect(person.w).toBeGreaterThan(person.figure!.w)
})
