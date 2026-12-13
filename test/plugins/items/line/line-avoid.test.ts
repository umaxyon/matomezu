// 線が、ほかの形の縁・端の形を中に持つ形の文字・ほかの線を避けて通る（items/line/route.ts・spread.ts の fewerCrossings）を、線を描く形（drawLines）で確かめる
import { expect, test } from "bun:test"
import type { Point } from "../../../../web/src/plugin-api"
import { type PortArea, passes, runsAlongEdge, segmentsCross } from "../../../../web/src/plugins/base"
import { drawLines } from "../../../../web/src/plugins/items/line/drawn"
import type { PlacedLine } from "../../../../web/src/plugins/items/line/placed"

const line = (id: string, from: string, to: string): PlacedLine => ({
  id,
  item: "@matomezu/line:connector-line",
  from,
  to,
  props: {},
})
const box = (x: number, y: number, w = 80, h = 40): PortArea => ({ x, y, w, h })
const pathOf = (lines: PlacedLine[], rects: Map<string, PortArea>, id: string): Point[] =>
  drawLines(lines, rects, true).find(d => d.id === id)?.points ?? []
const crosses = (a: Point[], b: Point[]) =>
  a.slice(1).some((p, i) => b.slice(1).some((q, j) => segmentsCross(a[i] as Point, p, b[j] as Point, q)))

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
    ["x", { ...box(0, 200, 300, 200), texts: [heading] }],
    ["a", { ...box(110, 280), ancestors: ["x"] }],
    ["o", box(110, 0)],
  ])
  const pts = pathOf([line("l", "o", "a")], rects, "l")
  expect(pts.length).toBeGreaterThan(1)
  expect(passes(pts, heading)).toBe(false)
})

test("先の線と交わる線は、交わらない形があればその形にする（折れ目は 2 本まで増やす）", () => {
  const rects = new Map([
    ["a", box(0, 0)],
    ["b", box(200, 100)],
    ["c", box(100, 200)],
    ["d", box(300, 0)],
  ])
  // c から d への線は、1 本だけなら上に出て右へ折れ、a から b への線と交わる
  const alone = pathOf([line("v", "c", "d")], rects, "v")
  const drawn = drawLines([line("h", "a", "b"), line("v", "c", "d")], rects, true)
  const h = drawn.find(d => d.id === "h")?.points ?? []
  const v = drawn.find(d => d.id === "v")?.points ?? []
  expect(crosses(alone, h)).toBe(true)
  expect(crosses(v, h)).toBe(false)
  expect(v.length - 2).toBeLessThanOrEqual(alone.length - 2 + 2)
})
