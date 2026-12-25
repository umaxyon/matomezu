// スライドのページの、中身ごと拡大して描く形（テキストレンジとシェイプ）: 置くと拡大率を持ち、角で中身ごと拡大し、辺で枠を変える（plugins/items/slide と base の slideScaleOf）

import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import { HOME_ID } from "../../../../web/src/core/folders"
import type { ItemPage, PlacedShape } from "../../../../web/src/core/placed"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import {
  createBookIn,
  NO_FIGURE,
  NO_SIZE,
  slideAiPlaced,
  slideAiTruncated,
  slideFigureOf,
  slideScaleOf,
} from "../../../../web/src/plugins/base"
import { SLIDE_PASTE, SLIDE_PLACE, SLIDE_RESIZE, SLIDE_UPDATE } from "../../../../web/src/plugins/items/slide/actions"
import { slideClipOfData } from "../../../../web/src/plugins/items/slide/clip"
import { figureDragged } from "../../../../web/src/plugins/items/slide/layer"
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

test("拡大率のあるシェイプを書いた大きさと拡大率で置く・貼ると、その大きさが残る", () => {
  const s = setup()
  const props = { caption: "A", captionPlace: "outside" }
  const id = s.placed({ item: ROUNDED, at: { x: 10, y: 20 }, w: 480, h: 200, scale: 2.4, props })
  expect(s.shape(id)).toMatchObject({ w: 480, h: 200, scale: 2.4 })
  expect(
    s.perform(
      SLIDE_PASTE.id,
      { shapes: [{ x: 40, y: 50, item: ROUNDED, w: 480, h: 200, scale: 2.4, props }] },
      { page: s.page },
    ).ok,
  ).toBe(true)
  const pasted = (s.pageNow().slide ?? []).at(-1) as PlacedShape
  expect(pasted).toMatchObject({ w: 480, h: 200, scale: 2.4 })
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

test("拡大率を持つ形の字の置き場を切り替えると、描いた形の所と大きさを保つ: 外ではピクトが前の形の所に残り、中に戻すと元の所と大きさに戻る", () => {
  const s = setup()
  const id = s.placed({ item: ROUNDED, at: { x: 10, y: 20 }, props: { caption: "注文を受ける" } })
  const was = s.shape(id)
  expect(s.perform(SLIDE_UPDATE.id, { item: id, props: { captionPlace: "outside" } }, { page: s.page }).ok).toBe(true)
  const out = s.shape(id)
  expect(out.scale).toBe(2.4)
  const fig = slideFigureOf(s.catalog, out)
  if (fig === NO_FIGURE) throw new Error("no figure")
  expect(out.x + fig.x).toBeCloseTo(was.x, 1)
  expect(out.y + fig.y).toBeCloseTo(was.y, 1)
  expect(fig.w).toBeCloseTo(was.w ?? 0, 1)
  expect(fig.h).toBeCloseTo(was.h ?? 0, 1)
  expect(slideAiPlaced(s.catalog, s.pageNow()).find(p => p.id === id)?.figure).toMatchObject({ x: was.x, y: was.y })
  expect(s.perform(SLIDE_UPDATE.id, { item: id, props: { captionPlace: "inside" } }, { page: s.page }).ok).toBe(true)
  const back = s.shape(id)
  expect(back.x).toBeCloseTo(was.x, 1)
  expect(back.y).toBeCloseTo(was.y, 1)
  expect(back.w).toBeCloseTo(was.w ?? 0, 1)
  expect(back.h).toBeCloseTo(was.h ?? 0, 1)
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

test("拡大率を持つアートのピクトの大きさを、描いた大きさで変える: ピクトは拡大率をかけた大きさになり、枠の真ん中と上を保つ。AI に見せる placed にもピクトの四角", () => {
  const s = setup()
  const id = s.placed({ item: PERSON, at: { x: 100, y: 50 }, props: { caption: "利用者" } })
  const before = s.shape(id)
  const scale = before.scale ?? 1
  expect(scale).not.toBe(1)
  const was = slideFigureOf(s.catalog, before)
  const outerWas = slideScaleOf(s.catalog, before)
  if (was === NO_FIGURE || outerWas === NO_SIZE) throw new Error("no figure")
  expect(s.perform(SLIDE_RESIZE.id, { item: id, figureW: was.w * 2, figureH: was.h * 2 }, { page: s.page }).ok).toBe(
    true,
  )
  const after = s.shape(id)
  const now = slideFigureOf(s.catalog, after)
  const outer = slideScaleOf(s.catalog, after)
  if (now === NO_FIGURE || outer === NO_SIZE) throw new Error("no figure")
  expect(now.w).toBeCloseTo(was.w * 2, 0)
  expect(now.h).toBeCloseTo(was.h * 2, 0)
  expect(after.scale).toBe(scale)
  expect(after.y).toBe(before.y)
  expect(after.x + outer.outer.w / 2).toBeCloseTo(before.x + outerWas.outer.w / 2, 0)
  const placed = slideAiPlaced(s.catalog, s.pageNow()).find(p => p.id === id)
  expect(placed?.figure).toEqual({ x: after.x + now.x, y: after.y + now.y, w: now.w, h: now.h })
  // ピクトを持たない形は断る
  const box = s.placed({ item: ROUNDED, at: { x: 10, y: 300 }, props: { caption: "A" } })
  expect(s.perform(SLIDE_RESIZE.id, { item: box, figureW: 50 }, { page: s.page }).ok).toBe(false)
})

test("拡大率を持つアートのピクトの右下の角を引くと、動かした量を拡大率で割った分だけピクトが大きくなる（幅は両側へ）。上の角ならピクトの下の辺を保つ", () => {
  const s = setup()
  const id = s.placed({ item: PERSON, at: { x: 100, y: 50 }, props: { caption: "利用者" } })
  const shape = s.shape(id)
  const scale = shape.scale ?? 1
  const was = slideFigureOf(s.catalog, shape)
  if (was === NO_FIGURE) throw new Error("no figure")
  const start = { x: 0, y: 0 }
  const grown = figureDragged(
    s.catalog,
    { kind: "figure", pointer: 1, start, shape, grip: { right: true, bottom: true } },
    { x: 10 * scale, y: 10 * scale },
  )
  const now = slideFigureOf(s.catalog, grown)
  if (now === NO_FIGURE) throw new Error("no figure")
  expect(now.w).toBeCloseTo(was.w + 20 * scale, 0)
  expect(now.h).toBeCloseTo(was.h + 10 * scale, 0)
  expect(grown.y).toBe(shape.y)
  const raised = figureDragged(
    s.catalog,
    { kind: "figure", pointer: 1, start, shape, grip: { left: true, top: true } },
    { x: 0, y: -10 * scale },
  )
  const up = slideFigureOf(s.catalog, raised)
  if (up === NO_FIGURE) throw new Error("no figure")
  expect(raised.y + up.y + up.h).toBeCloseTo(shape.y + was.y + was.h, 0)
})
