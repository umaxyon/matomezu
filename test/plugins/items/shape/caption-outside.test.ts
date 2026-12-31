// 字を外に出せる形（角丸・ひし形など。字の置き場 captionPlace）: 中と外の切り替えで大きさと置き場を保ち、外では形が絵（ピクトの大きさを変え、線は形につなぐ）
import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import { shapesOf } from "../../../../web/src/core/placed"
import type { Book } from "../../../../web/src/core/schema/book"
import {
  ART_LOOK,
  CANNOT_RESIZE,
  figureResized,
  figureStretchedBy,
  itemAiPlaced,
  NO_FIGURE,
  placedSize,
  portAreasOf,
  shapeFigureOf,
} from "../../../../web/src/plugins/base"
import { DIAMOND, ROUNDED, TRAPEZOID } from "../../../../web/src/plugins/items/shape/shapes"
import { CORE_CATALOG, sizedStore } from "../../../support"

const ready = () => sizedStore()
type Store = ReturnType<typeof ready>
const book = (store: Store) => store.state.getState().books.b1 as Book
const at = (store: Store, id: string) => shapesOf(pagesOf(book(store))[0]!).find(i => i.id === id)!
const page = (store: Store) => pagesOf(book(store))[0]! as never
const place = (store: Store, item: string, props: Record<string, unknown>, x = 100) =>
  store.actions.perform("@matomezu/paper:item-place", { item, at: { x, y: 100 }, props, crowd: "push" }, { page: "p1" })
const update = (store: Store, item: string, props: Record<string, unknown>) =>
  store.actions.perform("@matomezu/paper:item-update", { item, props }, { page: "p1" })
const resize = (store: Store, item: string, args: Record<string, number>) =>
  store.actions.perform("@matomezu/paper:item-resize", { item, ...args }, { page: "p1" })
const sizeAt = (store: Store, id: string) => placedSize(CORE_CATALOG, at(store, id)) as { w: number; h: number }
const figureAt = (store: Store, id: string) => {
  const f = shapeFigureOf(CORE_CATALOG, at(store, id))
  if (f === NO_FIGURE) throw new Error(`${id} has no figure`)
  const s = at(store, id)
  return { x: s.x + f.rect.x, y: s.y + f.rect.y, w: f.rect.w, h: f.rect.h }
}

test("中の形は絵を持たず、ピクトの大きさを変えるアクションを断る", () => {
  const store = ready()
  place(store, ROUNDED.item.id, { caption: "注文する" })
  expect(shapeFigureOf(CORE_CATALOG, at(store, "n1"))).toBe(NO_FIGURE)
  expect(resize(store, "n1", { figureW: 100 }).ok).toBe(false)
})

test("中から外へ切り替えると、前の形の大きさがピクトの大きさになり、ピクトは前の形の所に残る。外から中へは元に戻る", () => {
  const store = ready()
  place(store, DIAMOND.item.id, { caption: "在庫を管理する" })
  const before = at(store, "n1")
  const was = sizeAt(store, "n1")
  expect(update(store, "n1", { captionPlace: "outside" }).ok).toBe(true)
  expect(figureAt(store, "n1")).toEqual({ x: before.x, y: before.y, w: was.w, h: was.h })
  const outside = sizeAt(store, "n1")
  expect(outside.h).toBeGreaterThan(was.h)
  expect(update(store, "n1", { captionPlace: "inside" }).ok).toBe(true)
  const back = at(store, "n1")
  expect({ x: back.x, y: back.y, ...sizeAt(store, "n1") }).toEqual({ x: before.x, y: before.y, ...was })
  expect(back.props).not.toHaveProperty("figure")
})

test("外の形はピクトの大きさを変えられ、線はピクト（形）につなぐ", () => {
  const store = ready()
  place(store, ROUNDED.item.id, { caption: "お客様の注文を受ける", captionPlace: "outside" })
  place(store, ROUNDED.item.id, { caption: "発送する" }, 500)
  expect(resize(store, "n1", { figureW: 90, figureH: 40 }).ok).toBe(true)
  expect(figureAt(store, "n1")).toMatchObject({ w: 90, h: 40 })
  expect(sizeAt(store, "n1").w).toBeGreaterThanOrEqual(90 + 2 * ART_LOOK.padX)
  const areas = portAreasOf(CORE_CATALOG, page(store))
  const area = areas.get("n1")!
  expect(area.figure).toBeDefined()
  expect(area.figure!.h).toBeLessThan(area.h)
  // AI に見せる placed にもピクトの四角（紙の上）。中の形には無い
  const placed = itemAiPlaced(CORE_CATALOG, page(store))
  expect(placed.find(p => p.id === "n1")?.figure).toEqual(figureAt(store, "n1"))
  expect(placed.find(p => p.id === "n2")).not.toHaveProperty("figure")
})

test("外の形の寄せはピクトと字を一緒に寄せる: 左寄せはピクトと字の左の端、右寄せは右の端をそろえる", () => {
  const store = ready()
  place(store, ROUNDED.item.id, { caption: "お客様の注文を受ける", captionPlace: "outside", captionAlign: "left" })
  place(
    store,
    ROUNDED.item.id,
    { caption: "お客様の注文を受ける", captionPlace: "outside", captionAlign: "right" },
    500,
  )
  for (const [id, side] of [
    ["n1", "left"],
    ["n2", "right"],
  ] as const) {
    const f = shapeFigureOf(CORE_CATALOG, at(store, id))
    if (f === NO_FIGURE) throw new Error("no figure")
    const w = sizeAt(store, id).w
    expect(f.align).toBe(side)
    expect(side === "left" ? f.rect.x : w - f.rect.x - f.rect.w).toBe(ART_LOOK.padX)
  }
})

test("寄せた外の形のピクトの大きさを変えると、つかんだ角の反対の辺を保ち、幅は動かしただけ変わる（AI は寄せた側の辺を保つ）", () => {
  const store = ready()
  place(store, ROUNDED.item.id, { caption: "受ける", captionPlace: "outside", captionAlign: "left" })
  const item = at(store, "n1")
  const was = figureAt(store, "n1")
  const size = figureStretchedBy(CORE_CATALOG, item, { x: "right", y: "bottom" }, { x: 20, y: 10 })
  expect(size).toEqual({ w: was.w + 20, h: was.h + 10 })
  const right = figureResized(CORE_CATALOG, item, { w: was.w + 20, h: was.h }, { x: "right", y: "bottom" })
  const left = figureResized(CORE_CATALOG, item, { w: was.w + 20, h: was.h }, { x: "left", y: "bottom" })
  if (right === CANNOT_RESIZE || left === CANNOT_RESIZE) throw new Error("cannot resize")
  const figOn = (s: typeof item) => {
    const f = shapeFigureOf(CORE_CATALOG, s)
    if (f === NO_FIGURE) throw new Error("no figure")
    return { left: s.x + f.rect.x, right: s.x + f.rect.x + f.rect.w }
  }
  expect(figOn(right).left).toBe(was.x)
  expect(figOn(left).right).toBe(was.x + was.w)
  expect(resize(store, "n1", { figureW: was.w + 30 }).ok).toBe(true)
  expect(figureAt(store, "n1").x).toBe(was.x)
})

test("比を保ってピクトの大きさを変えると、大きく変わった方の割合に合わせ、縮めても一番小さいピクトで止まって比が崩れない", () => {
  const store = ready()
  place(store, ROUNDED.item.id, { caption: "受ける", captionPlace: "outside" })
  const item = at(store, "n1")
  const was = figureAt(store, "n1")
  const pulled = (by: { x: number; y: number }) => {
    const size = figureStretchedBy(CORE_CATALOG, item, { x: "right", y: "bottom" }, by, true)
    if (size === CANNOT_RESIZE) throw new Error("cannot resize")
    return size
  }
  // 寄せが真ん中なら、幅は両側へ変わる
  const wide = pulled({ x: was.w / 2, y: 0 })
  expect(wide.w).toBeCloseTo(was.w * 2)
  expect(wide.h).toBeCloseTo(was.h * 2)
  const tall = pulled({ x: 1, y: was.h })
  expect(tall.w).toBeCloseTo(was.w * 2)
  expect(tall.h).toBeCloseTo(was.h * 2)
  const least = pulled({ x: -1000, y: -1000 })
  expect(least.w / least.h).toBeCloseTo(was.w / was.h)
  expect(Math.min(least.w, least.h)).toBeCloseTo(ART_LOOK.minFigure)
})

test("外のまま寄せを変えても、キャプションを直しても、ピクトの紙の上の所を保ち、枠がずれる", () => {
  const store = ready()
  place(store, ROUNDED.item.id, { caption: "受ける", captionPlace: "outside" }, 200)
  const was = figureAt(store, "n1")
  expect(update(store, "n1", { caption: "お客様の注文をカートから受ける" }).ok).toBe(true)
  expect(figureAt(store, "n1")).toEqual(was)
  expect(at(store, "n1").x).toBeLessThan(was.x)
  expect(update(store, "n1", { captionAlign: "left" }).ok).toBe(true)
  expect(figureAt(store, "n1")).toEqual(was)
  expect(at(store, "n1").x).toBe(was.x - ART_LOOK.padX)
  expect(update(store, "n1", { captionAlign: "right" }).ok).toBe(true)
  expect(figureAt(store, "n1")).toEqual(was)
})

test("シェイプもキャプションを直したとき、ピクトの紙の上の所を保つ", () => {
  const store = ready()
  place(store, "@matomezu/art:shape-person", { caption: "客" }, 200)
  const was = figureAt(store, "n1")
  expect(update(store, "n1", { caption: "とても長い名前のお客様の担当者" }).ok).toBe(true)
  expect(figureAt(store, "n1")).toEqual(was)
})

test("台形は字の置き場を持たない", () => {
  const store = ready()
  expect(place(store, TRAPEZOID.item.id, { caption: "入力", captionPlace: "outside" }).ok).toBe(false)
})
