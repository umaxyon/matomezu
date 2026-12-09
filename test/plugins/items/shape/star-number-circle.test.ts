// 星形と番号の丸（@matomezu/shape）を、図面の背景とスライドのページのスライドの並びに置く: 星形は字で大きさが変わらず、中身ごとは拡大しない。
// 番号の丸は中身ごと拡大し、字を書かずに置くと、同じ並びの番号の丸の次の番号が入る（base の startProps）
import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import { HOME_ID } from "../../../../web/src/core/folders"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { createBookIn } from "../../../../web/src/plugins/base"
import { NUMBER_CIRCLE, STAR as STAR_SHAPE } from "../../../../web/src/plugins/items/shape/shapes"
import { createMatomezu } from "../../../../web/src/store/create"
import { DRAWING, SLIDE } from "../../../lineup"
import { sequence } from "../../../support"

const STAR = STAR_SHAPE.item.id
const NUMBER = NUMBER_CIRCLE.item.id
type Placed = { id: string; item: string; w?: number; h?: number; scale?: number; props: { caption: string } }
type Page = { id: string; slide?: Placed[] }

function setup(type: string) {
  const instance = createMatomezu({ plugins: BUILTIN, controlCenter: BUILTIN_CONTROL_CENTER, newId: sequence() })
  createBookIn(instance, "s1", { into: HOME_ID, title: "形" })
  const book = Object.keys(instance.state.getState().books).at(-1) as string
  const perform = (id: string, args: object, on: object) =>
    (
      instance.actions as unknown as {
        perform(id: string, a: object, on: object): { ok: boolean; result?: { page?: string } }
      }
    ).perform(id, args, on)
  // スライドのページはバインダに入る
  const into = type === SLIDE ? { into: { newBinder: "スライド" } } : {}
  const page = perform("@matomezu/base:page-add", { type, ...into }, { book }).result?.page as string
  const place = (item: string, x: number, props: object = {}) =>
    expect(perform("@matomezu/slide:slide-place", { item, at: { x, y: 40 }, props }, { page }).ok).toBe(true)
  const slide = () =>
    (pagesOf(instance.state.getState().books[book]!) as unknown as Page[]).find(p => p.id === page)?.slide ?? []
  return { place, slide }
}

for (const type of [DRAWING, SLIDE])
  test(`${type}: 字を書かずに置いた番号の丸は、数字だけのキャプションの一番大きい数の次になる。書いて置けばそのまま`, () => {
    const { place, slide } = setup(type)
    place(NUMBER, 20)
    place(NUMBER, 80)
    place(NUMBER, 140, { caption: "7" })
    place(NUMBER, 200, { caption: "A" })
    place(NUMBER, 260)
    expect(slide().map(s => s.props.caption)).toEqual(["1", "2", "7", "A", "8"])
  })

test("番号の丸は丸いまま中身ごと拡大し、星形は長い字でも置いた大きさのまま（拡大しない）", () => {
  const { place, slide } = setup(SLIDE)
  place(NUMBER, 20)
  place(STAR, 120, { caption: "とても長いキャプションを星の中に書く" })
  const [circle, star] = slide()
  expect(circle!.w).toBe(circle!.h)
  expect(circle!.scale).toBeDefined()
  expect(star!.scale).toBeUndefined()
  expect({ w: star!.w, h: star!.h }).toEqual({ w: 96, h: 92 })
})
