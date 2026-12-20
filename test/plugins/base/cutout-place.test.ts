// 指す物を抜いて重ねる幕の、吹き出しを置く隅: 抜いた所に重ならない隅を右下・左下・右上・左上の順に探す
import { expect, test } from "bun:test"
import { clearCorner, cornerBubbleAt, lastCornerAt } from "../../../web/src/plugins/base/dialog-host/cutout-place"

const view = { width: 1200, height: 800 }
const size = { width: 360, height: 160 }

test("真ん中に余白のあるページなら、右下の隅に置く", () => {
  const page = { left: 400, top: 60, width: 400, height: 600 }
  expect(cornerBubbleAt(size, [page], view)).toEqual({ left: 1200 - 12 - 360, top: 800 - 12 - 160 })
})

test("左右 2 ステージの右のページを抜けば、左のステージの上の左下の隅に置く", () => {
  const right = { left: 620, top: 40, width: 560, height: 700 }
  expect(cornerBubbleAt(size, [right], view)).toEqual({ left: 12, top: 800 - 12 - 160 })
})

test("ステージいっぱいのページで、どの隅も重なれば置かない（横長で低くする）", () => {
  const whole = { left: 0, top: 40, width: 1200, height: 720 }
  expect(cornerBubbleAt(size, [whole], view)).toBeNull()
})

test("右下の隅は、窓の右下から間を空けた所", () => {
  expect(lastCornerAt({ width: 200, height: 40 }, view)).toEqual({ left: 1200 - 12 - 200, top: 800 - 12 - 40 })
})

test("パネルを置く隅も同じ順に探し、どこも重なれば右下", () => {
  const whole = { left: 0, top: 0, width: 1200, height: 800 }
  expect(clearCorner(size, [whole], view)).toBe("bottom-right")
  expect(clearCorner(size, [{ left: 800, top: 600, width: 400, height: 200 }], view)).toBe("bottom-left")
  expect(clearCorner(size, [{ left: 0, top: 400, width: 1200, height: 400 }], view)).toBe("top-right")
})
