// フローチャートの並べ方の候補と選び方（flowchart/untangle.ts の chooseLinkOrder と、それを使う page-align）
import { expect, test } from "bun:test"
import { connectorsOf, shapesOf } from "../../../../web/src/core/placed"
import { rectsOf, type TangleScore, tangleScore } from "../../../../web/src/plugins/base"
import { PAGE_ALIGN } from "../../../../web/src/plugins/page-types/flowchart/actions"
import { chooseLinkOrder } from "../../../../web/src/plugins/page-types/flowchart/untangle"
import { FLOWCHART, testPage } from "../../../lineup"
import { CORE_CATALOG } from "../../../support"

const ROUNDED = "@matomezu/shape:shape-rounded"
const BOX = "@matomezu/shape:shape-parallelogram"
const DIAMOND = "@matomezu/shape:shape-diamond"
const LINE = "@matomezu/line:connector-line"
const shape = (id: string, item = BOX) => ({ id, item, x: 0, y: 0, w: 120, h: 56, props: { caption: id } })
const line = (from: string, to: string) => ({ id: `${from}-${to}`, item: LINE, from, to, props: {} })

test("戻る線が枝の線と交わる並びでも、整列のあとは交わらない（分岐から出る線の順の入れ替えか、線の回り道で。ページの線と形の並びは変えない）", () => {
  const items = [
    shape("start", ROUNDED),
    shape("a"),
    shape("q1", DIAMOND),
    shape("b"),
    shape("q2", DIAMOND),
    shape("x"),
    shape("y"),
    shape("end", ROUNDED),
    line("start", "a"),
    line("a", "q1"),
    line("q1", "b"),
    line("q1", "x"),
    line("b", "q2"),
    line("q2", "y"),
    line("q2", "end"),
    line("x", "q2"),
    line("y", "a"),
  ]
  const page = testPage(FLOWCHART, "p", { title: "p", items } as never) as never
  const { next } = PAGE_ALIGN.run(page, {}, { catalog: CORE_CATALOG } as never) as unknown as { next: never }
  expect(tangleScore(CORE_CATALOG, next).crossings).toBe(0)
  expect(connectorsOf(next).map(c => c.id)).toEqual(connectorsOf(page).map(c => c.id))
  expect(shapesOf(next).map(s => s.id)).toEqual(shapesOf(page).map(s => s.id))
})

test("線の回り道で交わりを避けられない直線の線なら、分岐から出る線の順を入れ替えて交わらない並べ方にする（ページの線の並びは変えない）", () => {
  const straight = (from: string, to: string) => ({ ...line(from, to), props: { route: "straight" } })
  const items = [
    shape("start", ROUNDED),
    shape("a"),
    shape("q1", DIAMOND),
    shape("b"),
    shape("q2", DIAMOND),
    shape("x"),
    shape("y"),
    shape("end", ROUNDED),
    straight("start", "a"),
    straight("a", "q1"),
    straight("q1", "b"),
    straight("q1", "x"),
    straight("b", "q2"),
    straight("q2", "y"),
    straight("q2", "end"),
    straight("x", "q2"),
    straight("y", "a"),
  ]
  const page = testPage(FLOWCHART, "p", { title: "p", items } as never) as never
  const { next } = PAGE_ALIGN.run(page, {}, { catalog: CORE_CATALOG } as never) as unknown as { next: never }
  // q2 の下へは end が続き、y は横の列（線の順を入れ替えなければ y が下で、戻る線が 2 本と交わる）
  const r = rectsOf(CORE_CATALOG, next)
  expect(r.get("end")?.x).toBe(r.get("q2")?.x)
  expect(r.get("y")?.x).toBeGreaterThan(r.get("q2")?.x as number)
  expect(connectorsOf(next).map(c => c.id)).toEqual(connectorsOf(page).map(c => c.id))
})

const zero: TangleScore = { clashes: 0, crossings: 0, sameRuns: 0, bends: 0, length: 0, area: 0 }

test("どの候補も同じ点数なら元の並びのまま。並べた位置が同じ候補は 1 度だけ点数を付ける", () => {
  const links = [
    { from: "q", to: "a" },
    { from: "q", to: "b" },
    { from: "q", to: "c" },
  ]
  let scored = 0
  const chosen = chooseLinkOrder(
    links,
    () => ({
      key: "same",
      score: () => {
        scored++
        return zero
      },
    }),
    64,
  )
  expect(chosen).toBe(links)
  expect(scored).toBe(1)
})

test("組み合わせが多くても、点数を付けるのは上限まで。良くなった順は残す", () => {
  // 線が 3 本出る形が 20 個（6 の 20 乗の組）。1 回りで今の順と、形ごとにほかの 5 つの順を見るので 101 回になるところを上限（64）で止める。
  // q0 の線の順が [c, b, a] なら交わりが減る
  const links = Array.from({ length: 20 }, (_, i) =>
    ["a", "b", "c"].map(t => ({ from: `q${i}`, to: `${t}${i}` })),
  ).flat()
  let scored = 0
  const chosen = chooseLinkOrder(
    links,
    l => ({
      key: JSON.stringify(l),
      score: () => {
        scored++
        return { ...zero, crossings: l[0]?.to === "c0" && l[1]?.to === "b0" ? 0 : 1 }
      },
    }),
    64,
  )
  expect(scored).toBe(64)
  expect(chosen.slice(0, 3).map(l => l.to)).toEqual(["c0", "b0", "a0"])
  expect(chosen.slice(3)).toEqual(links.slice(3))
})
