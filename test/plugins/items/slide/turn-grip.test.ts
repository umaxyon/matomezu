// 回すつまみとバー（turn-grip.ts の turnGripRoom）: 回した向きで、回すつまみがバー（回した枠を囲む四角の上、右の端をそろえる）の下に入るときだけ上げる
import { expect, test } from "bun:test"
import { STAND_GAP } from "../../../../web/src/plugins/base/stand/stand-place"
import { BAR_GAP, turnGripRoom } from "../../../../web/src/plugins/items/slide/turn-grip"

const RECT = { x: 100, y: 100, w: 200, h: 80 }

test("回していなければ、つまみはバーの右の外にあるので上げない", () => {
  expect(turnGripRoom(RECT, 0, 1)).toBe(0)
  expect(turnGripRoom(RECT, 0, 2)).toBe(0)
})

test("左へ回すと、右上の角が上がり、つまみがバーの下に入るので、つまみの上の端より上へ上げる", () => {
  expect(turnGripRoom(RECT, -25, 1)).toBe(25)
  // 倍率を上げると枠は大きくなるが、つまみの離れとバーとのすき間は画面の上で一定なので、上げる量も同じ
  expect(turnGripRoom(RECT, -25, 2)).toBe(25)
})

test("右へ回すと、右上の角は下がるので上げない。半回転・90 度でも、つまみは囲む四角の上より下か右の外にある", () => {
  expect(turnGripRoom(RECT, 25, 1)).toBe(0)
  expect(turnGripRoom(RECT, 90, 1)).toBe(0)
  expect(turnGripRoom(RECT, 180, 1)).toBe(0)
})

test("左へ 90 度回すと、つまみは囲む四角の上の辺の外に出て、バーの下に入る", () => {
  expect(turnGripRoom(RECT, -90, 1)).toBe(21)
})

test("バーと枠のすき間は、スタンドがアンカーとの間に空けるすき間と同じ", () => {
  expect(BAR_GAP).toBe(STAND_GAP)
})
