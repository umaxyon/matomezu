import { expect, test } from "bun:test"
import { type ItemPage, type PlacedShape, replaceShape } from "../../../web/src/core/placed"
import { settledDraft } from "../../../web/src/plugins/paper/placing/draft"
import { blocksOf } from "../../boxes"
import { CORE_CATALOG, shapeOf } from "../../support"

// ダイアログの下書きを重ねたページの整え（paper の settledDraft）: 下書きで変わった形は、どの深さの子でも形の整えに通す

const row = (id: string, checked: boolean) => ({ id, item: "list.row", props: { caption: id, checked } })
const list = {
  id: "l1",
  item: "@matomezu/list:shape-list",
  x: 8,
  y: 40,
  w: 200,
  h: 120,
  props: { caption: "リスト", checklist: true },
  children: [row("r1", true), row("r2", false)],
}
const page = {
  id: "p1",
  title: "P",
  paper: "@matomezu/base:a4",
  orientation: "landscape",
  items: [
    {
      id: "b1",
      item: "@matomezu/box:shape-nest-box",
      x: 40,
      y: 40,
      w: 300,
      h: 240,
      props: {},
      blocks: blocksOf("b1", "箱"),
      shapes: [list],
    },
  ],
} as unknown as ItemPage

test("箱の中のリストのチェックリストを外す下書きは、そのリストの整えに通り、行のチェックが消える", () => {
  const draft = replaceShape(
    page,
    "l1",
    s => ({ ...s, props: { ...s.props, checklist: false } }) as PlacedShape,
  ) as ItemPage
  const settled = settledDraft(CORE_CATALOG, page, draft)
  const rows = (shapeOf(settled, "l1").shape as unknown as typeof list).children
  expect(rows.map(r => "checked" in r.props)).toEqual([false, false])
})

test("下書きで何も変わらなければ、ページをそのまま返す", () => {
  expect(settledDraft(CORE_CATALOG, page, page)).toBe(page)
})

test("子を持つ内包ボックスの縦の位置を下にする下書きは、整えに前の箱を渡し、子が上へずれる", () => {
  const before = page
  const draft = replaceShape(
    before,
    "b1",
    s => ({ ...s, props: { ...s.props, vAlign: "bottom" } }) as PlacedShape,
  ) as ItemPage
  const settled = settledDraft(CORE_CATALOG, before, draft)
  const child = (shapeOf(settled, "b1").shape as unknown as { shapes: { y: number }[] }).shapes[0]
  expect(child?.y).toBeLessThan(list.y)
})

test("下書きで育った形は、確定したときと同じく、近づきすぎる下の形を押して見せる（ほかの下書きは残す）", () => {
  const below = {
    id: "s2",
    item: "@matomezu/box:shape-box",
    x: 40,
    y: 300,
    w: 300,
    h: 80,
    props: {},
    blocks: blocksOf("s2", "下"),
  }
  const two = { ...page, items: [...(page.items ?? []), below] } as unknown as ItemPage
  const draft = replaceShape(two, "b1", s => ({ ...s, h: 300 }) as PlacedShape) as ItemPage
  const settled = settledDraft(CORE_CATALOG, two, draft)
  expect(shapeOf(settled, "b1").shape.h).toBe(300)
  expect(shapeOf(settled, "s2").shape.y).toBeGreaterThanOrEqual(40 + 300)
})
