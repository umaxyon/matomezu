// ピクトを持つ形の線の端: ピクトか形の全体か（exitOn・enterOn）。落とした所で決める・自動の端は下から出入りすると全体・ピクトを持たない形には書けない・中に戻すと消える
import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import type { Book } from "../../../../web/src/core/schema/book"
import { portAreasOf } from "../../../../web/src/plugins/base"
import { loopEndsNear } from "../../../../web/src/plugins/items/line/connect"
import { drawLines } from "../../../../web/src/plugins/items/line/drawn"
import { type Dragged, draggedPatch, endDragged, viaDragged } from "../../../../web/src/plugins/items/line/edit"
import { areaOn, dropOn, linesOf } from "../../../../web/src/plugins/items/line/placed"
import { sideAt } from "../../../../web/src/plugins/items/line/route"
import type { EndMemory } from "../../../../web/src/plugins/items/line/route-shape"
import { ROUNDED } from "../../../../web/src/plugins/items/shape/shapes"
import { CORE_CATALOG, sizedStore } from "../../../support"

const ready = () => sizedStore()
type Store = ReturnType<typeof ready>
const page = (store: Store) => pagesOf(store.state.getState().books.b1 as Book)[0]! as never
const place = (store: Store, props: Record<string, unknown>, x: number, y: number) =>
  store.actions.perform(
    "@matomezu/paper:item-place",
    { item: ROUNDED.item.id, at: { x, y }, props, crowd: "push" },
    { page: "p1" },
  )
const connect = (store: Store, from: string, to: string, props?: Record<string, unknown>) =>
  store.actions.perform("@matomezu/line:line-connect", { from, to, ...(props ? { props } : {}) }, { page: "p1" })
const outside = { caption: "長いキャプションを二行に折り返す", captionPlace: "outside" }
const lineOf = (store: Store, id: string) => linesOf(page(store)).find(l => l.id === id)!
const drawnOf = (store: Store, id: string) =>
  drawLines(linesOf(page(store)), portAreasOf(CORE_CATALOG, page(store)), true).find(d => d.id === id)!

test("落とした所: 上・横・ピクトのすぐ下はピクト、形の下の辺の近くは全体、ピクトを持たない形は無し", () => {
  const store = ready()
  place(store, outside, 100, 100)
  place(store, { caption: "中" }, 600, 100)
  const areas = portAreasOf(CORE_CATALOG, page(store))
  const a = areas.get("n1")!
  const f = a.figure!
  expect(dropOn(areas, "n1", { x: f.x + f.w / 2, y: f.y - 5 })).toBe("figure")
  expect(dropOn(areas, "n1", { x: a.x - 5, y: f.y + f.h / 2 })).toBe("figure")
  expect(dropOn(areas, "n1", { x: a.x + a.w / 2, y: f.y + f.h + 2 })).toBe("figure")
  expect(dropOn(areas, "n1", { x: a.x + a.w / 2, y: a.y + a.h + 5 })).toBe("whole")
  expect(dropOn(areas, "n2", { x: 650, y: 400 })).toBeUndefined()
})

test("自動の端: 横へはピクト、下の形へ出る端と下から入る端は全体", () => {
  const store = ready()
  place(store, outside, 100, 100)
  place(store, outside, 500, 100)
  place(store, outside, 100, 500)
  connect(store, "n1", "n2")
  connect(store, "n1", "n3")
  connect(store, "n3", "n2")
  expect(drawnOf(store, "n4").on).toEqual({ exit: "figure", enter: "figure" })
  expect(drawnOf(store, "n5").on).toEqual({ exit: "whole", enter: "figure" })
  const areas = portAreasOf(CORE_CATALOG, page(store))
  const exit = drawnOf(store, "n5").points[0]!
  const whole = areas.get("n1")!
  expect(exit.y).toBeCloseTo(whole.y + whole.h)
  // 書いた端は書いたとおり
  expect(
    store.actions.perform("@matomezu/line:line-update", { line: "n5", props: { exitOn: "figure" } }, { page: "p1" }).ok,
  ).toBe(true)
  expect(drawnOf(store, "n5").on.exit).toBe("figure")
})

test("ピクトを持たない形の端には書けず、形を中に戻すと消え、つなぎ替えた端の分も消える", () => {
  const store = ready()
  place(store, outside, 100, 100)
  place(store, { caption: "中" }, 500, 100)
  place(store, outside, 100, 500)
  expect(connect(store, "n1", "n2", { enterOn: "figure" }).ok).toBe(false)
  expect(connect(store, "n1", "n2", { exitOn: "whole", exitAt: 0.6 }).ok).toBe(true)
  expect(lineOf(store, "n5").props).toMatchObject({ exitOn: "whole", exitAt: 0.6 })
  expect(
    store.actions.perform("@matomezu/line:line-reconnect", { line: "n5", end: "from", item: "n3" }, { page: "p1" }).ok,
  ).toBe(true)
  expect(lineOf(store, "n5").props).not.toHaveProperty("exitOn")
  expect(
    store.actions.perform(
      "@matomezu/line:line-update",
      { line: "n5", props: { exitOn: "whole", exitAt: 0.6 } },
      { page: "p1" },
    ).ok,
  ).toBe(true)
  store.actions.perform(
    "@matomezu/paper:item-update",
    { item: "n3", props: { captionPlace: "inside" } },
    { page: "p1" },
  )
  expect(lineOf(store, "n5").props).not.toHaveProperty("exitOn")
  expect(lineOf(store, "n5").props).not.toHaveProperty("exitAt")
})

test("自分に戻る線は両端に同じつながる所を書き、違えば断る", () => {
  const store = ready()
  place(store, outside, 100, 100)
  expect(connect(store, "n1", "n1", { exitOn: "figure", enterOn: "whole" }).ok).toBe(false)
  expect(connect(store, "n1", "n1", { exitOn: "whole" }).ok).toBe(false)
  expect(connect(store, "n1", "n1", { exitOn: "whole", enterOn: "whole" }).ok).toBe(true)
  const areas = portAreasOf(CORE_CATALOG, page(store))
  const whole = areas.get("n1")!
  const ends = loopEndsNear(page(store), areas, true, "n1", { x: whole.x + whole.w + 5, y: whole.y + whole.h + 5 })
  expect(ends?.exitOn).toBe("whole")
  expect(ends?.enterOn).toBe("whole")
})

test("前に描いた辺に留まって描き直しても、自動の端の描いた所と、描いた端の辺が食い違わない", () => {
  const store = ready()
  place(store, outside, 100, 100)
  place(store, outside, 100, 500)
  connect(store, "n1", "n2")
  const check = (memory?: Map<string, EndMemory>) => {
    const areas = portAreasOf(CORE_CATALOG, page(store))
    const d = drawLines(linesOf(page(store)), areas, true, memory ? { memory } : {}).find(x => x.id === "n3")!
    const exitArea = areaOn(areas, "n1", d.on.exit)!
    const enterArea = areaOn(areas, "n2", d.on.enter)!
    const first = d.points[0]!
    const last = d.points[d.points.length - 1]!
    expect(sideAt(exitArea, first)).not.toBeNull()
    expect(sideAt(enterArea, last)).not.toBeNull()
    if (d.on.exit === "figure") expect(sideAt(exitArea, first)).not.toBe("b")
    if (d.on.enter === "figure") expect(sideAt(enterArea, last)).not.toBe("b")
    return d
  }
  const first = check()
  expect(first.on.exit).toBe("whole")
  // 下の形を右へ動かし、前に描いた辺に留めて描き直す
  expect(
    store.actions.perform("@matomezu/paper:item-move", { items: ["n2"], by: { x: 500, y: -360 } }, { page: "p1" }).ok,
  ).toBe(true)
  check(new Map(first.memory ? [["n3", first.memory]] : []))
  check()
})

// ドラッグの間に描いていた線（下書き props を重ねた線）と、離して書いたあとの線が、同じ点を通る
function sameAfterDrop(store: Store, id: string, what: Dragged, props: ReturnType<typeof lineOf>["props"]) {
  const areas = portAreasOf(CORE_CATALOG, page(store))
  const held = linesOf(page(store)).map(l => (l.id === id ? { ...l, props } : l))
  const shown = drawLines(held, areas, true).find(d => d.id === id)!
  const done = store.actions.perform(
    "@matomezu/line:line-update",
    { line: id, props: draggedPatch(lineOf(store, id), what, props) as never },
    { page: "p1" },
  )
  expect(done.ok).toBe(true)
  expect(drawnOf(store, id).points).toEqual(shown.points)
  expect(drawnOf(store, id).on).toEqual(shown.on)
}

test("ドラッグ: 全体につながった自動の端も、途中の区間も、離したあとの線は、離す前に描いていた所にある", () => {
  const store = ready()
  place(store, outside, 100, 100)
  place(store, outside, 100, 500)
  place(store, outside, 420, 420)
  connect(store, "n1", "n2") // 始点は n1 の下の辺から出るので、書いていなくても全体
  connect(store, "n2", "n1") // 終点が全体
  const drag = (id: string, end: "exit" | "enter", dx: number) => {
    const areas = portAreasOf(CORE_CATALOG, page(store))
    const lines = linesOf(page(store))
    const drawn = drawLines(lines, areas, true)
    const pts = drawn.find(d => d.id === id)!.points
    const at = end === "exit" ? pts[0]! : pts[pts.length - 1]!
    return endDragged(lineOf(store, id), end, lines, drawn, areas, { x: at.x + dx, y: at.y })!.props
  }
  expect(drawnOf(store, "n4").on.exit).toBe("whole")
  sameAfterDrop(store, "n4", "from", drag("n4", "exit", 15))
  expect(drawnOf(store, "n5").on.enter).toBe("whole")
  sameAfterDrop(store, "n5", "to", drag("n5", "enter", -15))
})

test("ドラッグ: 全体につながった自動の端のある線の、途中の区間を動かしても、離したあとの線は、離す前に描いていた所にある", () => {
  const store = ready()
  place(store, outside, 100, 100)
  place(store, outside, 300, 500)
  // L 字の道をほかの形でふさぐと、線は n1 の下の辺から出て、間に横の区間ができる
  place(store, outside, 100, 500)
  place(store, outside, 300, 280)
  connect(store, "n1", "n2")
  const now = drawnOf(store, "n5")
  expect(now.on.exit).toBe("whole")
  const at = now.segments[0]!
  const areas = portAreasOf(CORE_CATALOG, page(store))
  const props = viaDragged(lineOf(store, "n5"), now, areas, at.index, (at.lo + at.hi) / 2 + 6)!
  sameAfterDrop(store, "n5", "via", props)
})

test("ドラッグ: 自分に戻る線の片方の端を動かしても、両端のつながる所はそろったまま書ける", () => {
  const store = ready()
  place(store, outside, 100, 100)
  connect(store, "n1", "n1")
  const areas = portAreasOf(CORE_CATALOG, page(store))
  const lines = linesOf(page(store))
  const drawn = drawLines(lines, areas, true)
  const at = drawn[0]!.points[0]!
  const props = endDragged(lines[0]!, "exit", lines, drawn, areas, { x: at.x, y: at.y + 6 })!.props
  sameAfterDrop(store, "n2", "from", props)
})
