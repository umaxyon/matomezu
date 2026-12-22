// シーケンス図の選びと足す所（plugins/page-types/sequence/select.ts）
import { expect, test } from "bun:test"
import {
  moveArgs,
  moveFrom,
  newArrow,
  rangeTo,
  selectedIn,
} from "../../../../web/src/plugins/page-types/sequence/select"
import type { Sequence, Step } from "../../../../web/src/plugins/page-types/sequence/steps"

const call = (id: string, from: string, to: string): Step => ({ kind: "call", id, from, to, caption: id })
const data: Sequence = {
  lifelines: ["a", "b", "c"].map(id => ({ id, caption: id })),
  steps: [
    call("s1", "b", "c"),
    {
      kind: "alt",
      id: "alt",
      sections: [
        { id: "ok", caption: "", steps: [call("s2", "a", "b")] },
        { id: "ng", caption: "", steps: [] },
      ],
    },
    call("s3", "a", "c"),
  ],
}
const at = (id: string) => selectedIn(data, [id])

test("上下の矢印は、囲みの中も上から順にたどり、一番上の上はライフラインへ出る。左右は矢印の端のライフラインへ", () => {
  const down = ["s1"]
  for (let next = moveFrom(data, at("s1"), "down"); next && next !== down.at(-1); )
    [next] = [moveFrom(data, at(next), "down"), down.push(next)]
  expect(down).toEqual(["s1", "alt", "ok", "s2", "ng", "s3"])
  expect(moveFrom(data, at("s1"), "up")).toBe("a")
  expect(moveFrom(data, at("s1"), "left")).toBe("b")
  expect(moveFrom(data, at("s1"), "right")).toBe("c")
  expect(moveFrom(data, at("a"), "right")).toBe("b")
})

test("足す矢印は、選んでいる矢印と同じ両端で、そのすぐ下（above なら上）。区切りを選んでいれば、その中の一番上", () => {
  expect(newArrow(data, at("s1"))).toEqual({ index: 1, steps: [{ kind: "call", from: "b", to: "c" }] })
  expect(newArrow(data, at("s2"), true)).toMatchObject({ into: "ok", index: 0 })
  expect(newArrow(data, at("ng"))).toMatchObject({ into: "ng", index: 0 })
  expect(newArrow(data, at("c"))).toEqual({ steps: [{ kind: "call", from: "c", to: "b" }] })
})

test("続けて選ぶ範囲は、同じ並びの中だけ。別の並びなら、押した物だけ", () => {
  expect(rangeTo(data, ["s1"], "s3")).toEqual(["s1", "alt", "s3"])
  expect(rangeTo(data, ["s1"], "s2")).toEqual(["s2"])
})

test("動かす先の番目は、自分を除いて数える。元の所のすぐ上と下なら、動かさない", () => {
  const to = (index: number) => moveArgs(data, "s1", { index, y: 0 })
  expect([to(0), to(1)]).toEqual([undefined, undefined])
  expect(to(3)).toEqual({ index: 2 })
  expect(moveArgs(data, "s3", { index: 0, y: 0 })).toEqual({ index: 0 })
  expect(moveArgs(data, "s1", { into: "ng", index: 0, y: 0 })).toEqual({ into: "ng", index: 0 })
})
