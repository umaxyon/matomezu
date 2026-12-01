// 箱のブロックをその場で書き終えたときにすること
import { expect, test } from "bun:test"
import { cycled, NEW_BLOCK, writeEnd } from "../../../../web/src/plugins/items/box/write"

const blocks = [
  { id: "b0", text: "一", align: "left" as const },
  { id: "b1", text: "二", align: "left" as const },
]

test("今あるブロックは、変えれば書き換え、変わらない・取り消しなら何もせず、空にすれば消す", () => {
  expect(writeEnd(blocks, { block: "b1" }, "三", false)).toEqual({ kind: "update", block: "b1", text: "三" })
  expect(writeEnd(blocks, { block: "b1" }, "二", false)).toEqual({ kind: "none" })
  expect(writeEnd(blocks, { block: "b1" }, null, false)).toEqual({ kind: "none" })
  expect(writeEnd(blocks, { block: "b1" }, "", false)).toEqual({ kind: "remove", block: "b1" })
  expect(writeEnd(blocks, { block: "b1" }, "****", false)).toEqual({ kind: "remove", block: "b1" })
  expect(writeEnd(blocks, { block: "x" }, "三", false)).toEqual({ kind: "none" })
})

test("まだ無いブロックは、書けば足し、空のまま終えたら何もしない。置いた直後の箱がブロックの無いまま終われば箱を消す", () => {
  expect(writeEnd(blocks, { block: NEW_BLOCK }, "三", false)).toEqual({ kind: "add", text: "三" })
  expect(writeEnd(blocks, { block: NEW_BLOCK }, "", false)).toEqual({ kind: "none" })
  expect(writeEnd([], { block: NEW_BLOCK }, "", true)).toEqual({ kind: "remove-box" })
  expect(writeEnd([], { block: NEW_BLOCK }, null, true)).toEqual({ kind: "remove-box" })
  expect(writeEnd([], { block: NEW_BLOCK }, "", false)).toEqual({ kind: "none" })
  expect(writeEnd([blocks[0]!], { block: "b0" }, "", true)).toEqual({ kind: "remove-box" })
  expect(writeEnd(blocks, { block: "b0" }, "", true)).toEqual({ kind: "remove", block: "b0" })
})

test("Tab で巡る先は、最後の次は最初、最初の前は最後", () => {
  expect(cycled(3, 0, 1)).toBe(1)
  expect(cycled(3, 2, 1)).toBe(0)
  expect(cycled(3, 0, -1)).toBe(2)
  expect(cycled(1, 0, 1)).toBe(0)
})
