// 線の折れ線の形（exit・enter・via）と、その形から点の並びを作る純粋な関数: 形の型・線の入力の型・点の並び・ドラッグで動かせる区間・折れ目をまとめる・端の位置
// 折れ線の形は、内部では始点の箱から出る向き（exit）、終点の箱に入る向き（enter）、途中の区間の位置の並び（via）で表す:
//   始点の箱から exit の向きに出て、via の順に縦と横の区間を交互に置き、最後に enter の向きで終点の箱に入る。
//   via の 1 つ目は、出た区間と交わる向きの区間の位置（exit が横なら縦の区間の x 座標、2 つ目は横の区間の y 座標、…）。
//   exit と enter が同じ向きなら via は奇数個、違えば偶数個（0 個が L 字）。出る辺（左か右か）は via の位置から決まる。

import type { Point } from "../../../plugin-api"
import { passes, runsAlongAnyEdge, type Side } from "../../base"
import { centerOf, type Rect } from "./geom"

// 線の向き（横か縦）
export type Axis = "horizontal" | "vertical"

// 折れ線の形（描いているもの。手で直していなければ自動で決めたもの）
export interface RouteShape {
  exit: Axis
  enter: Axis
  via: number[]
}

// ドラッグで動かせる途中の区間。via の index 番目の値を、axis の座標として lo〜hi の間で動かせる
export interface Segment {
  index: number
  axis: "x" | "y"
  lo: number
  hi: number
}

// 線の端が出入りする辺と、その辺の上の割合（左右の辺は上から、上下の辺は左から。0〜1）
export interface EndPlace {
  side: Side
  at: number
}

// 自由な端が前に描いたときの辺と位置（画面の中だけ。データには書かない）。描く側はこれを次の入力に渡し、箱を動かしている間の
// 線のちらつきを抑える（STICKY_BENDS まで、その辺と位置を保つ）。固定の端は null
export interface EndMemory {
  exit: EndPlace | null
  enter: EndPlace | null
}

export interface RouteInput {
  a: Rect // 始点の箱（線がつながる範囲。紙の座標）
  b: Rect // 終点の箱
  elbow: boolean // 折れ線か（直線なら false）
  via: number[] | null // 手で直した途中の区間の位置（null は自動。両端が固定のときだけ使う）
  obstacles: Rect[] // 線が通ってほしくない箱（同じページのほかの箱）
  margin: number // 途中の区間を、両端の箱の辺から最低これだけ離す（BEND_MARGIN）
  exitAt?: number | null // 始点の固定の位置（箱のふちを左上から時計回りに一周した割合。null は自由）
  enterAt?: number | null // 終点の固定の位置
  aVertex?: boolean // 始点の端を、辺の真ん中（ひし形の頂点）に限る。固定の位置は、一番近い頂点として読む
  bVertex?: boolean // 終点の端を、辺の真ん中に限る
  memory?: EndMemory | null // 自由な端が前に描いたときの辺と位置（あれば保つ）
}

// 箱の並びごとの、列（x）か行（y）に掛かる箱の覚え: 座標 → 掛かる箱の、もう一方の向きの始まりと終わりを交互に並べた物（base の segmentPasses と同じく、縁から 1 の内側）。
// 1 つの線を引くあいだ、折る位置をずらした形をいくつも同じ箱の並びで確かめるので、通る列や行ごとに 1 度だけ箱を探す
const barsKept = new WeakMap<readonly Rect[], { x: Map<number, number[]>; y: Map<number, number[]> }>()

export function barsAcross(boxes: readonly Rect[], on: "x" | "y", v: number): number[] {
  const kept = barsKept.get(boxes) ?? { x: new Map<number, number[]>(), y: new Map<number, number[]>() }
  barsKept.set(boxes, kept)
  const hit = kept[on].get(v)
  if (hit) return hit
  const out: number[] = []
  for (const o of boxes) {
    if (on === "y") {
      if (v > o.y + 1 && v < o.y + o.h - 1) out.push(o.x + 1, o.x + o.w - 1)
    } else if (v > o.x + 1 && v < o.x + o.w - 1) out.push(o.y + 1, o.y + o.h - 1)
  }
  kept[on].set(v, out)
  return out
}

// 区間 p→q がほかの箱 obstacles のどれかの中を通るか（base の passes と同じ答え）
function segmentBlocked(p: Point, q: Point, obstacles: readonly Rect[]): boolean {
  const on = p.y === q.y ? "y" : p.x === q.x ? "x" : null
  if (!on) return obstacles.some(o => passes([p, q], o))
  const from = on === "y" ? Math.min(p.x, q.x) : Math.min(p.y, q.y),
    to = on === "y" ? Math.max(p.x, q.x) : Math.max(p.y, q.y)
  const bars = barsAcross(obstacles, on, p[on])
  for (let i = 0; i < bars.length; i += 2) if (to > (bars[i] as number) && from < (bars[i + 1] as number)) return true
  return false
}

// 線がほかの箱 obstacles のどれかの中を通るか
export function passesAny(pts: readonly Point[], obstacles: readonly Rect[]): boolean {
  for (let i = 1; i < pts.length; i++) if (segmentBlocked(pts[i - 1] as Point, pts[i] as Point, obstacles)) return true
  return false
}

// 線がほかの箱 obstacles のどれかを避けていないか: 中を通るか、縁に沿って走る（base の runsAlongEdge。AI に見せる重なりの edge-run と同じ判定）。
// 縁を走るかは、どの箱の中も通らないと分かってから測る。途中の区間の位置を選ぶ候補は、中を通るかを route-avoid.ts の clearStretch で見る
export const blockedByAny = (pts: readonly Point[], obstacles: readonly Rect[]): boolean =>
  passesAny(pts, obstacles) || runsAlongAnyEdge(pts, obstacles)

// コの字の外を回る区間を、外側の辺からこれだけ離す（自動のとき）
export const LOOP_DEPTH = 24

export const flip = (a: Axis): Axis => (a === "horizontal" ? "vertical" : "horizontal")

// 中心 (cx, cy) から (dx, dy) 方向へ伸ばした線が矩形の縁と交わる点
function clipToRect(cx: number, cy: number, w: number, h: number, dx: number, dy: number): Point {
  const tx = dx ? w / 2 / Math.abs(dx) : Infinity
  const ty = dy ? h / 2 / Math.abs(dy) : Infinity
  const t = Math.min(tx, ty, 1)
  return { x: cx + dx * t, y: cy + dy * t }
}

// 箱 r の縁の、中心から点 v へ向かう線が交わる点
export const clipToward = (r: Rect, v: Point): Point => {
  const { x: cx, y: cy } = centerOf(r)
  return clipToRect(cx, cy, r.w, r.h, v.x - cx, v.y - cy)
}

// 形（exit / enter / via）から点の並びを作る。引けない（出る区間が始点の箱の中へ向かう、入る区間が終点の箱の中から来る、
// 線が両端の箱の中を通る、via の数が向きと合わない）なら null
// 形の始点: 始点の箱 a の、exit の向きの辺のうち、最初に向かう位置 first の側の点（exitAt があればその位置）。first が箱の幅（高さ）の中なら null
export function shapeStart(a: Rect, exit: Axis, first: number, exitAt: number | null): Point | null {
  const as = endCoord(a, exit, exitAt) // 出る辺の上の位置（出る向きが横なら y、縦なら x）
  if (exit === "horizontal") {
    if (first >= a.x + a.w) return { x: a.x + a.w, y: as }
    if (first <= a.x) return { x: a.x, y: as }
    return null
  }
  if (first >= a.y + a.h) return { x: as, y: a.y + a.h }
  if (first <= a.y) return { x: as, y: a.y }
  return null
}

// 形 s の点の並び（両端の箱の中を通るかは見ない）。形にならなければ null
export function shapeTrace(a: Rect, b: Rect, s: RouteShape, at: EndsAt = NO_AT): Point[] | null {
  const { exit, enter, via } = s
  if ((exit === enter) !== (via.length % 2 === 1)) return null
  const bs = endCoord(b, enter, at.enterAt) // 入る辺の上の位置
  let c = shapeStart(a, exit, via.length ? (via[0] as number) : bs, at.exitAt)
  if (!c) return null
  const pts: Point[] = [c]
  let axis = exit // 次に引く区間の向き
  for (const v of via) {
    c = axis === "horizontal" ? { x: v, y: c.y } : { x: c.x, y: v }
    pts.push(c)
    axis = flip(axis)
  }
  // 入る辺: 終点の箱の手前まで来て、enter の向きで入る
  if (enter === "horizontal") {
    c = { x: c.x, y: bs }
    pts.push(c)
    if (c.x <= b.x) pts.push({ x: b.x, y: bs })
    else if (c.x >= b.x + b.w) pts.push({ x: b.x + b.w, y: bs })
    else return null
  } else {
    c = { x: bs, y: c.y }
    pts.push(c)
    if (c.y <= b.y) pts.push({ x: bs, y: b.y })
    else if (c.y >= b.y + b.h) pts.push({ x: bs, y: b.y + b.h })
    else return null
  }
  const out = pts.filter((p, i) => i === 0 || p.x !== (pts[i - 1] as Point).x || p.y !== (pts[i - 1] as Point).y)
  return out.length < 2 ? null : out
}

// 形 s の点の並び。形にならないか、両端の箱の中を通るなら null
export function shapePoints(a: Rect, b: Rect, s: RouteShape, at: EndsAt = NO_AT): Point[] | null {
  const pts = shapeTrace(a, b, s, at)
  return pts && !passes(pts, a) && !passes(pts, b) ? pts : null
}

// 形の途中の区間のうち、ドラッグで動かせるものと、その範囲。最初の区間は始点の箱の今いる側から、最後の区間は終点の箱の今いる側から
// 外へ出ない（margin 空ける）。途中の区間は自由
export function segmentsOf(a: Rect, b: Rect, s: RouteShape, margin: number): Segment[] {
  const n = s.via.length
  return s.via.map((v, i) => {
    const axis: "x" | "y" = (i % 2 === 0) === (s.exit === "horizontal") ? "x" : "y"
    let lo = -Infinity,
      hi = Infinity
    const keepOut = (r: Rect) => {
      const [start, end] = axis === "x" ? [r.x, r.x + r.w] : [r.y, r.y + r.h]
      if (v >= end) lo = Math.max(lo, end + margin)
      else if (v <= start) hi = Math.min(hi, start - margin)
    }
    if (i === 0) keepOut(a)
    if (i === n - 1) keepOut(b)
    return { index: i, axis, lo, hi }
  })
}

// 長さ 0 になった途中の区間の折れ目をまとめる（S 字の真ん中の区間が 0 なら Z 字に戻る）。区間の向きの数は変わらない
export function simplifyVia(a: Rect, b: Rect, s: RouteShape, at: EndsAt = NO_AT): number[] {
  const via = [...s.via]
  // i 番目の区間は、前の位置から次の位置までのびる。前は 1 つ前の値（無ければ始点の出る位置）、次は 1 つ後の値（無ければ終点の入る位置）
  const startOf = () => endCoord(a, s.exit, at.exitAt)
  const endOf = () => endCoord(b, s.enter, at.enterAt)
  for (let changed = true; changed && via.length > 1; ) {
    changed = false
    for (let i = 0; i < via.length; i++) {
      const prev = i > 0 ? (via[i - 1] as number) : startOf()
      const next = i < via.length - 1 ? (via[i + 1] as number) : endOf()
      if (Math.abs(prev - next) > 0.5) continue
      via.splice(i + 1 < via.length ? i : i - 1, 2)
      changed = true
      break
    }
  }
  return via
}

export interface EndsAt {
  exitAt: number | null
  enterAt: number | null
}
const NO_AT: EndsAt = { exitAt: null, enterAt: null }

// 箱 r から axis の向きに出入りするときの、辺の上の位置（横なら y、縦なら x）。at があれば辺の上の割合、無ければ真ん中
export function endCoord(r: Rect, axis: Axis, at: number | null): number {
  return axis === "horizontal" ? r.y + r.h * (at ?? 0.5) : r.x + r.w * (at ?? 0.5)
}

// 横（縦）に並ぶ箱どうしの、向き合う辺の間の真ん中
export function zMiddle(a: Rect, b: Rect, along: Axis): number {
  if (along === "horizontal") return a.x < b.x ? (a.x + a.w + b.x) / 2 : (b.x + b.w + a.x) / 2
  return a.y < b.y ? (a.y + a.h + b.y) / 2 : (b.y + b.h + a.y) / 2
}
