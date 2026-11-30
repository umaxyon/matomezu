// 形を、ドラッグで別の親の中へ落としたとき（PAPER_REPARENT の leastPushReparent）と、同じ親の中で離したとき（drag.ts の dropRects）の置き場所、
// 子を置いて親が育つときの押し方（base の placeChild）
import { expect, test } from "bun:test"
import { findShape, type ItemPage, NO_ITEM, PAGE_ITSELF, type PlacedShape } from "../../../web/src/core/placed"
import { frameOf, NO_FRAME, placeChild } from "../../../web/src/plugins/base/place/frame"
import { CANNOT_PLACE } from "../../../web/src/plugins/base/place/items"
import { GAP, type Rect } from "../../../web/src/plugins/base/place/push"
import { dropRects } from "../../../web/src/plugins/paper/placing/drag"
import { leastPushReparent, reparentedAt } from "../../../web/src/plugins/paper/placing/items"
import { drawingPage } from "../../lineup"
import { CORE_CATALOG } from "../../support"

const NEST = "@matomezu/box:shape-nest-box"
// 文字の無い内包ボックス（子の領域は左上から NEST_PADDING）
const nest = (id: string, x: number, y: number, w: number, h: number, shapes: PlacedShape[] = []): PlacedShape =>
  ({ id, item: NEST, x, y, w, h, props: { caption: "", body: "" }, shapes }) as unknown as PlacedShape
const pageWith = (items: PlacedShape[]) => drawingPage("p1", { items }) as unknown as ItemPage
// 形 id の紙の上の位置
const where = (page: ItemPage | typeof CANNOT_PLACE, id: string) => {
  const found = page !== CANNOT_PLACE ? findShape(page, id) : NO_ITEM
  return found !== NO_ITEM ? found.at : null
}
const rects = (o: Record<string, Rect>) => new Map(Object.entries(o))

test("入れる先で押す形が無い所に落とせば、そこに入れる", () => {
  const page = pageWith([nest("p", 0, 0, 400, 200), nest("x", 600, 300, 80, 40)])
  expect(leastPushReparent(CORE_CATALOG, page, "x", "p", { x: 100, y: 50 })).toEqual({ x: 100, y: 50 })
})

test("押す形に重ねて落とすと、離した形の真ん中が押す形より右なら右へ、左なら左へ、同じ高さで押さずに入る所へ寄せ、押す形は動かさない", () => {
  const right = pageWith([nest("p", 0, 0, 400, 200, [nest("a", 8, 8, 100, 50)]), nest("x", 600, 300, 80, 40)])
  const r = leastPushReparent(CORE_CATALOG, right, "x", "p", { x: 80, y: 8 })
  expect(r).toEqual({ x: 8 + 100 + GAP, y: 8 })
  expect(where(reparentedAt(CORE_CATALOG, right, "x", "p", r!), "a")).toEqual({ x: 8, y: 8 })

  const left = pageWith([nest("p", 0, 0, 400, 200, [nest("a", 150, 8, 100, 100)]), nest("x", 600, 300, 80, 40)])
  expect(leastPushReparent(CORE_CATALOG, left, "x", "p", { x: 120, y: 8 })).toEqual({ x: 150 - GAP - 80, y: 8 })
})

test("同じ高さで押さずに入る所より、上下にずらした所が離した所に近ければ、そちらへ入れる。辺に沿わせた所は丸めず、間隔の下限ちょうどでも入る", () => {
  // b の右で、c の上（c との間がちょうど GAP）。親の y が 0.5 なので、丸めると間隔の下限を割る
  const page = pageWith([
    nest("p", 0, 0.5, 400, 300, [nest("b", 8, 8, 100, 30), nest("c", 8, 96, 300, 100)]),
    nest("x", 600, 400, 80, 80),
  ])
  const at = leastPushReparent(CORE_CATALOG, page, "x", "p", { x: 100, y: 20 })
  expect(at).toEqual({ x: 8 + 100 + GAP, y: 0.5 + 96 - GAP - 80 })
  const next = reparentedAt(CORE_CATALOG, page, "x", "p", at!)
  expect(where(next, "b")).toEqual({ x: 8, y: 8.5 })
  expect(where(next, "c")).toEqual({ x: 8, y: 96.5 })
})

test("子を置いて親が下へ育つと、親の兄弟の下の形を押す（親の中の段ごとに押す）", () => {
  const page = pageWith([
    nest("r", 0, 0, 600, 400, [nest("p", 8, 8, 300, 100, [nest("a", 8, 8, 280, 80)]), nest("d", 8, 118, 100, 50)]),
  ])
  const x = nest("x", 0, 0, 80, 40)
  const next = placeChild(CORE_CATALOG, page, "p", x, { x: 8, y: 96 })
  const p = next !== CANNOT_PLACE ? findShape(next, "p") : NO_ITEM
  const d = where(next, "d")
  expect(p).not.toBe(NO_ITEM)
  if (p === NO_ITEM || !d) return
  const pBottom = p.at.y + (p.shape.h ?? 0)
  expect(d.y).toBeGreaterThanOrEqual(8 + 96 + 40 + 8 + GAP) // 子の下に余白、親の下に間隔
  expect(d.y).toBeGreaterThanOrEqual(pBottom)
})

test("子を置いて右へ押すと親が紙からはみ出すなら、下へ押す", () => {
  const paper = frameOf(CORE_CATALOG, pageWith([]), PAGE_ITSELF)
  if (paper === NO_FRAME) throw new Error("紙が無い")
  const left = paper.paper.w - 300
  const page = pageWith([nest("p", left, 0, 290, 100, [nest("a", 8, 8, 200, 40)])])
  const next = placeChild(CORE_CATALOG, page, "p", nest("x", 0, 0, 80, 40), { x: 8, y: 8 }) // at は親の左上から
  expect(where(next, "a")).toEqual({ x: left + 8, y: 8 + 40 + GAP })
  expect(where(next, "x")).toEqual({ x: left + 8, y: 8 })
})

test("同じ親の中で、入れ替えていない形に近すぎる所で離すと、どの形とも近すぎない一番近い所へ寄せる（来た側へ戻して遠くへ飛ばさない）", () => {
  const before = rects({
    b: { x: 100, y: 0, w: 100, h: 30 },
    mm: { x: 0, y: 60, w: 400, h: 200 },
    m: { x: 500, y: 0, w: 80, h: 40 },
  })
  const out = dropRects(before, "m", { x: -350, y: 20 }, { b: "left", mm: "left" }, { w: 2000, h: 2000 })
  expect(out?.get("m")).toEqual({ x: 100 + 100 + GAP, y: 60 - GAP - 40, w: 80, h: 40 })
  expect(out?.get("b")).toEqual(before.get("b"))
  expect(out?.get("mm")).toEqual(before.get("mm"))
})
