import { expect, test } from "bun:test"
import { placeMenu } from "../../../web/src/plugins/base/context-menu/place"

const view = { w: 800, h: 600 }
const size = { w: 200, h: 300 }

test("下へ開くメニューは、押した所を左上にし、窓に入らなければはみ出す分だけ戻す", () => {
  expect(placeMenu({ x: 10, y: 20 }, "down", size, view)).toEqual({ x: 10, y: 20 })
  expect(placeMenu({ x: 700, y: 500 }, "down", size, view)).toEqual({ x: 600, y: 300 })
})

test("上へ開くメニューは、押した所を左下にする", () => {
  expect(placeMenu({ x: 10, y: 500 }, "up", size, view)).toEqual({ x: 10, y: 200 })
})

test("上へ開くメニューは、上の空きに入らなければ、窓に収まるよう下へずらす（上下に分けた上のステージの下の行から開くとき）", () => {
  expect(placeMenu({ x: 10, y: 200 }, "up", size, view)).toEqual({ x: 10, y: 0 })
})

test("窓の高さいっぱいのメニューは、どちらへ開いても窓の上端から出す", () => {
  const full = { w: 200, h: 600 }
  expect(placeMenu({ x: 10, y: 20 }, "down", full, view)).toEqual({ x: 10, y: 0 })
  expect(placeMenu({ x: 10, y: 580 }, "up", full, view)).toEqual({ x: 10, y: 0 })
})
