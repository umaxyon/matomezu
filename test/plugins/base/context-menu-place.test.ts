import { expect, test } from "bun:test"
import { placeMenu } from "../../../web/src/plugins/base/context-menu/place"

const view = { w: 800, h: 600 }
const size = { w: 200, h: 300 }

test("下へ開くメニューは、押した所を左上にし、窓に入らなければはみ出す分だけ戻す（縮めない）", () => {
  expect(placeMenu({ x: 10, y: 20 }, "down", size, view)).toEqual({ at: { x: 10, y: 20 }, height: null })
  expect(placeMenu({ x: 700, y: 500 }, "down", size, view)).toEqual({ at: { x: 600, y: 300 }, height: null })
})

test("上へ開くメニューは、押した所を左下にする", () => {
  expect(placeMenu({ x: 10, y: 500 }, "up", size, view)).toEqual({ at: { x: 10, y: 200 }, height: null })
})

test("上へ開くメニューは、上の空きに入らなければ空きの高さまで縮める（上下に分けた上のステージの下の行から開くとき）", () => {
  // 上の空きは 200 - 4
  expect(placeMenu({ x: 10, y: 200 }, "up", size, view)).toEqual({ at: { x: 10, y: 4 }, height: 196 })
})

test("上の空きが数行も無ければ、縮めずに窓に収まるよう下へずらす", () => {
  expect(placeMenu({ x: 10, y: 50 }, "up", size, view)).toEqual({ at: { x: 10, y: 0 }, height: null })
})

test("窓より高いメニューは、窓の高さまで縮める", () => {
  expect(placeMenu({ x: 10, y: 20 }, "down", { w: 200, h: 700 }, view)).toEqual({ at: { x: 10, y: 0 }, height: 600 })
})
