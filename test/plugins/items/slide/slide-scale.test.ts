// スライドのページの、中身ごと拡大して描く形（テキストレンジとシェイプ）: 置くと拡大率を持ち、角で中身ごと拡大し、辺で枠を変える（plugins/items/slide と base の slideScaleOf）

import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import { HOME_ID } from "../../../../web/src/core/folders"
import type { ItemPage, PlacedShape } from "../../../../web/src/core/placed"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { createBookIn, NO_SIZE, slideAiPlaced, slideAiTruncated, slideScaleOf } from "../../../../web/src/plugins/base"
import { SLIDE_PLACE, SLIDE_RESIZE, SLIDE_UPDATE } from "../../../../web/src/plugins/items/slide/actions"
import { slideClipOfData } from "../../../../web/src/plugins/items/slide/clip"
import { createMatomezu } from "../../../../web/src/store/create"
import { sequence } from "../../../support"

const ROUNDED = "@matomezu/shape:shape-rounded" // 置くときの大きさ 96 × 40
const PERSON = "@matomezu/art:shape-person"
const ELLIPSE = "@matomezu/slide:slide-ellipse"

// background なら図面のページ（slide は背景）、無ければスライドのページ
function setup(background = false) {
  const instance = createMatomezu({ plugins: BUILTIN, controlCenter: BUILTIN_CONTROL_CENTER, newId: sequence() })
  createBookIn(
    instance,
    "s1",
    background
      ? { into: HOME_ID, title: "図面", page: { type: "@matomezu/drawing:drawing", title: "1" } }
      : {
          into: HOME_ID,
          title: "スライド",
          page: { type: "@matomezu/slide-page:slide", title: "1", into: { newBinder: "スライド" } },
        },
  )
  const book = Object.keys(instance.state.getState().books).at(-1) as string
  const perform = (id: string, args: object, on: { page: string }) =>
    (
      instance.actions as unknown as {
        perform(id: string, a: object, on: { page: string }): { ok: boolean; result?: unknown; declined?: string }
      }
    ).perform(id, args, on)
  const pageNow = () => pagesOf(instance.state.getState().books[book]!)[0] as ItemPage & { slide?: PlacedShape[] }
  const page = pageNow().id
  const catalog = instance.catalog.core
  const shape = (id: string) => (pageNow().slide ?? []).find(s => s.id === id) as PlacedShape
  const place = (args: object) => perform(SLIDE_PLACE.id, args, { page })
  const placed = (args: object): string => (place(args).result as { item: string }).item
  return { perform, page, pageNow, catalog, shape, place, placed }
}

test("シェイプを置くと拡大率 2.4 を持ち、外の大きさは置くときの大きさに拡大率をかけた大きさ", () => {
  const s = setup()
  const id = s.placed({ item: ROUNDED, at: { x: 10, y: 20 }, props: { caption: "A" } })
  expect(s.shape(id)).toMatchObject({ w: 230.4, h: 96, scale: 2.4 })
  const sized = slideScaleOf(s.catalog, s.shape(id))
  expect(sized).not.toBe(NO_SIZE)
  if (sized === NO_SIZE) return
  expect(sized.drawn.w).toBeCloseTo(96)
  expect(sized.drawn.h).toBeCloseTo(40)
  expect(sized.outer.w).toBeCloseTo(230.4)
})

test("アートは w だけを書き、高さは中身から決まる（描く大きさに拡大率をかける）", () => {
  const s = setup()
  const id = s.placed({ item: PERSON, props: {} })
  expect(s.shape(id).h).toBeUndefined()
  expect(s.shape(id).scale).toBe(2.4)
  const sized = slideScaleOf(s.catalog, s.shape(id))
  if (sized === NO_SIZE) throw new Error("no size")
  expect(sized.outer.h).toBeCloseTo(sized.drawn.h * 2.4)
  expect(sized.drawn.w).toBeCloseTo((s.shape(id).w ?? 0) / 2.4)
})

test("拡大率を書いて置け、拡大して描かない形には拡大率を書けない", () => {
  const s = setup()
  const id = s.placed({ item: ROUNDED, props: {}, scale: 3.6 })
  expect(s.shape(id)).toMatchObject({ w: 345.6, h: 144, scale: 3.6 })
  expect(s.place({ item: ELLIPSE, props: {}, scale: 2 }).ok).toBe(false)
})

test("図面の背景では、テキストレンジとシェイプは等倍（拡大率 1）で置き、角のつまみで中身ごと拡大する", () => {
  const s = setup(true)
  const id = s.placed({ item: ROUNDED, at: { x: 10, y: 20 }, props: { caption: "A" } })
  expect(s.shape(id)).toMatchObject({ w: 96, h: 40, scale: 1 })
  const art = s.placed({ item: PERSON, props: {} })
  expect(s.shape(art).scale).toBe(1)
  expect(s.shape(art).h).toBeUndefined()
  expect(s.perform(SLIDE_RESIZE.id, { item: id, w: 192, h: 80, withContent: true }, { page: s.page }).ok).toBe(true)
  expect(s.shape(id)).toMatchObject({ w: 192, h: 80, scale: 2 })
  expect(s.place({ item: ELLIPSE, props: {}, scale: 2 }).ok).toBe(false)
})

test("withContent なら中身ごと拡大し（拡大率が幅の倍率で変わり、描く大きさはそのまま）、無ければ枠を変える", () => {
  const s = setup()
  const id = s.placed({ item: ROUNDED, props: {} })
  expect(s.perform(SLIDE_RESIZE.id, { item: id, w: 460.8, h: 192, withContent: true }, { page: s.page }).ok).toBe(true)
  expect(s.shape(id)).toMatchObject({ w: 460.8, h: 192, scale: 4.8 })
  expect(s.perform(SLIDE_RESIZE.id, { item: id, w: 960, h: 192 }, { page: s.page }).ok).toBe(true)
  expect(s.shape(id)).toMatchObject({ w: 960, h: 192, scale: 4.8 })
  const sized = slideScaleOf(s.catalog, s.shape(id))
  if (sized === NO_SIZE) throw new Error("no size")
  expect(sized.drawn.w).toBeCloseTo(200)
  // 書き換えてもフィールドの並びは変わらない
  expect(Object.keys(s.shape(id))).toEqual(["id", "x", "y", "item", "w", "h", "scale", "props"])
})

test("枠を変えて、描く大きさがアイテムの一番小さい大きさより小さくなるなら断る", () => {
  const s = setup()
  const id = s.placed({ item: ROUNDED, props: {} })
  // 外は 40 でも、拡大率 2.4 で割った描く大きさは 16.7 で、一番小さい大きさより小さい
  const done = s.perform(SLIDE_RESIZE.id, { item: id, w: 40, h: 40 }, { page: s.page })
  expect(done.ok).toBe(false)
  expect(s.shape(id)).toMatchObject({ w: 230.4, h: 96 })
})

test("項目を変えても拡大率と大きさは残る", () => {
  const s = setup()
  const id = s.placed({ item: ROUNDED, props: {} })
  expect(s.perform(SLIDE_UPDATE.id, { item: id, props: { caption: "B" } }, { page: s.page }).ok).toBe(true)
  expect(s.shape(id)).toMatchObject({ w: 230.4, h: 96, scale: 2.4 })
})

test("写しは拡大率を持ったまま確かめられ、拡大率の正でない写しは受けない", () => {
  const s = setup()
  const id = s.placed({ item: ROUNDED, props: { caption: "C" }, scale: 3.6 })
  expect(slideClipOfData(s.catalog, { shapes: [s.shape(id)] })?.shapes[0]).toMatchObject({ scale: 3.6 })
  expect(slideClipOfData(s.catalog, { shapes: [{ ...s.shape(id), scale: 0 }] })).toBeNull()
})

test("AI には外の大きさを見せ、切れた文字は、拡大率をかけた要る大きさに枠を変えるよう添える", () => {
  const s = setup()
  const id = s.placed({ item: ROUNDED, props: { caption: "とても長いキャプションで、この幅には一行で収まらない" } })
  expect(slideAiPlaced(s.catalog, s.pageNow())).toEqual([{ id, x: 0, y: 0, w: 230.4, h: 96 }])
  const [cut] = slideAiTruncated(s.catalog, s.pageNow())
  expect(cut?.id).toBe(id)
  const fix = cut?.fixes?.[0]
  expect(fix?.action).toBe(SLIDE_RESIZE.id)
  // 直すと切れが無くなる
  expect(s.perform(SLIDE_RESIZE.id, fix?.args ?? {}, { page: s.page }).ok).toBe(true)
  expect(slideAiTruncated(s.catalog, s.pageNow())).toEqual([])
})
