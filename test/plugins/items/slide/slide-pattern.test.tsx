// 模様（slide-pattern）: 組み込みの値は描き方の形に合い、描ける。描き方ごとに効く項目（密度・起点の隅）。知らない模様は枠だけを描く
import { afterEach, expect, test } from "bun:test"
import { cleanup } from "@testing-library/react"
import {
  PATTERN,
  PATTERN_VALUES,
  type PatternData,
  patternDataOf,
  patternFieldApplies,
} from "../../../../web/src/plugins/items/slide/pattern"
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

test("密度はタイルと円弧に、起点の隅は無地のほかに効く", () => {
  const applies = (draw: PatternData["draw"]) =>
    (["density", "corner"] as const).filter(f => patternFieldApplies({ draw } as PatternData, f))
  expect(applies("tile")).toEqual(["density", "corner"])
  expect(applies("arcs")).toEqual(["density", "corner"])
  expect(applies("gradient")).toEqual(["corner"])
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
      props: { pattern: v.id, density: "dense" },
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
