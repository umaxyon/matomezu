// シーケンス図の選びと足す所（plugins/page-types/sequence/select.ts）
import { expect, test } from "bun:test"
import { NO_STATE, NOT_EDITING } from "../../../../web/src/plugin-api"
import { NO_GROW } from "../../../../web/src/plugins/base/place/grow"
import { drawEnds, enclosed, frameDrawn } from "../../../../web/src/plugins/page-types/sequence/frame-draw"
import { layoutSequence } from "../../../../web/src/plugins/page-types/sequence/layout"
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

const laid = layoutSequence(data, {
  paper: { w: 794, h: 1123 },
  grow: NO_GROW,
  numbers: false,
  pictureSize: () => ({ w: 60, h: 56 }),
})
const row = (id: string) => laid.rows.find(r => r.id === id)!
const middle = (id: string) => (row(id).top + row(id).bottom) / 2
const section = (id: string) => laid.blocks.flatMap(b => b.sections).find(s => s.id === id)!

test("引いて囲む物は、触れた物。囲みの途中まで引けば囲みを丸ごと、中だけを引けば中だけ。下から上へ引いても同じ", () => {
  expect(enclosed(data, laid, middle("s1") - 1, middle("s1") + 1)).toEqual({ steps: ["s1"] })
  expect(enclosed(data, laid, middle("s1"), middle("s2"))).toEqual({ steps: ["s1", "alt"] })
  expect(enclosed(data, laid, middle("s2"), middle("s1"))).toEqual({ steps: ["s1", "alt"] })
  expect(enclosed(data, laid, middle("s2") - 1, middle("s2") + 1)).toEqual({ steps: ["s2"] })
})

test("分岐の区切りをまたいで引けば、分岐を丸ごと囲む", () => {
  const ng = section("ng")
  expect(enclosed(data, laid, middle("s2"), ng.y + ng.h - 1)).toEqual({ steps: ["alt"] })
})

test("何にも触れなければ、引いた所に一番近い、入れられる所。空の区切りの中なら、その中", () => {
  const ng = section("ng")
  expect(enclosed(data, laid, ng.y + ng.headH + 1, ng.y + ng.h - 1)).toMatchObject({ slot: { into: "ng", index: 0 } })
  const under = row("s3").bottom + 40
  expect(enclosed(data, laid, under, under + 60)).toMatchObject({ slot: { index: 3 } })
})

test("引いて置く間は、押したページの編集の道具の間だけ（ほかのページ・道具・背景編集・字を書く間は効かない）", () => {
  const stage = { tool: "@matomezu/sequence:edit", edits: "items", editing: NOT_EDITING } as const
  const drawn = { page: "p", kind: "alt" } as const
  expect(frameDrawn(drawn, stage, "p")).toBe("alt")
  expect(frameDrawn(NO_STATE, stage, "p")).toBeUndefined()
  expect(frameDrawn(drawn, stage, "q")).toBeUndefined()
  for (const other of [{ tool: "@matomezu/base:hand" }, { edits: "slide" }, { editing: "caption" }])
    expect(frameDrawn(drawn, { ...stage, ...other } as never, "p")).toBeUndefined()
})

test("別の事（ほかのページ・背景編集・字を書く・鳥ツール）を始めると引く間は終わり、ハンドの間は残る", () => {
  const stage = { tool: "@matomezu/sequence:edit", edits: "items", editing: NOT_EDITING } as const
  const drawn = { page: "p", kind: "loop" } as const
  expect(drawEnds(NO_STATE, stage, "p")).toBe(false)
  expect(drawEnds(drawn, stage, "p")).toBe(false)
  expect(drawEnds(drawn, { ...stage, tool: "@matomezu/base:hand" }, "p")).toBe(false)
  expect(drawEnds(drawn, stage, "q")).toBe(true)
  for (const other of [{ tool: "@matomezu/base:bird" }, { edits: "slide" }, { editing: "caption" }])
    expect(drawEnds(drawn, { ...stage, ...other } as never, "p")).toBe(true)
})
