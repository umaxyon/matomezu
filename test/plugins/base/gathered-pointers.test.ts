// 縁にまとめるマークポインタの表（plugins/base/stand/gathered-pointers.tsx）: 縁ごとに集め、一番近い物を先頭に、付けた物の数と絵の種類を数える
import { expect, test } from "bun:test"
import { newGathered } from "../../../web/src/plugins/base/stand/gathered-pointers"

const seen = { x: 0, y: 0, w: 100, h: 100 }
const entry = (near: readonly number[], anchor: string, { look = "note", key = "top" } = {}) => ({
  at: { edge: "top" as const, near, seen, key, anchor },
  look,
  icon: null,
  label: anchor,
  show: () => undefined,
})

test("同じ縁の物を集め、近い物が先頭。同じ物に付いた物は 1 件、同じ絵は 1 つ", () => {
  const table = newGathered()
  table.put("a", entry([50], "1"))
  table.put("b", entry([10], "2"))
  table.put("c", entry([50], "1", { look: "read" }))
  table.put("d", entry([1], "3", { key: "bottom" }))
  const [top, bottom, ...rest] = table.all()
  expect(rest).toEqual([])
  expect([top?.first.label, top?.count, top?.icons.map(i => i.look)]).toEqual(["2", 2, ["note", "read"]])
  expect([bottom?.first.label, bottom?.count]).toEqual(["3", 1])
  table.drop("b")
  expect([table.all()[0]?.first.label, table.all()[0]?.count]).toEqual(["1", 1])
})
test("並びごと隠れて遠さが同じ物は、物そのものの近さで比べる", () => {
  const table = newGathered()
  table.put("a", entry([20, 90, 0, 0], "遠い"))
  table.put("b", entry([20, 30, 60, 0], "近い"))
  expect(table.all()[0]?.first.label).toBe("近い")
})
test("同じ中身を入れ直しても、変わったと知らせない", () => {
  const table = newGathered()
  let changes = 0
  table.subscribe(() => {
    changes += 1
  })
  table.put("a", entry([1], "1"))
  table.put("a", entry([1], "1"))
  expect(changes).toBe(1)
})
