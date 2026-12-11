// 鳥ツールで押した物を、伝えるコマンドの引数にする: レコードを名指した物があれば、そのレコードと名指した物だけ。2 つのレコードにまたがれば伝えない。囲んだ字の引用 quote があれば添える
import { expect, test } from "bun:test"
import { tellArgOf } from "../../../web/src/plugins/base/note"

const A = { subject: "s", id: "a" }
const B = { subject: "s", id: "b" }
const records: Record<string, typeof A> = { x: A, y: A, z: B }
const recordOf = (id: string) => records[id]
const books: Record<string, string> = { b1: "b1", b2: "b2" }
const bookOf = (id: string) => books[id]

test("どれもレコードを名指さなければ、押した物の id のまま", () => {
  expect(tellArgOf(["p", "q"], recordOf, bookOf)).toEqual(["p", "q"])
})

test("同じレコードを名指した物は、そのレコードと名指した物だけ（名指さない物は除く）", () => {
  expect(tellArgOf(["x", "p", "y"], recordOf, bookOf)).toEqual({ anchors: ["x", "y"], record: A })
})

test("2 つのレコードにまたがれば null", () => {
  expect(tellArgOf(["x", "z"], recordOf, bookOf)).toBeNull()
})

test("引用を添えると、レコードを名指さない物は id と引用の組", () => {
  expect(tellArgOf(["p"], recordOf, bookOf, "> 字\n\n")).toEqual({ anchors: ["p"], quote: "> 字\n\n" })
})

test("引用を添えると、レコードを名指した物はそのレコードと引用", () => {
  expect(tellArgOf(["x"], recordOf, bookOf, "> 字\n\n")).toEqual({ anchors: ["x"], record: A, quote: "> 字\n\n" })
})

test("引用が空なら、添えないときと同じ形", () => {
  expect(tellArgOf(["p"], recordOf, bookOf, "")).toEqual(["p"])
  expect(tellArgOf(["x"], recordOf, bookOf, "")).toEqual({ anchors: ["x"], record: A })
})

test("ブックを名指した物は、そのブック（引用があれば添える）", () => {
  expect(tellArgOf(["b1"], recordOf, bookOf)).toEqual({ book: "b1" })
  expect(tellArgOf(["b1"], recordOf, bookOf, "> 字\n\n")).toEqual({ book: "b1", quote: "> 字\n\n" })
})

test("2 つのブックにまたがるか、ブックとほかの物が混ざれば null", () => {
  expect(tellArgOf(["b1", "b2"], recordOf, bookOf)).toBeNull()
  expect(tellArgOf(["b1", "p"], recordOf, bookOf)).toBeNull()
  expect(tellArgOf(["b1", "x"], recordOf, bookOf)).toBeNull()
})
