// 並べ方の点数と、候補から選ぶ口（base/place/tangle.ts の tangleScore・pickLeastTangled）
import { expect, test } from "bun:test"
import { pickLeastTangled, type TangleScore, tangleScore } from "../../../web/src/plugins/base"
import { DRAWING, testPage } from "../../lineup"
import { CORE_CATALOG } from "../../support"

const SHAPE = "@matomezu/shape:shape-rounded"
const LINE = "@matomezu/line:connector-line"
const shape = (id: string, x: number, y: number, w = 80, h = 40) => ({ id, item: SHAPE, x, y, w, h, props: {} })
const line = (id: string, from: string, to: string, props: object = {}) => ({
  id,
  item: LINE,
  from,
  to,
  props: { route: "straight", ...props },
})
const scoreOf = (items: object[]) => {
  const page = testPage(DRAWING, "p", { title: "p", items } as never) as never
  return tangleScore(CORE_CATALOG, page)
}

test("形どうしの重なり・線が形を横切る所・文字のかぶりは clashes に、線どうしが同じ所を走る組は sameRuns に数える", () => {
  expect(scoreOf([shape("a", 0, 0), shape("b", 60, 20)]).clashes).toBe(1)
  const through = scoreOf([shape("a", 0, 100), shape("m", 200, 100), shape("b", 400, 100), line("l", "a", "b")])
  expect(through.clashes).toBe(1)
  const pinned = { route: "elbow", exitAt: 0.375, enterAt: 0.875 }
  const run = scoreOf([
    shape("a", 0, 0),
    shape("b", 300, 0),
    shape("c", 600, 0),
    line("l", "a", "b", pinned),
    line("k", "a", "c", pinned),
  ])
  expect(run.sameRuns).toBe(1)
})

test("線どうしが交わる所を数え、端で触れる・T 字に触れるだけの線は数えない", () => {
  // a→d と b→c が X に交わる
  const x = scoreOf([
    shape("a", 0, 0),
    shape("b", 300, 0),
    shape("c", 0, 300),
    shape("d", 300, 300),
    line("l", "a", "d"),
    line("k", "b", "c"),
  ])
  expect(x.crossings).toBe(1)
  // 同じ形から出る 2 本は端で触れるだけ
  const fan = scoreOf([
    shape("a", 0, 0),
    shape("b", 300, 0),
    shape("c", 300, 300),
    line("l", "a", "b"),
    line("k", "a", "c"),
  ])
  expect(fan.crossings).toBe(0)
})

test("折れ目・線の長さ・外枠の広さ", () => {
  const s = scoreOf([shape("a", 0, 0), shape("b", 200, 0), line("l", "a", "b")])
  expect(s).toMatchObject({ bends: 0, length: 120, area: 280 * 40 })
  const elbow = scoreOf([shape("a", 0, 0), shape("b", 200, 200), line("l", "a", "b", { route: "elbow" })])
  expect(elbow.bends).toBeGreaterThan(0)
})

const score = (o: Partial<TangleScore>): TangleScore => ({
  clashes: 0,
  crossings: 0,
  sameRuns: 0,
  bends: 0,
  length: 0,
  area: 0,
  ...o,
})

test("重なり・交わり・同じ所を走るが今より減る候補だけに替え、折れ目・長さ・広さは今と同じなら見ない", () => {
  const now = { name: "now", s: score({ crossings: 1, length: 900 }) }
  const shorter = { name: "shorter", s: score({ crossings: 1, length: 100 }) }
  expect(pickLeastTangled([now, shorter], c => c.s).name).toBe("now")
  // 交わりは重なりより軽い: 重なりが増えるなら交わりが減っても替えない
  const worse = { name: "worse", s: score({ clashes: 1 }) }
  expect(pickLeastTangled([now, worse], c => c.s).name).toBe("now")
})

test("替えるときは、替える項目が一番少ない候補のうち、折れ目 → 長さ → 広さが少ない物。同じなら先の候補", () => {
  const now = { name: "now", s: score({ crossings: 2 }) }
  const long = { name: "long", s: score({ length: 900 }) }
  const short = { name: "short", s: score({ length: 100 }) }
  const same = { name: "same", s: score({ length: 100 }) }
  const one = { name: "one", s: score({ crossings: 1 }) }
  expect(pickLeastTangled([now, one, long, short, same], c => c.s).name).toBe("short")
})
