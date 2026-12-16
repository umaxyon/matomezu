// スクロールの外の物を見える所へずらす量
import { expect, test } from "bun:test"
import { shift } from "../../../web/src/plugins/base/landmark/scroll-to-see"

test("収まっていれば動かさず、下へ外れていれば下の端に、上へ外れていれば上の端に、ゆとりを空けて合わせる", () => {
  expect(shift(100, 200, 0, 600)).toBe(0)
  expect(shift(580, 640, 0, 600)).toBe(52)
  expect(shift(-30, 40, 0, 600)).toBe(-42)
})

test("見える所に入りきらない物は、始まりを合わせる", () => {
  expect(shift(300, 1200, 0, 600)).toBe(288)
})
