// 置き場所の候補（試しに並べずに計算だけで決める純粋な関数）: ほかの形の辺に沿わせた所と、点から点へ 1px ずつ寄せた所
import type { Point, Rect, Size } from "../../../plugin-api"

// 1px ずつ寄せるときの歩数の上限
export const MAX_STEPS = 400

// 大きさ size の形を、rects の形 o の辺の外に、間隔 gap(o) だけ離して沿わせる x と y（offset を足した位置）
export function edgeLines(
  rects: Iterable<readonly [string, Rect]>,
  size: Size,
  gap: (o: string) => number,
  offset: Point = { x: 0, y: 0 },
): { xs: number[]; ys: number[] } {
  const xs: number[] = []
  const ys: number[] = []
  for (const [o, r] of rects) {
    xs.push(offset.x + r.x + r.w + gap(o), offset.x + r.x - gap(o) - size.w)
    ys.push(offset.y + r.y + r.h + gap(o), offset.y + r.y - gap(o) - size.h)
  }
  return { xs, ys }
}

// xs と ys の組のうち、from に近い順で最初に ok を通す点（丸めない。丸めると、辺に沿わせた所が間隔の下限を割る）。無ければ null
export function nearestOf(
  xs: readonly number[],
  ys: readonly number[],
  from: Point,
  ok: (p: Point) => boolean,
): Point | null {
  const far = (p: Point) => Math.hypot(p.x - from.x, p.y - from.y)
  const spots = xs.flatMap(x => ys.map(y => ({ x, y }))).sort((a, b) => far(a) - far(b))
  return spots.find(ok) ?? null
}

// 点 from から to へ 1px ずつ（大きい方の軸で数えた歩数。MAX_STEPS まで）寄せた点の並び（from から。整数に丸める）
export function stepsToward(from: Point, to: Point): Point[] {
  const steps = Math.min(MAX_STEPS, Math.ceil(Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y))))
  return Array.from({ length: steps + 1 }, (_, i) => {
    const k = steps === 0 ? 0 : i / steps
    return { x: Math.round(from.x + (to.x - from.x) * k), y: Math.round(from.y + (to.y - from.y) * k) }
  })
}
