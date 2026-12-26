// 描画シェイプのふるまいは各定義に書き（items/slide/item-rules.ts）、書かない形（slide に置けるテキストレンジ・スクラップボックス・シェイプ）は既定のふるまい
import { expect, test } from "bun:test"
import {
  drawnByEnds,
  FRAME_SELECTION,
  lineRuleOf,
  NOT_LINE,
  NOT_PLACED_ALONG,
  NOT_TEXT_ITEM,
  oneLineTextRuleOf,
  placedAlong,
  scalesText,
  selectionRuleOf,
  styleFieldsOf,
  textItemRuleOf,
  writesText,
} from "../../../../web/src/plugins/items/slide/item-rules"
import {
  BLOCK_ARROW,
  CALLOUT,
  FREE_LINE,
  STRAIGHT_LINE,
  TEXT_FRAME,
} from "../../../../web/src/plugins/items/slide/slide"
import { CORE_CATALOG } from "../../../support"

test("線は点の持ち方を、字を書く形は書き方を、矢印は引いて置く大きさを、定義に書く", () => {
  const free = lineRuleOf(CORE_CATALOG, FREE_LINE.id)
  const straight = lineRuleOf(CORE_CATALOG, STRAIGHT_LINE.id)
  expect(free !== NOT_LINE && free.drawn).toBe("free")
  expect(straight !== NOT_LINE && straight.drawn).toBe("ends")
  expect(scalesText(CORE_CATALOG, TEXT_FRAME.id)).toBe(true)
  expect(scalesText(CORE_CATALOG, CALLOUT.id)).toBe(true)
  expect(oneLineTextRuleOf(CORE_CATALOG, BLOCK_ARROW.id)).not.toBe(NOT_TEXT_ITEM)
  expect(scalesText(CORE_CATALOG, BLOCK_ARROW.id)).toBe(false)
  expect(writesText(CORE_CATALOG, BLOCK_ARROW.id)).toBe(true)
  expect(placedAlong(CORE_CATALOG, BLOCK_ARROW.id, { x: 0, y: 0 }, { x: 0, y: 0 }, false, 8)).not.toBe(NOT_PLACED_ALONG)
})

test("始めと終わりの 2 点で向きが決まるのは、直線と矢印だけ", () => {
  expect([STRAIGHT_LINE, BLOCK_ARROW].map(d => drawnByEnds(CORE_CATALOG, d.id))).toEqual([true, true])
  expect([FREE_LINE, TEXT_FRAME, CALLOUT].map(d => drawnByEnds(CORE_CATALOG, d.id))).toEqual([false, false, false])
})

test("slide に置けるテキストレンジ・スクラップボックス・シェイプは何も書かず、既定のふるまい", () => {
  for (const item of [
    "@matomezu/shape:shape-rounded",
    "@matomezu/scrap:shape-scrap-box",
    "@matomezu/art:shape-person",
  ]) {
    expect(CORE_CATALOG.items.get(item)?.capabilities).toContain("@matomezu/slide:on-slide")
    expect(lineRuleOf(CORE_CATALOG, item)).toBe(NOT_LINE)
    expect(textItemRuleOf(CORE_CATALOG, item)).toBe(NOT_TEXT_ITEM)
    expect(writesText(CORE_CATALOG, item)).toBe(false)
    expect(placedAlong(CORE_CATALOG, item, { x: 0, y: 0 }, { x: 9, y: 9 }, true, 8)).toBe(NOT_PLACED_ALONG)
    expect(selectionRuleOf(CORE_CATALOG, item)).toBe(FRAME_SELECTION)
    expect(styleFieldsOf(CORE_CATALOG, item)).toEqual([])
  }
})
