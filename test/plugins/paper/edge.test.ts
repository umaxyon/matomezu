import { expect, test } from "bun:test"
import { pagesOf } from "../../../web/src/core/book"
import type { ItemPage } from "../../../web/src/core/placed"
import type { Book } from "../../../web/src/core/schema/book"
import { allRectsOf, portAreasOf, sheetShapes, tidyPage } from "../../../web/src/plugins/base"
import { clashesOf } from "../../../web/src/plugins/base/place/clashes"
import { nearestMove } from "../../../web/src/plugins/paper/placing/items"
import { NEST_BOX } from "../../boxes"
import { CORE_CATALOG, newStore } from "../../support"

function setup() {
  const store = newStore()
  const page = () => pagesOf(store.state.getState().books.b1 as Book)[0] as ItemPage
  const run = (name: string, args: object) =>
    store.actions.perform(`@matomezu/paper:item-${name}` as never, args as never, { page: "p1" } as never)
  function put(x: number, y: number, box = false) {
    const result = run("place", {
      item: box ? NEST_BOX : "@matomezu/shape:shape-circle",
      at: { x, y },
      w: box ? 200 : 80,
      h: box ? 160 : 80,
      props: box ? {} : { caption: "" },
    })
    if (!result.ok) throw Error(JSON.stringify(result))
    return (result.result as { item: string }).item
  }
  const attach = (item: string, parent: string, side: string, ratio: number) =>
    run("reparent", { item, parent, edgeAttachment: { side, ratio } })
  const rect = (id: string) => allRectsOf(CORE_CATALOG, page()).get(id)
  return { store, page, run, put, attach, rect }
}

test("四辺と角で親に追従し、隣の囲みを押さず、外すと通常の配置に戻る", () => {
  const { page, run, put, attach, rect } = setup()
  const a = put(100, 100, true),
    b = put(308, 100, true),
    c = put(600, 120)
  const before = rect(b)
  expect(attach(c, a, "top", 1).ok).toBe(true)
  expect(rect(c)).toEqual({ x: 260, y: 60, w: 80, h: 80 })
  expect(rect(b)).toEqual(before)
  expect(clashesOf(CORE_CATALOG, page())).toEqual([])
  expect(run("move", { items: [c], by: { x: 0, y: 80 }, crowd: "push" }).ok).toBe(true)
  expect(rect(c)).toMatchObject({ x: 260, y: 140 })
  expect(run("move", { items: [a], by: { x: -30, y: 40 }, crowd: "push" }).ok).toBe(true)
  expect(rect(c)).toMatchObject({ x: 230, y: 180 })
  expect(run("resize", { item: a, w: 180, h: 200 }).ok).toBe(true)
  expect(rect(c)).toMatchObject({ x: 210, y: 200 })
  expect(attach(c, a, "bottom", 0).ok).toBe(true)
  expect(rect(c)).toMatchObject({ x: 30, y: 300 })
  expect(run("reparent", { item: c, parent: a, at: { x: 90, y: 170 } }).ok).toBe(true)
  expect(rect(c)).toMatchObject({ x: 90, y: 170 })
  expect(tidyPage(CORE_CATALOG, page())).toEqual(page())
})
test("縁の形どうしは同じ親でも別の親でも重ならない。親を動かしても止まる", () => {
  const { page, put, attach, rect } = setup()
  const a = put(100, 100, true),
    b = put(400, 100, true),
    c = put(650, 120),
    d = put(650, 300)
  expect(attach(c, a, "right", 0.5).ok).toBe(true)
  expect(attach(d, a, "right", 0.6).ok).toBe(false)
  expect(attach(d, b, "left", 0.5).ok).toBe(true)
  expect(nearestMove(CORE_CATALOG, page(), [a], { x: 60, y: 0 })).toEqual({ x: 20, y: 0 })
  expect(rect(d)).toMatchObject({ x: 360, y: 140 })
})
test("紙の外、入れ物同士、割合の範囲外は断る", () => {
  const { put, attach } = setup()
  const a = put(10, 10, true),
    b = put(350, 100, true),
    c = put(650, 100)
  expect(attach(c, a, "left", 0).ok).toBe(false)
  expect(attach(b, a, "bottom", 1).ok).toBe(false)
  expect(attach(c, a, "bottom", 1.1).ok).toBe(false)
})

test("縁の形どうしが重なる縮小は元の配置を保つ。印刷は縁の形だけが出る隣の区画にも描く", () => {
  const { page, run, put, attach } = setup()
  const a = put(100, 100, true),
    c = put(600, 120),
    d = put(600, 300)
  expect(attach(c, a, "top", 0.5).ok).toBe(true)
  expect(attach(d, a, "top", 1).ok).toBe(true)
  const before = page()
  expect(run("resize", { item: a, w: 130, h: 160 }).ok).toBe(false)
  expect(page()).toEqual(before)
  expect(sheetShapes(CORE_CATALOG, page(), { w: 310, h: 500 }, 1, 0).here.map(s => s.id)).toEqual([a])
})
test("名前付きの絵は絵の中心を縁に置き、線をつないだまま整列できる", () => {
  const { store, page, run, put, attach, rect } = setup()
  const a = put(100, 180, true),
    b = put(500, 300)
  const result = run("place", {
    item: "@matomezu/art:shape-server",
    at: { x: 650, y: 180 },
    props: { caption: "サーバー" },
  })
  if (!result.ok) throw Error(JSON.stringify(result))
  const id = (result.result as { item: string }).item
  expect(attach(id, a, "top", 0.5).ok).toBe(true)
  const check = () => {
    const r = rect(a)!
    const f = portAreasOf(CORE_CATALOG, page()).get(id)!.figure!
    expect(f.x + f.w / 2).toBeCloseTo(r.x + r.w / 2)
    expect(f.y + f.h / 2).toBeCloseTo(r.y)
  }
  check()
  expect(store.actions.perform("@matomezu/line:line-connect", { from: id, to: b }, { page: "p1" }).ok).toBe(true)
  expect(store.actions.perform("@matomezu/drawing:page-align", {}, { page: "p1" }).ok).toBe(true)
  check()
  expect(page().items?.some(i => "from" in i && i.from === id && i.to === b)).toBe(true)
})

test("内包ボックスに絵を付けると、角の形が空いた縁へ動き、ほかの形に重ならない", () => {
  const { page, run, put, attach, rect } = setup()
  const a = put(100, 100, true)
  const c = put(600, 120)
  const d = put(600, 300)
  expect(attach(d, a, "top", 0.5).ok).toBe(true)
  expect(attach(c, a, "top", 0).ok).toBe(true)
  expect(run("update", { item: a, props: { icon: "@matomezu/aws-icons:vpc" } }).ok).toBe(true)
  expect(rect(c)).toMatchObject({ x: 60, y: 124 })
  expect(rect(d)).toMatchObject({ x: 160, y: 60 })
  expect(tidyPage(CORE_CATALOG, page())).toEqual(page())
  expect(run("resize", { item: a, w: 200, h: 196 }).ok).toBe(true)
  expect(attach(c, a, "left", 0).ok).toBe(true)
  expect(rect(c)?.y).toBeCloseTo(124, 8)
  expect(tidyPage(CORE_CATALOG, page())).toEqual(page())
})

test("縁に付いた形と中の箱を一緒に別の箱へ移そうとしても両方とも残る", () => {
  const { page, run, put, attach } = setup()
  const parent = put(100, 100, true)
  const edge = put(400, 300)
  const child = put(500, 100, true)
  const target = put(100, 450, true)
  expect(attach(edge, parent, "top", 0.5).ok).toBe(true)
  expect(run("reparent", { item: child, parent, at: { x: 120, y: 160 }, crowd: "push" }).ok).toBe(true)
  const before = page()
  expect(run("move", { items: [child, edge], parent: target, by: { x: 0, y: 350 }, crowd: "push" }).ok).toBe(false)
  expect(page()).toEqual(before)
})
