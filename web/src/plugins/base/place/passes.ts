// 折れ線が形の四角の中を通るか・形の縁に沿って走るか・折れ線どうしが交わるかの判定（純粋な関数）。
// つなぐものの道筋の計算（形を避ける）と、AI に見せる重なり（形を横切る・縁を走る・線どうしが交わる）と、並べ方の点数が同じ上限で見る
import type { Point, Rect } from "../../../core/geom"
import type { PortArea } from "./placed"

// 線分が矩形の内側を通るか（縁から 1 の内側。縁に触れるだけのものは数えない）。斜めの線分も厳密に見る
export function segmentThroughRect([{ x: ex1, y: ey1 }, { x: ex2, y: ey2 }]: readonly [Point, Point], r: Rect) {
  const m = 1
  const x0 = r.x + m,
    y0 = r.y + m,
    x1 = r.x + r.w - m,
    y1 = r.y + r.h - m
  if (x1 <= x0 || y1 <= y0) return false
  // Liang–Barsky で線分を矩形に切り取り、残れば通っている
  const dx = ex2 - ex1,
    dy = ey2 - ey1
  let t0 = 0,
    t1 = 1
  const clip = (p: number, q: number) => {
    if (p === 0) return q > 0
    const t = q / p
    if (p < 0) {
      if (t > t1) return false
      if (t > t0) t0 = t
    } else {
      if (t < t0) return false
      if (t < t1) t1 = t
    }
    return true
  }
  return clip(-dx, ex1 - x0) && clip(dx, x1 - ex1) && clip(-dy, ey1 - y0) && clip(dy, y1 - ey1) && t0 < t1
}

// 点の並びの区間 p→q が、矩形の内側を通るか（縁に触れるだけのものは数えない）。
// 縦か横の区間は、区間を囲む矩形との重なりで見る。斜めの区間（直線や、形を作れなかったときの中心どうしの線）は、
// 囲む矩形で見ると角の近くを通るだけで通ると数えてしまうので、線そのもので見る
export function segmentPasses(p: Point, q: Point, r: Rect): boolean {
  const { x: px, y: py } = p,
    { x: qx, y: qy } = q
  if (px !== qx && py !== qy) return segmentThroughRect([p, q], r)
  const x0 = r.x + 1,
    y0 = r.y + 1,
    x1 = r.x + r.w - 1,
    y1 = r.y + r.h - 1
  return Math.max(px, qx) > x0 && Math.min(px, qx) < x1 && Math.max(py, qy) > y0 && Math.min(py, qy) < y1
}

// 点の並びのどこかの区間が、矩形の内側を通るか（segmentPasses）
export function passes(pts: readonly Point[], r: Rect): boolean {
  for (let i = 1; i < pts.length; i++) if (segmentPasses(pts[i - 1] as Point, pts[i] as Point, r)) return true
  return false
}

// 形 ids と、その先祖の id（つながる範囲の ancestors）。つなぐものは、両端の形とその先祖（端の形を中に持つ形。線はその枠を越えて出る）を避けない
export function endOwners(ids: readonly string[], areas: ReadonlyMap<string, PortArea>): Set<string> {
  return new Set(ids.flatMap(id => [id, ...(areas.get(id)?.ancestors ?? [])]))
}

// 線が形の縁から EDGE_NEAR 以内を、EDGE_RUN 以上続けて走れば、縁を走るとみなす（縁に沿う線は枠と見分けられない）
const EDGE_NEAR = 6
const EDGE_RUN = 24

// 1 次元の区間 a〜b（順は問わない）が、lo〜hi とかさなる長さ
const overlapLength = (a: number, b: number, lo: number, hi: number) =>
  Math.max(0, Math.min(hi, Math.max(a, b)) - Math.max(lo, Math.min(a, b)))

// 点の並び pts が、矩形 r の縁から EDGE_NEAR より遠くにしか無いか（線を引くたびにページの全部の形と比べるので、縁ごとに測る前に外枠で外す）
function farFrom(pts: readonly Point[], r: Rect): boolean {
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
  return r.x - EDGE_NEAR > x1 || r.x + r.w + EDGE_NEAR < x0 || r.y - EDGE_NEAR > y1 || r.y + r.h + EDGE_NEAR < y0
}

// 点の並び pts が、矩形 r の 1 つの縁に沿って走る長さの最大（縦と横の区間だけ見る。斜めの区間は縁に沿って長くは走らない）
function edgeRunOf(pts: readonly Point[], r: Rect): number {
  if (farFrom(pts, r)) return 0
  const right = r.x + r.w,
    bottom = r.y + r.h
  // 上・下・左・右の縁ごとに、並んで走る長さを足す（候補の形ごとに全部の形と比べるので、点や配列を作らない）
  let topRun = 0,
    bottomRun = 0,
    leftRun = 0,
    rightRun = 0
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1] as Point,
      q = pts[i] as Point
    if (p.y === q.y) {
      const run = overlapLength(p.x, q.x, r.x, right)
      if (Math.abs(p.y - r.y) <= EDGE_NEAR) topRun += run
      if (Math.abs(p.y - bottom) <= EDGE_NEAR) bottomRun += run
    }
    if (p.x === q.x) {
      const run = overlapLength(p.y, q.y, r.y, bottom)
      if (Math.abs(p.x - r.x) <= EDGE_NEAR) leftRun += run
      if (Math.abs(p.x - right) <= EDGE_NEAR) rightRun += run
    }
  }
  return Math.max(topRun, bottomRun, leftRun, rightRun)
}

// 座標（列なら x、行なら y）→ その近くを通る縁の、[縁の番号, 始まり, 終わり] を続けて並べた物
interface EdgesNear {
  x: Map<number, number[]>
  y: Map<number, number[]>
}

// 矩形の並びごとの、近くを通る縁の覚え（同じ並びでたくさんの点の並びを確かめるので、区間の乗る列や行ごとに 1 度だけ探す）
const edgesKept = new WeakMap<readonly Rect[], EdgesNear>()

// 矩形 rects の縁のうち、向き on の座標 v から EDGE_NEAR 以内を通る物
function edgesNear(rects: readonly Rect[], on: "x" | "y", v: number): number[] {
  const kept = edgesKept.get(rects) ?? { x: new Map<number, number[]>(), y: new Map<number, number[]>() }
  edgesKept.set(rects, kept)
  const hit = kept[on].get(v)
  if (hit) return hit
  const out: number[] = []
  rects.forEach((r, i) => {
    const [near, far, lo, hi] = on === "y" ? [r.y, r.y + r.h, r.x, r.x + r.w] : [r.x, r.x + r.w, r.y, r.y + r.h]
    const first = i * 4 + (on === "y" ? 0 : 2)
    if (Math.abs(v - near) <= EDGE_NEAR) out.push(first, lo, hi)
    if (Math.abs(v - far) <= EDGE_NEAR) out.push(first + 1, lo, hi)
  })
  kept[on].set(v, out)
  return out
}

// 点の並び pts が、矩形の並び rects のどれかの 1 つの縁に沿って走るか（縦と横の区間だけ見る。斜めの区間は縁に沿って長くは走らない）
function runsAlongAnyOf(pts: readonly Point[], rects: readonly Rect[]): boolean {
  let runs: Map<number, number> | null = null // 縁の番号 → 並んで走る長さの和
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1] as Point,
      q = pts[i] as Point
    const on = p.y === q.y ? "y" : p.x === q.x ? "x" : null
    if (!on) continue
    const [from, to] = on === "y" ? [p.x, q.x] : [p.y, q.y]
    const edges = edgesNear(rects, on, p[on])
    for (let k = 0; k < edges.length; k += 3) {
      const run = overlapLength(from, to, edges[k + 1] as number, edges[k + 2] as number)
      if (run === 0) continue
      runs ??= new Map()
      const sum = (runs.get(edges[k] as number) ?? 0) + run
      if (sum >= EDGE_RUN) return true
      runs.set(edges[k] as number, sum)
    }
  }
  return false
}

// 点の並び pts が、矩形 r の縁を走るか（r の中を通るときは横切りなので、呼ぶ側で先に passes を見る）。
// r が矩形の並びなら、どれかの縁を走るか（並びは書き換えない物を渡す。並びごとに縁を覚える）
export const runsAlongEdge = (pts: readonly Point[], r: Rect | readonly Rect[]): boolean =>
  "length" in r ? runsAlongAnyOf(pts, r) : edgeRunOf(pts, r) >= EDGE_RUN

// 向き p→q→r の回り（左回りなら正、右回りなら負、一直線なら 0）
const turn = (p: Point, q: Point, r: Point) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x))

// 区間 a→b と c→d が、どちらの区間の途中でも交わるか（端で触れる・T 字に触れる・重なって走るのは数えない）
export const segmentsCross = (a: Point, b: Point, c: Point, d: Point): boolean =>
  turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0

// 区間 p→q と s→t を囲む四角どうしが、縦か横に gap より離れているか（交わる・同じ所を走るかを測る前に外す）
export const segmentsApart = (p: Point, q: Point, s: Point, t: Point, gap: number): boolean =>
  Math.min(p.x, q.x) > Math.max(s.x, t.x) + gap ||
  Math.min(s.x, t.x) > Math.max(p.x, q.x) + gap ||
  Math.min(p.y, q.y) > Math.max(s.y, t.y) + gap ||
  Math.min(s.y, t.y) > Math.max(p.y, q.y) + gap

// 2 本の点の並びが交わる所（区間の組ごとに、交わる点）
export function crossPointsOf(a: readonly Point[], b: readonly Point[]): Point[] {
  const out: Point[] = []
  for (let i = 1; i < a.length; i++)
    for (let j = 1; j < b.length; j++) {
      const p = a[i - 1] as Point
      const q = a[i] as Point
      const s = b[j - 1] as Point
      const t = b[j] as Point
      if (segmentsApart(p, q, s, t, 0) || !segmentsCross(p, q, s, t)) continue
      const den = (q.x - p.x) * (t.y - s.y) - (q.y - p.y) * (t.x - s.x)
      const k = ((s.x - p.x) * (t.y - s.y) - (s.y - p.y) * (t.x - s.x)) / den
      out.push({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k })
    }
  return out
}
