// 鳥の道具で押した物を、伝えるコマンドの引数にする: レコードを名指した物があれば、そのレコードと名指した物だけ。2 つのレコードにまたがれば伝えない。囲んだ字の引用 quote があれば添える
import { expect, test } from "bun:test"
import { tellArgOf } from "../../../web/src/plugins/base/note"

const A = { subject: "s", id: "a" }
const B = { subject: "s", id: "b" }
const records: Record<string, typeof A> = { x: A, y: A, z: B }
const recordOf = (id: string) => records[id]

test("どれもレコードを名指さなければ、押した物の id のまま", () => {
  expect(tellArgOf(["p", "q"], recordOf)).toEqual(["p", "q"])
})

test("同じレコードを名指した物は、そのレコードと名指した物だけ（名指さない物は除く）", () => {
  expect(tellArgOf(["x", "p", "y"], recordOf)).toEqual({ anchors: ["x", "y"], record: A })
})

test("2 つのレコードにまたがれば null", () => {
  expect(tellArgOf(["x", "z"], recordOf)).toBeNull()
})

test("引用を添えると、レコードを名指さない物は id と引用の組", () => {
  expect(tellArgOf(["p"], recordOf, "> 字\n\n")).toEqual({ anchors: ["p"], quote: "> 字\n\n" })
})

test("引用を添えると、レコードを名指した物はそのレコードと引用", () => {
  expect(tellArgOf(["x"], recordOf, "> 字\n\n")).toEqual({ anchors: ["x"], record: A, quote: "> 字\n\n" })
})

test("引用が空なら、添えないときと同じ形", () => {
  expect(tellArgOf(["p"], recordOf, "")).toEqual(["p"])
  expect(tellArgOf(["x"], recordOf, "")).toEqual({ anchors: ["x"], record: A })
})
