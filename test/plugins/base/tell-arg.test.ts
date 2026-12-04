// 鳥の道具で押した物を、伝えるコマンドの引数にする: レコードを名指した物があれば、そのレコードと名指した物だけ。2 つのレコードにまたがれば伝えない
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
