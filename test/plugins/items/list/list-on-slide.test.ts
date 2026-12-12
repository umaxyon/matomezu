// リスト（@matomezu/list）を、スライドのページのスライドの並びと図面の背景に置く: 中身ごと拡大して描き、高さは行の中身に合わせる（幅だけを変える）。
// 行のアクションはスライドの並びのリストにも効く。紙の上のリストは今のまま（w・h を持ち、行が入らなければスクロール）
import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import { HOME_ID } from "../../../../web/src/core/folders"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { createBookIn, NO_SIZE, slideScaleOf, stretchOf } from "../../../../web/src/plugins/base"
import type { ListRow } from "../../../../web/src/plugins/items/list/list"
import { LIST_SIZE, listFitHeight } from "../../../../web/src/plugins/items/list/size"
import { PLACED_SCALE } from "../../../../web/src/plugins/page-types/slide-page/scale"
import { createMatomezu } from "../../../../web/src/store/create"
import { DRAWING, SLIDE } from "../../../lineup"
import { sequence } from "../../../support"

const LIST = "@matomezu/list:shape-list"
type Placed = {
  id: string
  item: string
  w?: number
  h?: number
  scale?: number
  props: { caption: string; checklist: boolean; addButton: boolean }
  children?: ListRow[]
}
type Page = { id: string; slide?: Placed[]; items?: Placed[] }
type Result = { ok: boolean; result?: { page?: string } }

function setup(type: string) {
  const instance = createMatomezu({ plugins: BUILTIN, controlCenter: BUILTIN_CONTROL_CENTER, newId: sequence() })
  createBookIn(instance, "s1", { into: HOME_ID, title: "リスト" })
  const book = Object.keys(instance.state.getState().books).at(-1) as string
  const perform = (id: string, args: object, on: object) =>
    (instance.actions as unknown as { perform(id: string, a: object, on: object): Result }).perform(id, args, on)
  const into = type === SLIDE ? { into: { newBinder: "スライド" } } : {}
  const page = perform("@matomezu/base:page-add", { type, ...into }, { book }).result?.page as string
  const pageNow = () =>
    (pagesOf(instance.state.getState().books[book]!) as unknown as Page[]).find(p => p.id === page) as Page
  const onSlide = () => pageNow().slide?.find(s => s.item === LIST) as Placed
  return { instance, perform, page, pageNow, onSlide }
}

for (const [type, scale] of [
  [SLIDE, PLACED_SCALE],
  [DRAWING, 1],
] as const)
  test(`${type}: スライドの並びに置いたリストは拡大率を持ち、h を書かず、高さは行の中身に合わせる`, () => {
    const { instance, perform, page, onSlide } = setup(type)
    expect(perform("@matomezu/slide:slide-place", { item: LIST, at: { x: 40, y: 40 } }, { page }).ok).toBe(true)
    const placed = onSlide()
    expect(placed.scale).toBe(scale)
    expect(placed.h).toBeUndefined()
    const empty = slideScaleOf(instance.catalog.core, placed as never)
    if (empty === NO_SIZE) throw new Error("no size")
    expect(empty.drawn.h).toBe(listFitHeight([], empty.drawn.w, placed.props))

    // 行を足すと下へ伸びる（AI の行のアクションもスライドの並びのリストに効く）
    for (const caption of ["資料を集める", "下書きを書く", "見直す"])
      expect(perform("@matomezu/list:row-add", { list: placed.id, props: { caption } }, { page }).ok).toBe(true)
    const grown = onSlide()
    expect(grown.children?.map(r => r.props.caption)).toEqual(["資料を集める", "下書きを書く", "見直す"])
    const after = slideScaleOf(instance.catalog.core, grown as never)
    if (after === NO_SIZE) throw new Error("no size")
    expect(after.drawn.h).toBeGreaterThan(empty.drawn.h)
    expect(after.drawn.h).toBe(listFitHeight(grown.children ?? [], after.drawn.w, grown.props))
  })

test("スライドのリストの幅を変えても h は書かない（高さは中身から）", () => {
  const { perform, page, onSlide } = setup(SLIDE)
  perform("@matomezu/slide:slide-place", { item: LIST, at: { x: 40, y: 40 } }, { page })
  const id = onSlide().id
  const w = (onSlide().w ?? 0) + 120
  expect(perform("@matomezu/slide:slide-resize", { item: id, w, h: 900 }, { page }).ok).toBe(true)
  expect(onSlide().w).toBe(w)
  expect(onSlide().h).toBeUndefined()
})

test("リストは紙の上では幅も高さも変え、スライドの並びでは幅だけを変える", () => {
  const { instance } = setup(DRAWING)
  expect(stretchOf(instance.catalog.core, LIST, "items")).toBe("both")
  expect(stretchOf(instance.catalog.core, LIST, "slide")).toBe("width")
})

test("図面の紙の上に置いたリストは今のまま、w・h を持つ", () => {
  const { perform, page, pageNow } = setup(DRAWING)
  expect(perform("@matomezu/paper:item-place", { item: LIST, at: { x: 100, y: 100 } }, { page }).ok).toBe(true)
  const placed = pageNow().items?.find(i => i.item === LIST)
  expect(placed).toMatchObject({ w: LIST_SIZE.w, h: LIST_SIZE.h })
  expect(placed?.scale).toBeUndefined()
})

test("行のあるリストの写しをスライドに貼ると、行も付き、行の id は振り直す", () => {
  const { perform, page, onSlide, pageNow } = setup(SLIDE)
  perform("@matomezu/slide:slide-place", { item: LIST, at: { x: 40, y: 40 } }, { page })
  const id = onSlide().id
  perform("@matomezu/list:row-add", { list: id, props: { caption: "資料を集める" } }, { page })
  const copy = onSlide()
  expect(perform("@matomezu/slide:slide-paste", { shapes: [{ ...copy, x: 400 }] }, { page }).ok).toBe(true)
  const lists = (pageNow().slide ?? []).filter(s => s.item === LIST)
  expect(lists).toHaveLength(2)
  const pastedList = lists[1] as Placed
  expect(pastedList.children?.map(r => r.props.caption)).toEqual(["資料を集める"])
  expect(pastedList.children?.[0]?.id).not.toBe(copy.children?.[0]?.id)
  // 中身に無いフィールドは断る
  expect(perform("@matomezu/slide:slide-paste", { shapes: [{ ...copy, x: 400, rows: [] }] }, { page }).ok).toBe(false)
})

test("スライドのバインダ背景に置いたリストにも、行のアクションが効く", () => {
  const { instance, perform } = setup(SLIDE)
  const book = Object.keys(instance.state.getState().books).at(-1) as string
  const binder = (instance.state.getState().books[book] as unknown as { lineup: { background?: { id: string } }[] })
    .lineup[0]
  const bg = binder?.background?.id as string
  expect(bg).toBeDefined()
  const placed = perform("@matomezu/slide:slide-place", { item: LIST, at: { x: 40, y: 40 } }, { page: bg })
  expect(placed.ok).toBe(true)
  const list = (placed.result as { item: string }).item
  expect(perform("@matomezu/list:row-add", { list, props: { caption: "目次" } }, { page: bg }).ok).toBe(true)
  const after = (instance.state.getState().books[book] as unknown as { lineup: { background?: Page }[] }).lineup[0]
  expect(after?.background?.slide?.find(s => s.id === list)?.children?.map(r => r.props.caption)).toEqual(["目次"])
})
