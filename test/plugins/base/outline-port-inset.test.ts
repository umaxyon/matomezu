// 外形の輪郭から出すつなぎ口（base/outline/outline.ts の outlinePortInset）: 四角の辺の真ん中が輪郭の外になる形は、
// 縦の中心線と、その上下の真ん中の横の線が輪郭と交わる所まで内側に寄せる

import { expect, test } from "bun:test"
import { OUTLINE_RULES, outlinePortInset } from "../../../web/src/plugins/base/outline/outline"

const near = (n: number) => Math.round(n * 1000) / 1000

test("四角・楕円・ひし形・六角形は寄せない", () => {
  for (const form of ["rect", "ellipse", "diamond", "hexagon"] as const) {
    const i = outlinePortInset(OUTLINE_RULES[form].outline({ w: 96, h: 40 }, 14))
    expect([i.top, i.right, i.bottom, i.left].map(near)).toEqual([0, 0, 0, 0])
  }
})

test("平行四辺形と台形は、左右を斜めの辺の食い込みの半分だけ寄せる", () => {
  for (const form of ["parallelogram", "parallelogram-reversed", "trapezoid", "trapezoid-reversed"] as const) {
    const i = outlinePortInset(OUTLINE_RULES[form].outline({ w: 96, h: 40 }, 14))
    expect([i.top, i.right, i.bottom, i.left].map(near)).toEqual([0, 7, 0, 7])
  }
})

test("星は、上の角・左右の角・下の谷につなぐ", () => {
  const size = { w: 200, h: 190 }
  const o = OUTLINE_RULES.star.outline(size, 0)
  if (o.kind !== "polygon") throw new Error("星は多角形")
  const i = outlinePortInset(o)
  expect(near(i.top)).toBe(0)
  expect(near(i.left)).toBe(0)
  expect(near(i.right)).toBe(0)
  // 下は、下の 2 つの角の間の谷（内の角）まで
  const valley = Math.max(...o.points.filter(p => near(p.x) === size.w / 2).map(p => p.y))
  expect(near(i.bottom)).toBe(near(size.h - valley))
  expect(i.bottom).toBeGreaterThan(0)
})
