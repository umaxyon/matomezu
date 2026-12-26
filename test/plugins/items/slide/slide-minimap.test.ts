// 描画シェイプのミニマップの絵: 形の角度だけ、置いた四角の中心のまわりに回す（画面では e2e/slide-block-arrow.spec.ts）
import { expect, test } from "bun:test"
import type { MinimapMark } from "../../../../web/src/plugins/base"
import { minimapMarks } from "../../../../web/src/plugins/base/minimap/marks"
import { SLIDE_ITEMS } from "../../../../web/src/plugins/items/slide/slide"
import { CORE_CATALOG } from "../../../support"

const SLIDE = "@matomezu/slide-page:slide"
const RECT = { x: 100, y: 200, w: 200, h: 80 } // 中心は 200, 240

// 描くのに要る項目（無くても描ける形は書かない）
const PROPS: Record<string, object> = {
  "@matomezu/slide:slide-text": { text: "a", box: { fill: "#ffffff" } },
  "@matomezu/slide:slide-callout": { text: "a" },
  "@matomezu/slide:slide-line": { to: { x: 1, y: 0.5 } },
  "@matomezu/slide:slide-free-line": {
    points: [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ],
  },
  "@matomezu/slide:slide-curve": {
    points: [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ],
  },
  "@matomezu/slide:slide-block-arrow": { text: "" },
}

function marksOf(item: string, rotation?: number): readonly MinimapMark[] {
  const props = { ...PROPS[item], ...(rotation === undefined ? {} : { rotation }) }
  const slide = [{ id: "s", item, ...RECT, props }]
  return minimapMarks(CORE_CATALOG, { id: "p", type: SLIDE, title: "", paper: "a4", items: [], slide } as never)
}

// 絵の広がり
function boundsOf(marks: readonly MinimapMark[]) {
  const points = marks.flatMap(m =>
    m.kind === "polygon" || m.kind === "polyline"
      ? m.points
      : [
          { x: m.x, y: m.y },
          { x: m.x + m.w, y: m.y + m.h },
        ],
  )
  const [xs, ys] = [points.map(p => p.x), points.map(p => p.y)]
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
}

for (const { id } of SLIDE_ITEMS) {
  test(`${id} は、90 度回すと、絵も四角の中心のまわりに回る`, () => {
    const flat = marksOf(id)
    expect(flat).toHaveLength(1)
    const f = boundsOf(flat)
    const t = boundsOf(marksOf(id, 90))
    // 中心 200, 240 のまわりの時計回り 90 度: (x, y) → (200 - (y - 240), 240 + (x - 200))
    expect(t.x0).toBeCloseTo(440 - f.y1)
    expect(t.x1).toBeCloseTo(440 - f.y0)
    expect(t.y0).toBeCloseTo(40 + f.x0)
    expect(t.y1).toBeCloseTo(40 + f.x1)
  })
}

test("角度が 0 か 1 回りなら、絵は変わらない", () => {
  for (const { id } of SLIDE_ITEMS) {
    expect(marksOf(id, 0)).toEqual(marksOf(id))
    expect(marksOf(id, 360)).toEqual(marksOf(id))
  }
})
