// 描き方の指針を比べる道具の比べる表（eval/drawing/run.ts の reportText）
import { expect, test } from "bun:test"
import { type Row, reportText } from "../../eval/drawing/tool/records"
import type { Score } from "../../eval/drawing/tool/score"

const zero: Score = {
  shapes: 1,
  lines: 0,
  truncated: 0,
  overlaps: 0,
  crossings: 0,
  sameRuns: 0,
  crossesBox: 0,
  edgeRuns: 0,
  endText: 0,
  reenters: 0,
  words: 1,
  linesOk: 1,
  nestOk: 1,
  missing: [],
  paperUse: 0.5,
}
const row = (key: string, status: Row["status"], score?: Score): Row => ({
  at: "2026-12-13T00:00:00.000Z",
  plan: "p",
  key,
  program: "claude",
  model: "haiku",
  mode: "default",
  strategy: "s",
  subject: key,
  set: "tune",
  repeat: 1,
  injections: "h",
  productOnly: true,
  cli: "",
  status,
  seconds: 10,
  readType: true,
  score,
})

test("途中で終わった回は表に入れず、同じ組の記録は最後の行で数える", () => {
  const text = reportText([
    row("a", "not-joined"),
    row("a", "done", { ...zero, typeOk: 1, chosen: "@matomezu/tree:tree" }),
    row("b", "failed", { ...zero, typeOk: 0, chosen: "@matomezu/html:html" }),
  ])
  const table = text.split("\n").filter(l => l.startsWith("| claude"))
  expect(table).toHaveLength(1)
  expect(table[0]).toContain("| 1 | 1/1 |")
  expect(table[0]).toContain("| 1 / 1 |")
  expect(text).toContain("| s | a | @matomezu/tree:tree（1） |")
  expect(text).not.toContain("html:html（")
  expect(text).toContain("- 2026-12-13T00:00:00.000Z b: failed")
})

test("回し直しの印の付いた回は除き、同じ組のそれより前の回で数える", () => {
  const text = reportText([
    row("a", "done", { ...zero, typeOk: 1, chosen: "@matomezu/tree:tree" }),
    { ...row("a", "done", { ...zero, typeOk: 0, chosen: "@matomezu/html:html" }), stale: true },
  ])
  expect(text).toContain("tree:tree（1）")
  expect(text).not.toContain("html:html（")
})
