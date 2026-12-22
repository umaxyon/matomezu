// シーケンス図の中身の直し方（plugins/page-types/sequence/edit.ts）: 足す・移す・囲む・外す・ライフラインを消す
import { expect, test } from "bun:test"
import {
  addSteps,
  arrowNumbers,
  moveLifeline,
  moveStep,
  placeOf,
  removeLifeline,
  unwrapStep,
  wrapSteps,
} from "../../../../web/src/plugins/page-types/sequence/edit"
import { flatSteps, type Sequence, type Step } from "../../../../web/src/plugins/page-types/sequence/steps"

const call = (id: string, from: string, to: string): Step => ({ kind: "call", id, from, to, caption: id })
const steps: Step[] = [
  call("s1", "a", "b"),
  {
    kind: "alt",
    id: "alt",
    sections: [
      { id: "ok", caption: "合う", steps: [call("s2", "b", "c")] },
      { id: "ng", caption: "合わない", steps: [] },
    ],
  },
  { kind: "remark", id: "r", from: "b", to: "c", caption: "補足" },
]
const data: Sequence = { lifelines: ["a", "b", "c"].map(id => ({ id, caption: id })), steps }
const maker = () => {
  let n = 0
  return () => `n${++n}`
}
const ids = (list: readonly Step[] | undefined) => flatSteps(list ?? []).map(s => s.id)

test("足す先は囲みの区切りか一番外。並びより先の番目・無い区切りには足せない", () => {
  expect(placeOf(addSteps(steps, [call("x", "a", "c")], { into: "ng" }) ?? [], "x")).toEqual({ into: "ng", index: 0 })
  expect(ids(addSteps(steps, [call("x", "a", "c")], { index: 0 }))[0]).toBe("x")
  expect(addSteps(steps, [call("x", "a", "c")], { index: 9 })).toBeUndefined()
  expect(addSteps(steps, [call("x", "a", "c")], { into: "alt" })).toBeUndefined() // 分岐は区切りに入れる
})

test("移す: 区切りの中と外を行き来する。自分の中へは移せない", () => {
  expect(placeOf(moveStep(steps, "s1", { into: "ng" }) ?? [], "s1")).toEqual({ into: "ng", index: 0 })
  expect(placeOf(moveStep(steps, "s2", { index: 0 }) ?? [], "s2")).toEqual({ index: 0 })
  expect(moveStep(steps, "alt", { into: "ok" })).toBeUndefined()
})

test("囲む: 続いて並ぶ物だけ。分岐は最初の区切りに入り、空の区切りが付く。外すと元の並びに戻る", () => {
  const wrapped = wrapSteps(steps, ["alt", "s1"], { kind: "loop", caption: "3 回" }, maker())
  expect(wrapped?.steps.map(s => s.id)).toEqual(["n1", "r"])
  expect(unwrapStep(wrapped?.steps ?? [], "n1")).toEqual(steps)
  expect(wrapSteps(steps, ["s1", "r"], { kind: "loop", caption: "" }, maker())).toBeUndefined()
  expect(wrapSteps(steps, ["s1", "s2"], { kind: "opt", caption: "" }, maker())).toBeUndefined()
  const alt = wrapSteps(steps, ["s1"], { kind: "alt", caption: "条件" }, maker())?.steps[0]
  expect(alt).toMatchObject({ kind: "alt", sections: [{ caption: "条件", steps: [{ id: "s1" }] }, { steps: [] }] })
  expect(unwrapStep(steps, "s1")).toBeUndefined()
})

test("ライフラインを消すと、端の矢印も消え、補足は残る端だけに縮む。最後の 1 つは消せない", () => {
  const next = removeLifeline(data, "c")
  expect(next?.removed).toEqual(["s2"])
  expect(next?.steps.at(-1)).toEqual({ kind: "remark", id: "r", from: "b", caption: "補足" })
  expect(removeLifeline({ lifelines: [{ id: "a", caption: "" }], steps: [] }, "a")).toBeUndefined()
})

test("ライフラインを移す・矢印の番号", () => {
  expect(moveLifeline(data, "a", 2)?.lifelines.map(l => l.id)).toEqual(["b", "c", "a"])
  expect(moveLifeline(data, "a", 3)).toBeUndefined()
  expect([...arrowNumbers(steps)]).toEqual([
    ["s1", 1],
    ["s2", 2],
  ])
})
