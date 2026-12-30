// 線が、ほかの形の縁・端の形を中に持つ形の文字・ほかの線を避けて通る（items/line/route.ts の cheaperRoute・spread.ts の untangleLines）を確かめる

import { expect, test } from "bun:test"
import type { Point } from "../../../../web/src/plugin-api"
import { type PortArea, passes, runsAlongEdge, segmentsCross } from "../../../../web/src/plugins/base"
import { drawLines, newLineCache, routeInputOf } from "../../../../web/src/plugins/items/line/drawn"
import type { PlacedLine } from "../../../../web/src/plugins/items/line/placed"
import { CHEAPER_COMBOS_MAX, type CheaperBy, cheaperRoute, route } from "../../../../web/src/plugins/items/line/route"
import { viaCombos } from "../../../../web/src/plugins/items/line/route-avoid"
import { line } from "./line"

const box = (x: number, y: number, w = 80, h = 40): PortArea => ({ x, y, w, h })
const pathOf = (lines: PlacedLine[], rects: Map<string, PortArea>, id: string): Point[] =>
  drawLines(lines, rects, true).find(d => d.id === id)?.points ?? []
const crosses = (a: Point[], b: Point[]) =>
  a.slice(1).some((p, i) => b.slice(1).some((q, j) => segmentsCross(a[i] as Point, p, b[j] as Point, q)))

// 点数 cost と条件 ok だけで選ぶ（区間ごとの点数と、端を置く所では外さない）
const by = (cost: CheaperBy["cost"], ok: CheaperBy["ok"] = () => true): CheaperBy => ({
  cost,
  crossed: () => 0,
  freeStart: () => true,
  freeEnd: () => true,
  ok,
})

test("ほかの形の縁から 6 以内を沿って走る形は選ばず、縁から離れた形にする", () => {
  // a から b へのまっすぐな線（y=20）は、m の上の縁（y=24）に沿って走る
  const m = box(150, 24, 100, 40)
  const rects = new Map([
    ["a", box(0, 0)],
    ["b", box(400, 0)],
    ["m", m],
  ])
  const pts = pathOf([line("l", "a", "b")], rects, "l")
  expect(pts.length).toBeGreaterThan(1)
  expect(runsAlongEdge(pts, m)).toBe(false)
  expect(passes(pts, m)).toBe(false)
})

test("端の形を中に持つ形の文字の在る所（見出し）は、通らずに枠を越える", () => {
  const heading = { x: 110, y: 205, w: 80, h: 20 }
  const rects = new Map([
    ["x", { ...box(0, 200, 300, 200), textRects: [heading] }],
    ["a", { ...box(110, 280), ancestors: ["x"] }],
    ["o", box(110, 0)],
  ])
  const pts = pathOf([line("l", "o", "a")], rects, "l")
  expect(pts.length).toBeGreaterThan(1)
  expect(passes(pts, heading)).toBe(false)
})

test("交わる 2 本の線は、片方を交わらない形にする（折れ目は 2 本まで増やす）", () => {
  const rects = new Map([
    ["a", box(0, 0)],
    ["b", box(200, 100)],
    ["c", box(0, 200)],
    ["d", box(100, 0)],
  ])
  // 1 本ずつ描けば、2 本は交わる
  const hAlone = pathOf([line("h", "a", "b")], rects, "h")
  const vAlone = pathOf([line("v", "c", "d")], rects, "v")
  const drawn = drawLines([line("h", "a", "b"), line("v", "c", "d")], rects, true)
  const h = drawn.find(d => d.id === "h")?.points ?? []
  const v = drawn.find(d => d.id === "v")?.points ?? []
  expect(crosses(hAlone, vAlone)).toBe(true)
  expect(crosses(h, v)).toBe(false)
  expect(h.length - 2).toBeLessThanOrEqual(hAlone.length - 2 + 2)
  expect(v.length - 2).toBeLessThanOrEqual(vAlone.length - 2 + 2)
})

// cheaperRoute（items/line/route.ts）: 点数を下げる形を、候補から選ぶ
const RECTS = new Map([
  ["a", box(0, 0)],
  ["b", box(300, 200)],
])
const inputOf = (props: PlacedLine["props"] = {}) =>
  routeInputOf({ ...line("l", "a", "b"), props }, RECTS, true) as NonNullable<ReturnType<typeof routeInputOf>>
// 点 q の上を通る形を高くする点数
const through = (q: Point) => (pts: Point[]) =>
  pts.slice(1).some((p, i) => {
    const s = pts[i] as Point
    return (
      Math.min(s.x, p.x) <= q.x && q.x <= Math.max(s.x, p.x) && Math.min(s.y, p.y) <= q.y && q.y <= Math.max(s.y, p.y)
    )
  })
    ? 1
    : 0

test("点数を下げる形があれば選び、下げる形が無いか ok を満たさなければ選ばない", () => {
  const input = inputOf()
  const base = route(input)
  const corner = base.points[1] as Point
  const better = cheaperRoute(input, base, by(through(corner)), 2)
  expect(better).not.toBeNull()
  expect(through(corner)(better?.points ?? [])).toBe(0)
  // 点数が下がらない
  expect(
    cheaperRoute(
      input,
      base,
      by(() => 0),
      2,
    ),
  ).toBeNull()
  // どの形も ok でない
  expect(
    cheaperRoute(
      input,
      base,
      by(through(corner), () => false),
      2,
    ),
  ).toBeNull()
})

test("固定した端はその位置のまま選び、手で直した区間のある線は選び直さない", () => {
  const input = inputOf({ exitAt: 0.3 })
  const base = route(input)
  const start = base.points[0]
  // 今の形のほかは、どれも点数が下がる
  const other = (pts: Point[]) => (JSON.stringify(pts) === JSON.stringify(base.points) ? 1 : 0)
  const better = cheaperRoute(input, base, by(other), 2)
  expect(better).not.toBeNull()
  expect(better?.points[0]).toEqual(start)
  const held = inputOf({ exitAt: 0.3, enterAt: 0.1, via: [150] })
  expect(
    cheaperRoute(
      held,
      route(held),
      by(() => 1),
      2,
    ),
  ).toBeNull()
})

test("覚え（cache）を持って形を動かし続けても、覚えなしで描くのと同じ形になる", () => {
  const lines = [line("h", "a", "b"), line("v", "c", "d"), line("w", "a", "d")]
  const cache = newLineCache()
  for (let k = 0; k < 8; k++) {
    const rects = new Map([
      ["a", box(0, 0)],
      ["b", box(200, 100)],
      ["c", box(k * 10, 200)],
      ["d", box(100, 0)],
    ])
    const kept = drawLines(lines, rects, true, { cache }).map(d => d.points)
    expect(kept).toEqual(drawLines(lines, rects, true).map(d => d.points))
  }
})

test("覚えを持って描く線から外した線も、形を動かして戻すと、覚えなしで描くのと同じ形になる", () => {
  const lines = [line("h", "a", "b"), line("v", "c", "d")]
  const cache = newLineCache()
  const at = (cx: number) =>
    new Map([
      ["a", box(0, 0)],
      ["b", box(200, 100)],
      ["c", box(cx, 200)],
      ["d", box(100, 0)],
    ])
  drawLines(lines, at(0), true, { cache })
  // 線 v を描かないあいだに形を動かし、範囲を 2 度変える（2 度目で、前に描いた範囲は今の範囲と同じになる）
  drawLines(lines.slice(0, 1), at(60), true, { cache })
  drawLines(lines.slice(0, 1), at(60), true, { cache })
  const kept = drawLines(lines, at(60), true, { cache }).map(d => d.points)
  expect(kept).toEqual(drawLines(lines, at(60), true).map(d => d.points))
})

test("行く手の箱が多く、試す組み合わせが上限を超える折れ目の数の形は、探さない", () => {
  // a から b への間に、箱を rows 行 cols 列に置く。探した形の折れ目の数の一番多い物を答える
  const deepest = (cols: number, rows: number) => {
    const obstacles = Array.from({ length: cols * rows }, (_, i) =>
      box(120 + (i % cols) * 110, 70 + Math.floor(i / cols) * 90 + (i % cols) * 3),
    )
    const r = { a: box(0, 0), b: box(120 + cols * 110, 70 + rows * 90), elbow: true, margin: 8, via: null, obstacles }
    let bends = 0
    // どの形も今より良くない事にして、探すのを途中で止めさせない
    const better = cheaperRoute(
      r,
      { ...route(r), bends: 2 },
      by(
        () => 1,
        pts => {
          bends = Math.max(bends, pts.length - 2)
          return true
        },
      ),
      2,
    )
    expect(better).toBeNull()
    return { bends, combos: viaCombos(r, 4) }
  }
  const few = deepest(1, 1)
  expect(few.combos).toBeLessThanOrEqual(CHEAPER_COMBOS_MAX)
  expect(few.bends).toBe(4)
  const many = deepest(6, 4)
  expect(many.combos).toBeGreaterThan(CHEAPER_COMBOS_MAX)
  expect(many.bends).toBeLessThan(4)
})
