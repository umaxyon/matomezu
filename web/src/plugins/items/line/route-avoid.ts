// 線がほかの箱を避ける: ほかの箱を通らない折れ線の候補を挙げ（routeCandidates）、折れ目・長さ・余白で選ぶ（fewestCandidate）。箱の矩形だけで動く純粋な関数

import type { Point } from "../../../plugin-api"
import { runsAlongAnyEdge } from "../../base"
import type { Rect } from "./geom"
import { axisOfSide, endSide, fixedAts, fixedPlaces } from "./route-ends"
import {
  type Axis,
  barsAcross,
  blockedByAny,
  type EndsAt,
  endCoord,
  flip,
  LOOP_DEPTH,
  type RouteInput,
  type RouteShape,
  shapePoints,
  shapeStart,
  shapeTrace,
} from "./route-shape"

// 線の側の決まり: 自動の形（route）がほかの箱を通るときだけ、通らない形を探して使う（fewestCandidate）。
// 候補の探し方は、箱の矩形だけで動く純粋な関数にしてある

// 折れ線の候補。bends は折れ目の数、length は長さ
export interface Candidate {
  shape: RouteShape
  points: Point[]
  bends: number
  length: number
}

// 探す折れ目の数の上限（L 字 1、Z 字・コの字 2、3、S 字 4）
export const MAX_BENDS = 4

// 候補の両端の条件: 端の位置 at、出る向き exit と入る向き enter（null はどちらでも）、点の並びの条件 accept
export interface CandidateEnds {
  at: EndsAt
  exit: Axis | null
  enter: Axis | null
  accept?: (pts: Point[]) => boolean
}

// 入力 r の固定の端の条件。固定の端があれば、その辺と位置から出入りする形だけ
function fixedEnds(r: RouteInput): CandidateEnds {
  const f = fixedPlaces(r)
  return {
    at: fixedAts(r),
    exit: f.a ? axisOfSide(f.a.side) : null,
    enter: f.b ? axisOfSide(f.b.side) : null,
    accept: pts => (!f.a || endSide(r.a, pts, false) === f.a.side) && (!f.b || endSide(r.b, pts, true) === f.b.side),
  }
}

// 折れ目が bends 本の候補（ほかの箱を通らず縁を走らない形。固定の端はその位置）を、順に visit に渡す。
// limit があれば、それに合わないと途中で分かった候補は渡さない（CandidateLimit）
export function routeCandidates(
  r: RouteInput,
  bends: number,
  visit: (c: Candidate) => void,
  limit: CandidateLimit | null = null,
): void {
  eachCandidate(r, fixedEnds(r), bends, clearStretch(r), null, limit, visit)
}

// 縦か横の区間 1 つの点数（axis の向きに from から to まで。across はもう一方の向きの座標）
export type SegmentCost = (axis: Axis, across: number, from: number, to: number) => number
// 挙げなくてよい候補: 途中まで引いた形の、区間ごとの点数 of の和と長さが fits でない物と、端を置く点が freeStart / freeEnd でない物。
// 組み合わせの途中で外すためのもので、折れ目 1 本の候補は確かめずに挙げる
interface CandidateLimit {
  of: SegmentCost
  fits: (cost: number, length: number) => boolean
  freeStart: (p: Point) => boolean
  freeEnd: (p: Point) => boolean
}

// 線の側の選び方: 両端の条件 ends（無ければ固定の端の条件）を満たす候補のうち、折れ目の少ない方（maxBends 本まで）、同じなら短い方、
// それも同じならほかの箱から離れた方（同じなら先に挙げた方）。無ければ null
export function fewestCandidate(r: RouteInput, maxBends: number, ends = fixedEnds(r)): Candidate | null {
  const stretch = clearStretch(r)
  for (let bends = 1; bends <= maxBends; bends++) {
    let best: Candidate | null = null
    let clearance: number | null = null // best の、ほかの箱との余白（長さが並ぶまで測らない）
    const longest = () => (best ? best.length + SAME_LENGTH : Infinity)
    eachCandidate(r, ends, bends, stretch, longest, null, c => {
      if (!best || c.length < best.length - SAME_LENGTH) {
        best = c
        clearance = null
        return
      }
      if (Math.abs(c.length - best.length) > SAME_LENGTH) return
      clearance ??= clearanceOf(best.points, r.obstacles)
      const wide = clearanceOf(c.points, r.obstacles, clearance)
      if (wide <= clearance) return
      best = c
      clearance = wide
    })
    if (best) return best
  }
  return null
}

// 同じ長さとみなす差
const SAME_LENGTH = 0.5

// 両端の箱を囲む矩形（外へ margin 広げる）に掛かるほかの箱
function nearObstacles(r: RouteInput): Rect[] {
  const { a, b, margin, obstacles } = r
  const lo = { x: Math.min(a.x, b.x) - margin, y: Math.min(a.y, b.y) - margin }
  const hi = { x: Math.max(a.x + a.w, b.x + b.w) + margin, y: Math.max(a.y + a.h, b.y + b.h) + margin }
  return obstacles.filter(o => o.x < hi.x && o.x + o.w > lo.x && o.y < hi.y && o.y + o.h > lo.y)
}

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

// 折れ目が bends 本の候補を、順に visit に渡す。longest があれば、その長さより長い形は渡さない（呼ぶたびに聞く。長い形を点の並びにする手間を省く）。
// 途中の区間の位置の組み合わせを前から順に決め、箱にぶつかる区間ができたら、その先の組み合わせは試さない。
// 終点の側の 2 区間は最後の位置だけで決まるので、先に確かめておく。長さ 0 の区間ができる形（もっと折れ目の少ない形と同じ）も挙げない
// limit があれば、点数と長さと端の置き場所で合わないと分かった組み合わせの先も試さない
function eachCandidate(
  r: RouteInput,
  ends: CandidateEnds,
  bends: number,
  stretch: ClearStretch,
  longest: (() => number) | null,
  limit: CandidateLimit | null,
  visit: (c: Candidate) => void,
): void {
  const { a, b, margin, obstacles } = r
  const { at } = ends
  const { xs, ys } = viaCoords(r)
  const k = bends - 1
  // 箱の中を通らないと分かった形を、残りの条件で確かめて渡す
  const offer = (shape: RouteShape) => {
    const pts = shapeTrace(a, b, shape, at)
    // 折れ目が重なるか、折れずにまっすぐ続く所がある
    if (!pts || pts.length - 2 !== bends) return
    for (let i = 2; i < pts.length; i++)
      if (straightJoint(pts[i - 2] as Point, pts[i - 1] as Point, pts[i] as Point)) return
    const length = lengthOf(pts)
    if (longest && length > longest()) return
    if ((ends.accept && !ends.accept(pts)) || !roomy(pts, margin) || runsAlongAnyEdge(pts, obstacles)) return
    visit({ shape, points: pts, bends, length })
  }
  for (const exit of AXES) {
    if (ends.exit && ends.exit !== exit) continue
    for (const enter of AXES) {
      if (ends.enter && ends.enter !== enter) continue
      if (!axesFit(exit, enter, k)) continue
      if (k === 0) {
        const pts = shapePoints(a, b, { exit, enter, via: [] }, at)
        if (pts && !blockedByAny(pts, obstacles)) offer({ exit, enter, via: [] })
        continue
      }
      const sets = viaSets(exit, k, xs, ys)
      const tails = tailsOf(b, enter, endCoord(b, enter, at.enterAt), sets[k - 1] as number[], margin, stretch).map(
        t =>
          t && limit && !limit.freeEnd(enter === "horizontal" ? { x: t.edge, y: t.at } : { x: t.at, y: t.edge })
            ? null
            : t,
      )
      if (tails.every(t => t === null)) continue
      const via: number[] = []
      // i 番目の区間の位置を決める。いまの点は、axis の向きに along、もう一方の向きに across。length はここまでの長さ、cost はここまでの点数（limit）
      const walk = (i: number, axis: Axis, along: number, across: number, length: number, cost: number) => {
        const free = i === 0 ? null : stretch(axis, across, along)
        const set = sets[i] as number[]
        for (let n = 0; n < set.length; n++) {
          const v = set[n] as number
          let from = along
          let reach = free
          if (!reach) {
            const start = shapeStart(a, exit, v, at.exitAt)
            if (!start || (limit && !limit.freeStart(start))) continue
            from = exit === "horizontal" ? start.x : start.y
            if (Math.abs(v - from) < margin) continue
            reach = stretch(axis, across, from)
          }
          if (v === from || v < reach.lo || v > reach.hi) continue
          const l = length + Math.abs(v - from)
          // 終点の箱に着くまでに、少なくとも要る長さ
          const rest =
            axis === "horizontal"
              ? gap(v, b.x, b.x + b.w) + gap(across, b.y, b.y + b.h)
              : gap(across, b.x, b.x + b.w) + gap(v, b.y, b.y + b.h)
          if (longest && l + rest > longest() + ROUNDING) continue
          const spent = limit ? cost + limit.of(axis, across, from, v) : 0
          if (limit && !limit.fits(spent, l + rest - ROUNDING)) continue
          if (i < k - 1) {
            via.push(v)
            walk(i + 1, flip(axis), across, v, l, spent)
            via.pop()
            continue
          }
          const tail = tails[n]
          if (!tail || across === tail.at || across < tail.lo || across > tail.hi) continue
          if (longest && l + Math.abs(across - tail.at) + tail.length > longest() + ROUNDING) continue
          // 終点の側の 2 区間: 曲がる所 tail.at まで進み、終点の箱の縁 tail.edge まで入る
          if (limit) {
            const whole = l + Math.abs(across - tail.at) + tail.length - ROUNDING
            const turned = spent + limit.of(flip(axis), v, across, tail.at)
            if (!limit.fits(turned, whole) || !limit.fits(turned + limit.of(enter, tail.at, v, tail.edge), whole))
              continue
          }
          offer({ exit, enter, via: [...via, v] })
        }
      }
      walk(0, exit, 0, endCoord(a, exit, at.exitAt), 0, 0)
    }
  }
}

// 座標 v と区間 lo〜hi の隔たり（中なら 0）
const gap = (v: number, lo: number, hi: number): number => (v < lo ? lo - v : v > hi ? v - hi : 0)

// 足す順番の違いで出る、長さの丸めの差
const ROUNDING = 1e-6

// 終点の側の 2 区間: 最後の位置 v から、入る辺の上の位置 at まで進んで曲がり、終点の箱に入る。length は箱に入る区間の長さ、
// lo〜hi は、曲がる所までぶつからずに来られる位置
interface Tail {
  at: number
  edge: number // 入る箱の縁
  length: number
  lo: number
  hi: number
}

// 最後の位置 vs のそれぞれの、終点の側の 2 区間。引けない（終点の箱の中から来る・余白が足りない・ほかの箱にぶつかる）位置は null
const tailsOf = (b: Rect, enter: Axis, at: number, vs: number[], margin: number, stretch: ClearStretch) =>
  vs.map((v): Tail | null => {
    const [start, end] = enter === "horizontal" ? [b.x, b.x + b.w] : [b.y, b.y + b.h]
    const edge = v <= start ? start : v >= end ? end : null
    if (edge === null || edge === v || Math.abs(v - edge) < margin) return null
    const into = stretch(enter, at, edge)
    if (v < into.lo || v > into.hi) return null
    return { at, edge, length: Math.abs(v - edge), ...stretch(flip(enter), v, at) }
  })

// 点から axis の向きに、箱にぶつからずに進める範囲 lo〜hi（axis の向きの座標）。across はもう一方の向きの座標、from は点の位置。
// 点が箱の中なら、どこへも進めない範囲（lo > hi）
type ClearStretch = (axis: Axis, across: number, from: number) => { lo: number; hi: number }

// 入力 r の両端の箱とほかの箱について、進める範囲を答える関数（中を通るかは base の segmentPasses と同じく、縁から 1 の内側で見る）
function clearStretch({ a, b, obstacles }: RouteInput): ClearStretch {
  const boxes = [a, b, ...obstacles]
  return (axis, across, from) => {
    const bars = barsAcross(boxes, axis === "horizontal" ? "y" : "x", across)
    let lo = -Infinity,
      hi = Infinity
    for (let i = 0; i < bars.length; i += 2) {
      const start = bars[i] as number,
        end = bars[i + 1] as number
      if (from < end && start < hi) hi = start
      if (from > start && end > lo) lo = end
    }
    return { lo, hi }
  }
}

// p → q → r が折れずにまっすぐ続くか
export function straightJoint(p: Point, q: Point, r: Point): boolean {
  return (p.x === q.x && q.x === r.x) || (p.y === q.y && q.y === r.y)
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
  let sum = 0
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1] as Point,
      q = pts[i] as Point
    sum = sum + Math.abs(q.x - p.x) + Math.abs(q.y - p.y)
  }
  return sum
}

// 線とほかの箱の一番近い距離。enough 以下だと分かったら、そこで測るのをやめてその距離を返す
function clearanceOf(pts: Point[], obstacles: Rect[], enough = 0): number {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity
  for (const p of pts) {
    if (p.x < x0) x0 = p.x
    if (p.x > x1) x1 = p.x
    if (p.y < y0) y0 = p.y
    if (p.y > y1) y1 = p.y
  }
  let best = Infinity
  for (const o of obstacles) {
    const right = o.x + o.w,
      bottom = o.y + o.h
    // 線の外枠からでも best 以上離れた箱は、どの区間からも best 以上離れている
    if (o.x - x1 >= best || x0 - right >= best || o.y - y1 >= best || y0 - bottom >= best) continue
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1] as Point,
        q = pts[i] as Point
      const dx = Math.max(o.x - Math.max(p.x, q.x), 0, Math.min(p.x, q.x) - right)
      if (dx >= best) continue
      const dy = Math.max(o.y - Math.max(p.y, q.y), 0, Math.min(p.y, q.y) - bottom)
      if (dy >= best) continue
      const d = dx === 0 ? dy : dy === 0 ? dx : Math.hypot(dx, dy)
      if (d < best) best = d
    }
    if (best <= enough) return best
  }
  return best
}
