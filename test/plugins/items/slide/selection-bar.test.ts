// 選んだ描画シェイプのバーの置き場所（selection-bar.ts）: 点のつまみが枠の上へ出ていれば下に立ち、立った側でつまみを隠すときだけ枠から離す
import { expect, test } from "bun:test"
import { barRoom, standsBelow } from "../../../../web/src/plugins/items/slide/selection-bar"

const RECT = { x: 100, y: 100, w: 200, h: 80 }

test("点が枠の上へ出ていれば下に立つ。横や下に出た点・枠の辺の上の点では上のまま", () => {
  expect(standsBelow(RECT, 0, [{ x: 150, y: 80 }])).toBe(true)
  expect(standsBelow(RECT, 0, [{ x: 400, y: 120 }])).toBe(false)
  expect(standsBelow(RECT, 0, [{ x: 150, y: 220 }])).toBe(false)
  expect(standsBelow(RECT, 0, [{ x: 150, y: 100 }])).toBe(false)
  expect(standsBelow(RECT, 0, [])).toBe(false)
})

test("回した枠では、枠を囲む四角の上へ出たかで見る（90 度なら、上の辺は y 40）", () => {
  expect(standsBelow(RECT, 90, [{ x: 200, y: 60 }])).toBe(false)
  expect(standsBelow(RECT, -90, [{ x: 200, y: 40 }])).toBe(false)
  expect(standsBelow(RECT, 90, [{ x: 200, y: 20 }])).toBe(true)
})

// 高さ 28 のバーが、右の端をそろえて立つ。上に立てば y 66〜94、下に立てば y 186〜214
const BAR = { x: 0, y: 66, w: 300, h: 28 }
const grip = (x: number, y: number) => ({ x, y, w: 10, h: 10 })

test("つまみが無い・バーの横の外にある・枠の辺の上にあるときは離さない", () => {
  expect(barRoom(RECT, [], BAR)).toEqual({ above: 0, below: 0 })
  expect(barRoom(RECT, [grip(306, 76)], BAR)).toEqual({ above: 0, below: 0 })
  expect(barRoom(RECT, [grip(195, 95), grip(195, 175)], BAR)).toEqual({ above: 0, below: 0 })
})

test("バーに隠れるつまみは、つまみの向こうまで離す。離すのはつまみのある側だけ", () => {
  expect(barRoom(RECT, [grip(150, 70)], BAR)).toEqual({ above: 26, below: 0 })
  expect(barRoom(RECT, [grip(150, 195)], BAR)).toEqual({ above: 0, below: 21 })
})

test("今のバーが上下のどこに立っていても、離す量は同じ", () => {
  expect(barRoom(RECT, [grip(150, 70)], { ...BAR, y: 40 })).toEqual({ above: 26, below: 0 })
  expect(barRoom(RECT, [grip(150, 70)], { ...BAR, y: 186 })).toEqual({ above: 26, below: 0 })
})

test("バーより遠くにあるつまみでは離さない。離した先で別のつまみを隠すときは、その向こうまで離す", () => {
  expect(barRoom(RECT, [grip(150, 40)], BAR)).toEqual({ above: 0, below: 0 })
  expect(barRoom(RECT, [grip(150, 40), grip(200, 70)], BAR)).toEqual({ above: 56, below: 0 })
})
