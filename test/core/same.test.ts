// データの値が同じか（core/same.ts）
import { expect, test } from "bun:test"
import { dataSettledOn, sameData } from "../../web/src/core/same"

test("たどって比べる。フィールドの並びは見ず、undefined のフィールドは無いのと同じ。並びは順も長さも比べる", () => {
  expect(sameData({ a: 1, b: { c: "x" } }, { b: { c: "x" }, a: 1 })).toBe(true)
  expect(sameData({ a: 1, b: undefined }, { a: 1 })).toBe(true)
  expect(sameData({ a: [1, 2] }, { a: [2, 1] })).toBe(false)
  expect(sameData([1], [1, 2])).toBe(false)
  expect(sameData({ a: "x" }, { a: "y" })).toBe(false)
  expect(sameData(null, {})).toBe(false)
  expect(sameData([], {})).toBe(false)
})

test("寄せる: 値の同じ所は前の物をそのまま使い、全部同じなら前の物を返す。id を持つ物の並びは id で組ませる", () => {
  const a = { id: "a", x: 1 }
  const b = { id: "b", x: 2 }
  const c = { id: "c", x: 3 }
  const old = { title: "t", items: [a, b, c] }
  // 中ほどを消して末尾に足しても、残った物は前の物
  const next = dataSettledOn(
    {
      title: "t",
      items: [
        { id: "a", x: 1 },
        { id: "c", x: 3 },
        { id: "d", x: 4 },
      ],
    },
    old,
  )
  expect(next).toEqual({ title: "t", items: [a, c, { id: "d", x: 4 }] })
  expect(next.items[0]).toBe(a)
  expect(next.items[1]).toBe(c)
  // 1 つだけ変われば、ほかは前の物で、変わった物と並びと外側は新しい物
  const moved = dataSettledOn(
    {
      title: "t",
      items: [
        { id: "a", x: 1 },
        { id: "b", x: 9 },
        { id: "c", x: 3 },
      ],
    },
    old,
  )
  expect(moved).not.toBe(old)
  expect(moved.items[0]).toBe(a)
  expect(moved.items[1]).toEqual({ id: "b", x: 9 })
  expect(moved.items[2]).toBe(c)
  // 全部同じなら前の物。undefined のフィールドは無いのと同じ
  expect(dataSettledOn<unknown>({ title: "t", items: [{ ...a }, { ...b }, { ...c }], note: undefined }, old)).toBe(old)
  // 前に在ったフィールドが無くなれば新しい物
  expect(dataSettledOn({ a: 1 }, { a: 1, b: 2 })).toEqual({ a: 1 })
  expect(dataSettledOn({ 0: 1 }, [1, 2])).toEqual({ 0: 1 })
})
