// アバターの切り抜き: 画像を正方形の枠に収め、丸で切り抜く所を決める（丸はいつも画像の中）
import { expect, test } from "bun:test"
import {
  cropGrab,
  cropMoved,
  cropResized,
  cropSource,
  cropStart,
  MIN_RADIUS,
} from "../../../web/src/plugins/base/settings/avatar-crop"

const WIDE = { width: 400, height: 200 } // 枠 200 に収めると 200×100（上下に 50 ずつ空く）

test("初めの丸は、画像の真ん中の、画像に収まるいちばん大きな丸。切り抜く所は画像の px の正方形", () => {
  const crop = cropStart(200, WIDE)
  expect(crop).toMatchObject({ cx: 100, cy: 100, r: 50 })
  expect(cropSource(crop)).toEqual({ x: 100, y: 0, size: 200 })
})

test("中をドラッグすると動き、画像からはみ出す分は止まる", () => {
  const crop = cropStart(200, WIDE)
  expect(cropMoved(crop, 30, 0)).toMatchObject({ cx: 130, cy: 100 })
  expect(cropMoved(crop, 500, 40)).toMatchObject({ cx: 150, cy: 100 })
  expect(cropSource(cropMoved(crop, -500, 0))).toEqual({ x: 0, y: 0, size: 200 })
})

test("縁をドラッグすると大きさが変わる。画像より大きくはならず、下限より小さくもならない", () => {
  const crop = cropStart(200, WIDE)
  expect(cropResized(crop, 130, 100).r).toBe(30)
  expect(cropResized(crop, 190, 100).r).toBe(50)
  expect(cropResized(crop, 101, 100).r).toBe(MIN_RADIUS)
  // 端の近くで大きくすると、中心をずらして画像に収める
  const small = cropMoved(cropResized(crop, 120, 100), 100, 0)
  expect(small).toMatchObject({ cx: 180, r: 20 })
  expect(cropResized(small, 180, 150)).toMatchObject({ cx: 150, r: 50 })
})

test("押した所でつかむ物: 縁の近く・丸の中・外", () => {
  const crop = cropStart(200, WIDE)
  expect(cropGrab(crop, 150, 100)).toBe("edge")
  expect(cropGrab(crop, 145, 100)).toBe("edge")
  expect(cropGrab(crop, 100, 100)).toBe("inside")
  expect(cropGrab(crop, 10, 100)).toBe("none")
})
