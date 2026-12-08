// 描画シェイプを揃える・同じ間隔で並べる・決めた空きで並べるときの、動かす量の計算。測るのは描いた外枠（rect.ts の drawnBoundsOf。回した物は回したあと）で、
// 動かすのは左上だけ（大きさと角度は変えない）。並びの順は外枠の左（縦なら上）で決め、同じ所の物は渡した順
import type { Point, Rect } from "../../../plugin-api"
import { round } from "./rect"

export const ALIGNS = ["left", "center", "right", "top", "middle", "bottom"] as const
export type Align = (typeof ALIGNS)[number]

// 揃える先: 選んだ物の全体の外枠か、紙
export const ALIGN_TOS = ["items", "paper"] as const
export type AlignTo = (typeof ALIGN_TOS)[number]

export const DIRECTIONS = ["horizontal", "vertical"] as const
export type Direction = (typeof DIRECTIONS)[number]

// 動かす物 1 つ: id と描いた外枠
export interface Bounded {
  id: string
  bounds: Rect
}

// 軸の読み方（横なら x と w、縦なら y と h）
const axisOf = (direction: Direction) =>
  direction === "horizontal"
    ? { start: (r: Rect) => r.x, size: (r: Rect) => r.w, by: (d: number): Point => ({ x: d, y: 0 }) }
    : { start: (r: Rect) => r.y, size: (r: Rect) => r.h, by: (d: number): Point => ({ x: 0, y: d }) }

// 揃える物 items を、基準の四角 to の align に合わせたときの、物ごとの動かす量
export function alignedBy(items: readonly Bounded[], align: Align, to: Rect): Map<string, Point> {
  const horizontal = align === "left" || align === "center" || align === "right"
  const axis = axisOf(horizontal ? "horizontal" : "vertical")
  // 基準の四角と物の、揃える所（始め・中央・終わり）
  const at = (r: Rect): number => {
    const start = axis.start(r)
    if (align === "left" || align === "top") return start
    if (align === "center" || align === "middle") return start + axis.size(r) / 2
    return start + axis.size(r)
  }
  return new Map(items.map(i => [i.id, axis.by(round(at(to) - at(i.bounds)))]))
}

// items を direction の並びの順（外枠の始め。同じなら渡した順）に並べたもの
const ordered = (items: readonly Bounded[], direction: Direction): Bounded[] => {
  const axis = axisOf(direction)
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => axis.start(a.item.bounds) - axis.start(b.item.bounds) || a.index - b.index)
    .map(s => s.item)
}

// 両端の物（並びの順で最初と最後）を動かさず、間の物を、空きが等しくなるよう並べたときの動かす量（空きが足りなければ負になり、重なる）
export function distributedBy(items: readonly Bounded[], direction: Direction): Map<string, Point> {
  const axis = axisOf(direction)
  const list = ordered(items, direction)
  const first = list[0] as Bounded
  const last = list[list.length - 1] as Bounded
  const middle = list.slice(1, -1)
  const room = axis.start(last.bounds) - (axis.start(first.bounds) + axis.size(first.bounds))
  const gap = (room - middle.reduce((sum, i) => sum + axis.size(i.bounds), 0)) / (list.length - 1)
  return laidBy(list, direction, gap)
}

// 並びの順で最初の物を動かさず、ほかの物を、空き gap で詰めて並べたときの動かす量
export const spacedBy = (items: readonly Bounded[], direction: Direction, gap: number): Map<string, Point> =>
  laidBy(ordered(items, direction), direction, gap)

// 並べた list の最初の物から、空き gap で順に置いたときの動かす量（最初の物は 0）
function laidBy(list: readonly Bounded[], direction: Direction, gap: number): Map<string, Point> {
  const axis = axisOf(direction)
  const moves = new Map<string, Point>()
  let next = axis.start((list[0] as Bounded).bounds)
  for (const i of list) {
    moves.set(i.id, axis.by(round(next - axis.start(i.bounds))))
    next += axis.size(i.bounds) + gap
  }
  return moves
}
