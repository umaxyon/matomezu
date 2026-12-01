// 箱のブロックをその場で書き終えたときにすること
import { expect, test } from "bun:test"
import { cycled, NEW_BLOCK, writeEnd } from "../../../../web/src/plugins/items/box/write"

const blocks = [
  { id: "b0", text: "一", align: "left" as const },
  { id: "b1", text: "二", align: "left" as const },
]

test("今あるブロックは、変えれば書き換え、変わらない・取り消しなら何もせず、空にすれば消す", () => {
  expect(writeEnd(blocks, { block: "b1" }, "三")).toEqual({ kind: "update", block: "b1", text: "三" })
  expect(writeEnd(blocks, { block: "b1" }, "二")).toEqual({ kind: "none" })
  expect(writeEnd(blocks, { block: "b1" }, null)).toEqual({ kind: "none" })
  expect(writeEnd(blocks, { block: "b1" }, "")).toEqual({ kind: "remove", block: "b1" })
  expect(writeEnd(blocks, { block: "b1" }, "****")).toEqual({ kind: "remove", block: "b1" })
  expect(writeEnd(blocks, { block: "x" }, "三")).toEqual({ kind: "none" })
})

test("まだ無いブロックは、書けば足し、空のまま終えたら何もしない（ブロックの無い箱でも）", () => {
  expect(writeEnd(blocks, { block: NEW_BLOCK }, "三")).toEqual({ kind: "add", text: "三" })
  expect(writeEnd(blocks, { block: NEW_BLOCK }, "")).toEqual({ kind: "none" })
  expect(writeEnd([], { block: NEW_BLOCK }, "")).toEqual({ kind: "none" })
  expect(writeEnd([], { block: NEW_BLOCK }, null)).toEqual({ kind: "none" })
})

test("Tab で巡る先は、最後の次は最初、最初の前は最後", () => {
  expect(cycled(3, 0, 1)).toBe(1)
  expect(cycled(3, 2, 1)).toBe(0)
  expect(cycled(3, 0, -1)).toBe(2)
  expect(cycled(1, 0, 1)).toBe(0)
})
