// 模様（slide-pattern）: 組み込みの値は描き方の形に合い、描ける。描き方ごとに効く項目（密度・起点の隅）。知らない模様は枠だけを描く
import { afterEach, expect, test } from "bun:test"
import { cleanup } from "@testing-library/react"
import { handlePointsOf, KEEP_FRAME, movedHandleProps } from "../../../../web/src/plugins/items/slide/item-rules"
import {
  type Corner,
  PATTERN,
  PATTERN_VALUES,
  type PatternData,
  patternDataOf,
  patternFieldApplies,
  spacingHandleOf,
  spacingMovedTo,
} from "../../../../web/src/plugins/items/slide/pattern"
import { GRADIENT_FROM, GRADIENT_TO } from "../../../../web/src/plugins/items/slide/slide"
import { SLIDE, testBinder, testBook, testPage, withSlide } from "../../../lineup"
import { renderScreen } from "../../../screen"
import { CORE_CATALOG } from "../../../support"

afterEach(cleanup)

const PATTERN_ITEM = "@matomezu/slide:slide-pattern"
const UNKNOWN = "@ex/gone:pattern-x"

test("組み込みの模様は、どれも描き方の形に合う。値の id を書かなければ点。機能台帳に無い値は描き方が無い", () => {
  for (const value of PATTERN_VALUES) {
    expect(PATTERN.value.safeParse(value.data).success).toBe(true)
    expect(patternDataOf(CORE_CATALOG, value.id)).toEqual(value.data as PatternData)
  }
  expect(patternDataOf(CORE_CATALOG, undefined)?.draw).toBe("tile")
  expect(patternDataOf(CORE_CATALOG, UNKNOWN)).toBeUndefined()
})

test("間隔と起点の隅はタイルと円弧に、始まりと終わりはグラデーションに効く", () => {
  const applies = (draw: PatternData["draw"]) =>
    (["spacing", "corner", "ends"] as const).filter(f => patternFieldApplies({ draw } as PatternData, f))
  expect(applies("tile")).toEqual(["spacing", "corner"])
  expect(applies("arcs")).toEqual(["spacing", "corner"])
  expect(applies("gradient")).toEqual(["ends"])
  expect(applies("solid")).toEqual([])
})

test("スライドに置いた模様は、どれも落ちずに描け、知らない模様は枠だけを描く", () => {
  const items = [
    ...PATTERN_VALUES.map((v, i) => ({
      id: `p${i}`,
      item: PATTERN_ITEM,
      x: 0,
      y: 0,
      w: 100,
      h: 80,
      props: { pattern: v.id, spacing: 0.6 },
    })),
    { id: "u", item: PATTERN_ITEM, x: 0, y: 0, w: 100, h: 80, props: { pattern: UNKNOWN } },
  ]
  renderScreen({
    books: [
      testBook("b1", "スライド", [
        testBinder("b1-s", "スライド", SLIDE, withSlide(testPage(SLIDE, "p1", { title: "1" }), items)),
      ]),
    ],
  })
  const tiles = PATTERN_VALUES.filter(v => (v.data as PatternData).draw === "tile").length
  const tags = [...document.querySelectorAll("svg *")].map(e => e.tagName)
  expect(tags.filter(t => t === "pattern")).toHaveLength(tiles)
  expect(tags.filter(t => t === "linearGradient")).toHaveLength(1)
  // 知らない模様は、模様を描かない（枠だけの要素）
  const placed = [...document.querySelectorAll("[data-item]")]
  expect(placed).toHaveLength(items.length)
  expect(placed.filter(el => el.querySelector("svg") === null)).toHaveLength(1)
})

// つまみの規則に渡す、選んだ形（枠は 100 × 80）
const subject = (props: Record<string, unknown>) => ({ props, size: { w: 100, h: 80 }, catalog: CORE_CATALOG })

test("グラデーションは始まりと終わりのつまみを出し、動かした点は枠の中に収める", () => {
  const gradient = { pattern: "@matomezu/slide:pattern-gradient" }
  expect(handlePointsOf(PATTERN_ITEM, subject(gradient))).toEqual({
    points: [GRADIENT_FROM, GRADIENT_TO],
    reframe: KEEP_FRAME,
  })
  const ends = { ...gradient, from: { x: 0, y: 0.5 }, to: { x: 0.4, y: 0.5 } }
  expect(handlePointsOf(PATTERN_ITEM, subject(ends)).points).toEqual([ends.from, ends.to])
  // 無地には出さない
  expect(handlePointsOf(PATTERN_ITEM, subject({ pattern: "@matomezu/slide:pattern-solid" })).points).toEqual([])
  expect(handlePointsOf(PATTERN_ITEM, subject({ pattern: UNKNOWN })).points).toEqual([])
  expect(
    movedHandleProps(
      PATTERN_ITEM,
      [
        { x: -0.2, y: 0.33333 },
        { x: 1.5, y: 0.5 },
      ],
      subject(gradient),
    ),
  ).toEqual({ from: { x: 0, y: 0.333 }, to: { x: 1, y: 0.5 } })
})

test("間隔のつまみ: 起点の隅から内へ模様 1 つ分ずつ、隅から 40px 以上の所に置き、引いた長さの比で間隔を変える", () => {
  const size = { w: 200, h: 100 }
  const dots = patternDataOf(CORE_CATALOG, "@matomezu/slide:pattern-dots") as PatternData
  const arcs = patternDataOf(CORE_CATALOG, "@matomezu/slide:pattern-arcs") as PatternData
  const stripes = patternDataOf(CORE_CATALOG, "@matomezu/slide:pattern-stripes") as PatternData
  // 点のタイルは 16 × 16
  const cases: [string, PatternData, Corner, number, { x: number; y: number }][] = [
    // ×1.6 は 25.6px 進んで 1 つ分が約 36px なので 2 つ分（51.2px）
    ["右下・×1.6", dots, "bottom-right", 1.6, { x: (200 - 51.2) / 200, y: (100 - 51.2) / 100 }],
    ["左上・×4", dots, "top-left", 4, { x: 64 / 200, y: 64 / 100 }],
    ["右上・×0.6 は 3 つ分", dots, "top-right", 0.6, { x: (200 - 28.8) / 200, y: 28.8 / 100 }],
    ["左下・角度のあるタイルも回さない", stripes, "bottom-left", 4, { x: 72 / 200, y: (100 - 72) / 100 }],
    [
      "円弧は 45 度の向きの弧の上",
      arcs,
      "bottom-right",
      1.6,
      { x: (200 - (28 * 1.6) / Math.SQRT2) / 200, y: (100 - (28 * 1.6) / Math.SQRT2) / 100 },
    ],
  ]
  for (const [, data, corner, spacing, at] of cases) {
    const got = spacingHandleOf(data, corner, spacing, size)
    expect(got?.x).toBeCloseTo(at.x, 6)
    expect(got?.y).toBeCloseTo(at.y, 6)
    // 動かさなければ同じ間隔、内へ 2 倍の所なら 2 倍
    expect(spacingMovedTo(data, corner, spacing, size, got as { x: number; y: number })).toBe(spacing)
  }
  const at = spacingHandleOf(dots, "top-left", 1, size) as { x: number; y: number }
  expect(spacingMovedTo(dots, "top-left", 1, size, { x: at.x * 2, y: at.y * 2 })).toBe(2)
  // 取れる範囲で止まり、2 桁に丸まる
  expect(spacingMovedTo(dots, "top-left", 1, size, { x: 1, y: 1 })).toBe(4)
  expect(spacingMovedTo(dots, "top-left", 1, size, { x: 0, y: 0 })).toBe(0.6)
  expect(spacingMovedTo(dots, "top-left", 1, size, { x: at.x * 1.33333, y: at.y * 1.33333 })).toBe(1.33)
  // 枠の外に出るときは枠の縁に止める
  expect(spacingHandleOf(dots, "top-left", 4, { w: 50, h: 50 })).toEqual({ x: 1, y: 1 })
  // 間隔の効かない描き方には無い
  expect(spacingHandleOf({ draw: "gradient" }, "top-left", 1, size)).toBeUndefined()
})

test("間隔のつまみは選んだ形の規則から出し、動かすと間隔を書く（既定の 1.6 なら外す）", () => {
  const dots = { pattern: "@matomezu/slide:pattern-dots" }
  const [at] = handlePointsOf(PATTERN_ITEM, subject(dots)).points
  expect(at).toBeDefined()
  expect(movedHandleProps(PATTERN_ITEM, [at as { x: number; y: number }], subject(dots))).toEqual({ spacing: null })
  // 起点の隅（既定は右下）まで寄せると、いちばん狭い間隔
  expect(movedHandleProps(PATTERN_ITEM, [{ x: 1, y: 1 }], subject(dots))).toEqual({ spacing: 0.6 })
})
