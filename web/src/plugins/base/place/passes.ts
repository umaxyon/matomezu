// 折れ線が形の四角の中を通るかの物差し（純粋な関数）。つなぐものの道筋の計算（形を避ける）と、AI に見せる重なり（形を横切る）が同じ物差しで見る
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
export const passes = (pts: readonly Point[], r: Rect): boolean =>
  pts.slice(1).some((q, i) => segmentPasses(pts[i] as Point, q, r))

// 形 ids と、その先祖の id（つながる範囲の ancestors）。つなぐものは、両端の形とその先祖（端の形を中に持つ形。線はその枠を越えて出る）を避けない
export function endOwners(ids: readonly string[], areas: ReadonlyMap<string, PortArea>): Set<string> {
  return new Set(ids.flatMap(id => [id, ...(areas.get(id)?.ancestors ?? [])]))
}
