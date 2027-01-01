// 星の段階評価（@matomezu/rating:shape-rating）: 星の列をピクトに、字をその下に置く。値は星の数を超えず刻みの倍数で、押した所・つまみを引いた所から値と星の数が決まる。
// ピクトの四隅のつまみ（item-resize の figureH）は星の大きさを変え、星の数は変えない

import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import { type PlacedShape, shapesOf } from "../../../../web/src/core/placed"
import type { Book } from "../../../../web/src/core/schema/book"
import { placedSize, starGap } from "../../../../web/src/plugins/base"
import { ART_LOOK } from "../../../../web/src/plugins/base/art/size"
import {
  draggedMax,
  pictSize,
  pressedValue,
  RATING,
  valueFits,
  withMax,
  withStep,
} from "../../../../web/src/plugins/items/rating/rating"
import { figureStretched } from "../../../../web/src/plugins/paper/placing/shown"
import { CORE_CATALOG, sizedStore } from "../../../support"

const ready = () => sizedStore()
type Store = ReturnType<typeof ready>
const book = (store: Store) => store.state.getState().books.b1 as Book
const at = (store: Store, id: string) => shapesOf(pagesOf(book(store))[0]!).find(i => i.id === id)!
const place = (store: Store, props: Record<string, unknown>) =>
  store.actions.perform(
    "@matomezu/paper:item-place",
    { item: RATING.id, at: { x: 100, y: 100 }, props, crowd: "push" },
    { page: "p1" },
  )
const update = (store: Store, props: Record<string, unknown>) =>
  store.actions.perform("@matomezu/paper:item-update", { item: "n1", props }, { page: "p1" })
const sizeAt = (store: Store) => placedSize(CORE_CATALOG, at(store, "n1")) as { w: number; h: number }

test("置くと星 5 つ・値 0・1 刻みで、大きさは星の列と余白（字が無ければ字の行は無い）", () => {
  const store = ready()
  expect(place(store, {}).ok).toBe(true)
  expect(at(store, "n1").props).toMatchObject({ value: 0, max: 5, step: "whole", valueShown: "hidden", starSize: 20 })
  const stars = 5 * 20 + 4 * starGap(20)
  expect(sizeAt(store)).toEqual({ w: Math.max(ART_LOOK.minW, stars + 2 * ART_LOOK.padX), h: 20 + 2 * ART_LOOK.padY })
  expect(update(store, { caption: "使いやすさ" }).ok).toBe(true)
  expect(sizeAt(store).h).toBe(20 + 2 * ART_LOOK.padY + ART_LOOK.gap + ART_LOOK.line)
})

test("値は星の数を超えず、刻みの倍数でなければ断る", () => {
  const store = ready()
  place(store, {})
  expect(update(store, { value: 3 }).ok).toBe(true)
  expect(update(store, { value: 6 }).ok).toBe(false)
  expect(update(store, { value: 2.5 }).ok).toBe(false)
  expect(update(store, { step: "half", value: 2.5 }).ok).toBe(true)
  expect(update(store, { value: 2.25 }).ok).toBe(false)
  expect(update(store, { max: 2 }).ok).toBe(false) // 値 2.5 が超える
  expect(valueFits({ value: 10, max: 10, step: "whole" })).toBe(true)
})

test("押した星までの値にし、同じ値なら 0。0.5 刻みなら星の左半分は半分", () => {
  const p = { value: 0, max: 5, step: "whole" as const, starSize: 20 }
  const pitch = 20 + starGap(20)
  expect(pressedValue(p, 2)).toBe(1)
  expect(pressedValue(p, 2 * pitch + 15)).toBe(3)
  expect(pressedValue({ ...p, value: 3 }, 2 * pitch + 15)).toBe(0)
  expect(pressedValue({ ...p, step: "half" }, 2 * pitch + 5)).toBe(2.5)
  expect(pressedValue({ ...p, step: "half" }, 2 * pitch + 15)).toBe(3)
  expect(pressedValue(p, 99 * pitch)).toBe(5) // 外は端の星
})

test("星の数のつまみは引いた所に一番近い数（1〜10）で、値が超えれば丸める", () => {
  const pitch = 20 + starGap(20)
  expect(draggedMax({ starSize: 20 }, 3 * pitch - starGap(20))).toBe(3)
  expect(draggedMax({ starSize: 20 }, 3 * pitch + 2)).toBe(3)
  expect(draggedMax({ starSize: 20 }, -50)).toBe(1)
  expect(draggedMax({ starSize: 20 }, 50 * pitch)).toBe(10)
  expect(withMax({ value: 4.5 }, 3)).toEqual({ max: 3, value: 3 })
  expect(withStep({ value: 2.5 }, "whole")).toEqual({ step: "whole", value: 3 })
})

test("ピクトの四隅のつまみ（figureH）は星の大きさを変え、星の数はそのまま。値の数を出すとピクトが広がる", () => {
  const store = ready()
  place(store, { value: 2 })
  expect(
    store.actions.perform("@matomezu/paper:item-resize", { item: "n1", figureW: 300, figureH: 30 } as never, {
      page: "p1",
    }).ok,
  ).toBe(true)
  expect(at(store, "n1").props).toMatchObject({ starSize: 30, max: 5, value: 2 })
  const hidden = pictSize({ max: 5, starSize: 30, step: "whole", valueShown: "hidden" })
  const shown = pictSize({ max: 5, starSize: 30, step: "whole", valueShown: "shown" })
  expect(hidden).toEqual({ w: 5 * 30 + 4 * starGap(30), h: 30 })
  expect(shown.w).toBeGreaterThan(hidden.w)
})

test("比を保ってピクトの角を引くと、星の数はそのままで、引いた分だけ星が大きくなる", () => {
  const store = ready()
  place(store, { value: 2 })
  const was = at(store, "n1") as PlacedShape & { props: { starSize: number } }
  const pulled = figureStretched(CORE_CATALOG, was, { x: "right", y: "bottom", figure: true }, { x: 0, y: 10 }, true)
  expect(pulled.props).toMatchObject({ starSize: was.props.starSize + 10, max: 5, value: 2 })
})

test("色を書くとその色で塗り、null で消すとテーマの色に戻る", () => {
  const store = ready()
  place(store, {})
  expect(update(store, { color: "#ff0000" }).ok).toBe(true)
  expect(at(store, "n1").props).toMatchObject({ color: "#ff0000" })
  expect(update(store, { color: null }).ok).toBe(true)
  expect(at(store, "n1").props).not.toHaveProperty("color")
})
