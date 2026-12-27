// 押す物の下に開いた物を、見えている所に収める置き方
import { expect, test } from "bun:test"
import { keepOpenedIn } from "../../../web/src/plugins/base/stand/opened-in-sight"

const seen = { left: 100, top: 0, right: 500, bottom: 400 }
const opener = (left: number, top: number) => ({ left, top, right: left + 60, bottom: top + 20 })
const below = (left: number, top: number, w: number, h: number) => ({
  left,
  top: top + 24,
  right: left + w,
  bottom: top + 24 + h,
})

test("見えている所に入れば動かさず、右にはみ出せばその分だけ左へ、広すぎれば左をそろえる", () => {
  expect(keepOpenedIn(below(200, 50, 100, 100), opener(200, 50), seen)).toEqual({ x: 0, above: false })
  expect(keepOpenedIn(below(450, 50, 100, 100), opener(450, 50), seen)).toEqual({ x: -50, above: false })
  expect(keepOpenedIn(below(450, 50, 600, 100), opener(450, 50), seen)).toEqual({ x: -350, above: false })
})

test("下に入らず上なら入るときだけ、上に開く", () => {
  expect(keepOpenedIn(below(200, 350, 100, 100), opener(200, 350), seen).above).toBe(true)
  expect(keepOpenedIn(below(200, 200, 100, 300), opener(200, 200), seen).above).toBe(false)
})
