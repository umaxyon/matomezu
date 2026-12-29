// 接点ハンドルから線を引くときの決まり（base/connect と items/line/connect.ts）

import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import type { Book } from "../../../../web/src/core/schema/book"
import { portAreasOf, rectsOf } from "../../../../web/src/plugins/base"
import { targetsFrom } from "../../../../web/src/plugins/base/connect/connectors"
import { handleAt } from "../../../../web/src/plugins/base/connect/handles"
import { drawnLineProps } from "../../../../web/src/plugins/items/line/connect"
import { LINE } from "../../../../web/src/plugins/items/line/line"
import { CORE_CATALOG, sizedStore } from "../../../support"

function ready() {
  const store = sizedStore()
  const place = (x: number, y: number, item = "@matomezu/box:shape-nest-box") =>
    store.actions.perform(
      "@matomezu/paper:item-place",
      { item, at: { x, y }, ...(item === "@matomezu/box:shape-nest-box" ? { w: 100, h: 64 } : {}) },
      { page: "p1" },
    )
  place(100, 100) // n1
  place(400, 100) // n2
  place(100, 300, "@matomezu/list:shape-list") // n3
  store.actions.perform("@matomezu/list:row-add", { list: "n3" }, { page: "p1" }) // n4
  return store
}
const page = (store: ReturnType<typeof ready>) => pagesOf(store.state.getState().books.b1 as Book)[0]!

test("引ける相手は、同じページのつなげる形（自分も入る）。同じ向きの線がある相手と、リストの行は入らない。逆向きの線があっても引ける", () => {
  const store = ready()
  expect([...targetsFrom(CORE_CATALOG, page(store), [LINE], "n1")]).toEqual(["n1", "n2", "n3"])
  store.actions.perform("@matomezu/line:line-connect", { from: "n1", to: "n2" }, { page: "p1" })
  expect([...targetsFrom(CORE_CATALOG, page(store), [LINE], "n1")]).toEqual(["n1", "n3"])
  expect([...targetsFrom(CORE_CATALOG, page(store), [LINE], "n2")]).toContain("n1")
  expect([...targetsFrom(CORE_CATALOG, page(store), [LINE], "n4")]).toEqual([])
})

test("接点ハンドルは辺の真ん中から外へ。引いた線は、始点が接点ハンドルの辺の真ん中、終点が離した所に一番近いふちの点で、終点に矢印", () => {
  const store = ready()
  const rects = rectsOf(CORE_CATALOG, page(store))
  expect(handleAt(rects.get("n1")!, "r", 10)).toEqual({ x: 210, y: 132 })
  const props = drawnLineProps(page(store), rects, true, "n1", "r", "n2", { x: 395, y: 110 })!
  // n1 の一周 328 の上で、右の辺の真ん中は 132。n2 の左の辺の y=110 の所は 328 - 10 = 318
  expect(props.exitAt).toBeCloseTo(132 / 328, 4)
  expect(props.enterAt).toBeCloseTo(318 / 328, 4)
  expect(props.endHead).toBe("arrow")
})

test("自分に戻る線: 離した所に一番近い角が自動の角（右上）なら端は自由、ほかの空いている角ならその角に固定", () => {
  const store = ready()
  const rects = rectsOf(CORE_CATALOG, page(store))
  expect(drawnLineProps(page(store), rects, true, "n1", "t", "n1", { x: 195, y: 105 })).toEqual({ endHead: "arrow" })
  const left = drawnLineProps(page(store), rects, true, "n1", "t", "n1", { x: 105, y: 105 })!
  expect(left.exitAt).toBeDefined()
  expect(left.enterAt).toBeDefined()
})

test("自分に戻る線: 内包ボックスの中の形でも、離した所に一番近い角に固定する（囲む形は角をふさがない）", () => {
  const store = sizedStore()
  const place = (args: Record<string, unknown>) =>
    store.actions.perform(
      "@matomezu/paper:item-place",
      { item: "@matomezu/box:shape-nest-box", ...args },
      { page: "p1" },
    )
  expect(place({ at: { x: 100, y: 100 }, w: 500, h: 400 }).ok).toBe(true) // n1
  expect(place({ parent: "n1", at: { x: 200, y: 200 }, w: 100, h: 64 }).ok).toBe(true) // n2
  const areas = portAreasOf(CORE_CATALOG, page(store))
  expect(areas.get("n2")!.ancestors).toEqual(["n1"])
  const inner = areas.get("n2")!
  const left = drawnLineProps(page(store), areas, true, "n2", "t", "n2", { x: inner.x + 5, y: inner.y + 5 })!
  // 2 つの端は、左上の角をはさむ上の辺と左の辺の、角に近い方の半分（ふち一周の割合は、左上から時計回り）
  const around = 2 * (inner.w + inner.h)
  const [top, side] = [left.exitAt!, left.enterAt!].sort((p, q) => p - q) as [number, number]
  expect(top).toBeLessThan(inner.w / 2 / around)
  expect(side).toBeGreaterThan(1 - inner.h / 2 / around)
})
