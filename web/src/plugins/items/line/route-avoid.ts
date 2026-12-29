// 線がほかの箱を避ける: ほかの箱を通らない折れ線の候補を挙げ（routeCandidates）、折れ目・長さ・余白で選ぶ（pickCandidate）。箱の矩形だけで動く純粋な関数

import type { Point } from "../../../plugin-api"
import type { Rect } from "./geom"
import { axisOfSide, endSide, fixedAts, fixedPlaces } from "./route-ends"
import {
  type Axis,
  blockedByAny,
  type EndsAt,
  flip,
  LOOP_DEPTH,
  type RouteInput,
  type RouteShape,
  segmentBlocked,
  shapePoints,
  shapeStart,
} from "./route-shape"

// 線の側の決まり: 自動の形（route）がほかの箱を通るときだけ、通らない形を探して使う（pickCandidate）。
// 配置の戦略が使えるよう、候補の列挙（routeCandidates）は、箱の矩形だけで動く純粋な関数にしてある。戦略は、候補の
// 尺度（折れ目の数、長さ、ほかの箱との余白）で別の候補を選び、両端の位置と via として書き込めば、手で直した形と同じく保たれる

// 折れ線の候補。bends は折れ目の数、length は長さ、clearance はほかの箱との一番近い距離（ほかの箱が無ければ Infinity）
export interface Candidate {
  shape: RouteShape
  points: Point[]
  bends: number
  length: number
  clearance: number
}

// 探す折れ目の数の上限（L 字 1、Z 字・コの字 2、3、S 字 4）
export const MAX_BENDS = 4

// ほかの箱を通らない折れ線の候補を、全部挙げる（順番は決まっているが、選ぶのは呼ぶ側。route は pickCandidate）。
// 固定の端があれば、その辺と位置から出入りする形だけ
// minBends より折れ目の少ない形は挙げない。fewest は candidatesWith と同じ
export function routeCandidates(r: RouteInput, maxBends = MAX_BENDS, minBends = 1, fewest = false): Candidate[] {
  const f = fixedPlaces(r)
  return candidatesWith(
    r,
    fixedAts(r),
    f.a ? axisOfSide(f.a.side) : null,
    f.b ? axisOfSide(f.b.side) : null,
    maxBends,
    fewest,
    minBends,
    pts => (!f.a || endSide(r.a, pts, false) === f.a.side) && (!f.b || endSide(r.b, pts, true) === f.b.side),
  )
}

// 線の側の選び方: 折れ目の少ない方、同じなら短い方、それも同じならほかの箱から離れた方（同じなら先に挙げた方）
export function pickCandidate(list: Candidate[]): Candidate | null {
  let best: Candidate | null = null
  for (const c of list) {
    if (!best || c.bends < best.bends) {
      best = c
      continue
    }
    if (c.bends > best.bends) continue
    if (c.length < best.length - 0.5 || (Math.abs(c.length - best.length) <= 0.5 && c.clearance > best.clearance))
      best = c
  }
  return best
}

// 両端の箱を囲む矩形（外へ margin 広げる）に掛かるほかの箱
function nearObstacles(r: RouteInput): Rect[] {
  const { a, b, margin, obstacles } = r
  const lo = { x: Math.min(a.x, b.x) - margin, y: Math.min(a.y, b.y) - margin }
  const hi = { x: Math.max(a.x + a.w, b.x + b.w) + margin, y: Math.max(a.y + a.h, b.y + b.h) + margin }
  return obstacles.filter(o => o.x < hi.x && o.x + o.w > lo.x && o.y < hi.y && o.y + o.h > lo.y)
}

// fewest が true なら、候補が見つかった折れ目の数で探すのをやめる（route が使う。折れ目の多い形まで全部試すと重いため）
// 道筋に関わりうるほかの箱だけを残す。候補の道はどれも、両端の箱の外 LOOP_DEPTH と、行く手の箱の脇 margin までの範囲に収まるので、
// その範囲に掛からない箱は結果を変えない。描画は、これで絞った入力を覚えておく鍵にする（ドラッグ中に遠くの箱が動いても探し直さない）
export function scopeObstacles(r: RouteInput): Rect[] {
  const { a, b, margin, obstacles } = r
  const near = nearObstacles(r)
  const d = Math.max(LOOP_DEPTH, margin)
  const x0 = Math.min(a.x - d, b.x - d, ...near.map(o => o.x - margin)),
    x1 = Math.max(a.x + a.w + d, b.x + b.w + d, ...near.map(o => o.x + o.w + margin))
  const y0 = Math.min(a.y - d, b.y - d, ...near.map(o => o.y - margin)),
    y1 = Math.max(a.y + a.h + d, b.y + b.h + d, ...near.map(o => o.y + o.h + margin))
  return obstacles.filter(o => o.x < x1 && o.x + o.w > x0 && o.y < y1 && o.y + o.h > y0)
}

const AXES: readonly Axis[] = ["horizontal", "vertical"]

// 途中の区間が k 個の形で、exit の向きに出て enter の向きに入れるか
const axesFit = (exit: Axis, enter: Axis, k: number): boolean => (exit === enter) === (k % 2 === 1)

// 途中の区間を置いてみる位置: 両端の箱の間の真ん中、両端の箱の外（LOOP_DEPTH）、行く手にあるほかの箱の脇（margin）
function viaCoords(r: RouteInput): { xs: number[]; ys: number[] } {
  const { a, b, margin } = r
  const near = nearObstacles(r)
  const coords = (k: "x" | "y"): number[] => {
    const size = k === "x" ? "w" : "h"
    const [p, q] = a[k] < b[k] ? [a, b] : [b, a]
    const set = [
      a[k] - LOOP_DEPTH,
      a[k] + a[size] + LOOP_DEPTH,
      b[k] - LOOP_DEPTH,
      b[k] + b[size] + LOOP_DEPTH,
      ...near.flatMap(o => [o[k] - margin, o[k] + o[size] + margin]),
    ]
    if (q[k] > p[k] + p[size]) set.push((p[k] + p[size] + q[k]) / 2)
    return [...new Set(set.map(v => Math.round(v)))]
  }
  return { xs: coords("x"), ys: coords("y") }
}

// exit の向きに出る形の、途中の区間 k 個それぞれを置いてみる位置
const viaSets = (exit: Axis, k: number, xs: number[], ys: number[]): number[][] =>
  Array.from({ length: k }, (_, i) => ((i % 2 === 0) === (exit === "horizontal") ? xs : ys))

// 折れ目が bends 本の候補を挙げる（routeCandidates）ときの、途中の区間の位置の組み合わせの数。候補を挙げる重さの目安で、挙げずに数える
export function viaCombos(r: RouteInput, bends: number): number {
  const f = fixedPlaces(r)
  const { xs, ys } = viaCoords(r)
  const k = bends - 1
  let n = 0
  for (const exit of AXES)
    for (const enter of AXES) {
      if ((f.a && axisOfSide(f.a.side) !== exit) || (f.b && axisOfSide(f.b.side) !== enter)) continue
      if (axesFit(exit, enter, k)) n += viaSets(exit, k, xs, ys).reduce((m, s) => m * s.length, 1)
    }
  return n
}

// accept を満たさない形は挙げない（fewest で探すのをやめるのも、accept を満たす候補が見つかった折れ目の数で）
export function candidatesWith(
  r: RouteInput,
  at: EndsAt,
  fixedExit: Axis | null,
  fixedEnter: Axis | null,
  maxBends = MAX_BENDS,
  fewest = false,
  minBends = 1,
  accept: (pts: Point[]) => boolean = () => true,
): Candidate[] {
  const { a, b, margin, obstacles } = r
  const { xs, ys } = viaCoords(r)
  const out: Candidate[] = []
  for (let k = minBends - 1; k + 1 <= maxBends; k++) {
    if (fewest && out.length) break
    for (const exit of AXES) {
      if (fixedExit && fixedExit !== exit) continue
      for (const enter of AXES) {
        if (fixedEnter && fixedEnter !== enter) continue
        if (!axesFit(exit, enter, k)) continue
        const sets = viaSets(exit, k, xs, ys)
        for (const via of unblockedVias(a, exit, at, sets, obstacles)) {
          const shape = { exit, enter, via }
          const pts = shapePoints(a, b, shape, at)
          if (
            !pts ||
            pts.length - 2 !== k + 1 ||
            pts.some((p, i) => i >= 2 && straightJoint(pts[i - 2] as Point, pts[i - 1] as Point, p))
          ) {
            continue // 折れ目が重なるか、折れずにまっすぐ続く所がある（もっと折れ目の少ない形と同じ）
          }
          if (!accept(pts) || !roomy(pts, margin) || blockedByAny(pts, obstacles)) continue
          out.push({ shape, points: pts, bends: k + 1, length: lengthOf(pts), clearance: clearanceOf(pts, obstacles) })
        }
      }
    }
  }
  return out
}

// p → q → r が折れずにまっすぐ続くか
export function straightJoint(p: Point, q: Point, r: Point): boolean {
  return (p.x === q.x && q.x === r.x) || (p.y === q.y && q.y === r.y)
}

// 途中の区間の位置の組み合わせ（sets の i 番目から via の i 番目を選ぶ。[[1, 2], [3]] なら [1, 3], [2, 3] の順）のうち、
// 始点の箱 a から exit の向きに出て、選んだ位置までで引ける区間が、ほかの箱 obstacles のどれの中も通らない物。
// 区間は前の位置から順に決まるので、中を通る区間ができたら、その先の組み合わせは試さない（どれも形にしても中を通るので候補にならない）
function unblockedVias(a: Rect, exit: Axis, at: EndsAt, sets: number[][], obstacles: readonly Rect[]): number[][] {
  const out: number[][] = []
  if (sets.length === 0) return [[]]
  const via: number[] = []
  const walk = (i: number, from: Point, axis: Axis) => {
    if (i === sets.length) {
      out.push([...via])
      return
    }
    for (const v of sets[i] as number[]) {
      const start = i === 0 ? shapeStart(a, exit, v, at.exitAt ?? null) : from
      if (!start) continue
      const to = axis === "horizontal" ? { x: v, y: start.y } : { x: start.x, y: v }
      if ((to.x !== start.x || to.y !== start.y) && segmentBlocked(start, to, obstacles)) continue
      via.push(v)
      walk(i + 1, to, flip(axis))
      via.pop()
    }
  }
  walk(0, { x: 0, y: 0 }, exit)
  return out
}

// 最初と最後の区間（箱から出る・入る区間）が margin 以上あるか（矢印が箱の角に詰まらないように）
function roomy(pts: Point[], margin: number): boolean {
  const len = (p: Point, q: Point) => Math.abs(p.x - q.x) + Math.abs(p.y - q.y)
  return (
    len(pts[0] as Point, pts[1] as Point) >= margin &&
    len(pts[pts.length - 2] as Point, pts[pts.length - 1] as Point) >= margin
  )
}

export function lengthOf(pts: Point[]): number {
  return pts
    .slice(1)
    .reduce((s, q, i) => s + Math.abs(q.x - (pts[i] as Point).x) + Math.abs(q.y - (pts[i] as Point).y), 0)
}

// 線とほかの箱の一番近い距離
function clearanceOf(pts: Point[], obstacles: Rect[]): number {
  let best = Infinity
  for (const o of obstacles) {
    for (let i = 1; i < pts.length; i++) {
      const [p, q] = [pts[i - 1] as Point, pts[i] as Point]
      const dx = Math.max(o.x - Math.max(p.x, q.x), 0, Math.min(p.x, q.x) - (o.x + o.w))
      const dy = Math.max(o.y - Math.max(p.y, q.y), 0, Math.min(p.y, q.y) - (o.y + o.h))
      best = Math.min(best, Math.hypot(dx, dy))
    }
  }
  return best
}
