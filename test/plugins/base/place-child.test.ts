// 子を置いて親が育つときの押し方（base の placeChild）: 親の中の段ごとに押し、右へ押して親が紙からはみ出すなら下へ押す
import { expect, test } from "bun:test"
import { findShape, type ItemPage, NO_ITEM, PAGE_ITSELF, type PlacedShape } from "../../../web/src/core/placed"
import { frameOf, NO_FRAME, placeChild } from "../../../web/src/plugins/base/place/frame"
import { CANNOT_PLACE } from "../../../web/src/plugins/base/place/items"
import { GAP } from "../../../web/src/plugins/base/place/push"
import { NEST_BOX } from "../../boxes"
import { drawingPage } from "../../lineup"
import { CORE_CATALOG } from "../../support"

// 文字の無い内包ボックス（子の領域は左上から NEST_PADDING）
const nest = (id: string, x: number, y: number, w: number, h: number, shapes: PlacedShape[] = []): PlacedShape =>
  ({ id, item: NEST_BOX, x, y, w, h, props: { caption: "", body: "" }, shapes }) as unknown as PlacedShape
const pageWith = (items: PlacedShape[]) => drawingPage("p1", { items }) as unknown as ItemPage
// 形 id の紙の上の位置
const where = (page: ItemPage | typeof CANNOT_PLACE, id: string) => {
  const found = page !== CANNOT_PLACE ? findShape(page, id) : NO_ITEM
  return found !== NO_ITEM ? found.at : null
}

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

test("子の領域より左に出た子があっても、離れた所に子を置ける。出ていた子は動かない", () => {
  const page = pageWith([nest("p", 100, 100, 400, 300, [nest("out", 2, 8, 80, 40)])])
  const next = placeChild(CORE_CATALOG, page, "p", nest("x", 0, 0, 80, 40), { x: 200, y: 200 })
  expect(where(next, "x")).toEqual({ x: 300, y: 300 })
  expect(where(next, "out")).toEqual({ x: 102, y: 108 })
})
