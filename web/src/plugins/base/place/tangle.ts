// 並べ方の点数と、並べ方の候補から選ぶ口（純粋な関数）。点数は描いた物のかぶり（clashes.ts。AI に見せる重なりと同じ判定）と、線の交わり・折れ目・長さ、外枠の広さ。
// 選ぶときは、重なり（形どうし・線が形を横切る・文字のかぶり）→ 線の交わり → 線が同じ所を走る、の順に比べて、今の並べ方（候補の先頭）より減るときだけ替える。
// 替えるときは、それが一番少ない候補のうち、折れ目 → 線の長さ → 外枠の広さ、の順に比べて少ない物（同じなら先の候補）
//
//   pickLeastTangled([今の並べ方, 候補 1, …], c => tangleScore(catalog, pageOf(c))) → 選んだ候補

import type { CoreCatalog } from "../../../core/core-catalog"
import type { Point } from "../../../core/geom"
import type { ItemPage } from "../../../core/placed"
import { clashesIn, drawnOf, type Path } from "./clashes"

// 並べ方の点数（どれも少ないほど良い）
export interface TangleScore {
  clashes: number // 形どうしの重なり・線が形を横切る所・文字の在る所のかぶり
  crossings: number // 線どうしが交わる所（端で触れる・T 字に触れる・同じ所を走るのは数えない）
  sameRuns: number // 線どうしが同じ所を走る組
  bends: number // 線の折れ目
  length: number // 線の長さの和
  area: number // 形と線の外枠の広さ
}

// 替えるかを決める項目と、替えるときに同じ物を分ける項目（前が重い）
const DECIDING = ["clashes", "crossings", "sameRuns"] as const
const TIE_BREAKING = ["bends", "length", "area"] as const

type Key = keyof TangleScore
const compare = (a: TangleScore, b: TangleScore, keys: readonly Key[]): number => {
  for (const k of keys) if (a[k] !== b[k]) return a[k] - b[k]
  return 0
}

// 向き p→q→r の回り（左回りなら正、右回りなら負、一直線なら 0）
const turn = (p: Point, q: Point, r: Point) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x))

// 区間 a→b と c→d が、どちらの区間の途中でも交わる（端で触れる・T 字に触れる・重なって走るのは数えない）
const crossesStrictly = (a: Point, b: Point, c: Point, d: Point) =>
  turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0

// 2 本の通り道が交わる所の数
function crossingsOf(a: readonly Point[], b: readonly Point[]): number {
  let n = 0
  for (let i = 1; i < a.length; i++)
    for (let j = 1; j < b.length; j++)
      if (crossesStrictly(a[i - 1] as Point, a[i] as Point, b[j - 1] as Point, b[j] as Point)) n++
  return n
}

const lengthOf = (pts: readonly Point[]) =>
  pts.slice(1).reduce((sum, q, i) => sum + Math.hypot(q.x - (pts[i] as Point).x, q.y - (pts[i] as Point).y), 0)

// ページ page を今の位置で描いたときの点数
export function tangleScore(catalog: CoreCatalog, page: ItemPage): TangleScore {
  const drawn = drawnOf(catalog, page)
  const clashes = clashesIn(drawn)
  const paths: readonly Path[] = drawn.paths
  let crossings = 0
  paths.forEach((p, i) => {
    for (const q of paths.slice(i + 1)) crossings += crossingsOf(p.points, q.points)
  })
  // 外枠: 形の四角と、線の通り道と文字の在る所を囲む四角（道筋を測り直さないよう、描いた物から）
  const xs: number[] = []
  const ys: number[] = []
  for (const r of [...drawn.bodies.map(b => b.rect), ...paths.flatMap(p => p.parts.map(q => q.rect))]) {
    xs.push(r.x, r.x + r.w)
    ys.push(r.y, r.y + r.h)
  }
  for (const q of paths.flatMap(p => p.points)) {
    xs.push(q.x)
    ys.push(q.y)
  }
  return {
    clashes: clashes.filter(c => c.kind !== "same-run").length,
    crossings,
    sameRuns: clashes.filter(c => c.kind === "same-run").length,
    bends: paths.reduce((n, p) => n + Math.max(0, p.points.length - 2), 0),
    length: paths.reduce((n, p) => n + lengthOf(p.points), 0),
    area: xs.length === 0 ? 0 : (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)),
  }
}

// 並べ方の候補 candidates（先頭は今の並べ方）から選んだ物。scoreOf は候補の点数（1 つにつき 1 回呼ぶ）
export function pickLeastTangled<T>(candidates: readonly [T, ...T[]], scoreOf: (c: T) => TangleScore): T {
  const scored = candidates.map(c => ({ c, s: scoreOf(c) }))
  const now = scored[0] as (typeof scored)[number]
  let best = now
  for (const o of scored) {
    const d = compare(o.s, best.s, DECIDING)
    if (d < 0 || (d === 0 && best !== now && compare(o.s, best.s, TIE_BREAKING) < 0)) best = o
  }
  // 替える項目が今と同じなら、今の並べ方のまま
  return compare(best.s, now.s, DECIDING) < 0 ? best.c : now.c
}
