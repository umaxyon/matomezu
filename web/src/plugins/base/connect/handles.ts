// 接点ハンドルの位置（純粋な関数）: 形のつながる範囲の四辺の真ん中（の少し外）

import type { Point, Rect } from "../../../core/geom"
import type { PortArea } from "../place"

// 箱の辺。"t" は上、"r" は右、"b" は下、"l" は左
export type Side = "t" | "r" | "b" | "l"
export const SIDES: readonly Side[] = ["t", "r", "b", "l"]
export const HANDLE_OUT = 10 // 接点ハンドルの中心を、辺の真ん中からこれだけ外に置く（画面の px）
const OUTWARD: Record<Side, Point> = { t: { x: 0, y: -1 }, r: { x: 1, y: 0 }, b: { x: 0, y: 1 }, l: { x: -1, y: 0 } }

// 四角 r の辺 side の真ん中
export function vertexAt(r: Rect, side: Side): Point {
  return side === "t"
    ? { x: r.x + r.w / 2, y: r.y }
    : side === "r"
      ? { x: r.x + r.w, y: r.y + r.h / 2 }
      : side === "b"
        ? { x: r.x + r.w / 2, y: r.y + r.h }
        : { x: r.x, y: r.y + r.h / 2 }
}

// 範囲 area の辺 side の、線を引き始める点: 決まった点（area.points）を持てば、その辺の上の点（見出しの高さの左右など）。無ければ辺の真ん中
export function sideVertex(area: Rect & { points?: readonly Point[] }, side: Side): Point {
  const on = area.points?.find(p =>
    side === "t"
      ? p.y === area.y
      : side === "b"
        ? p.y === area.y + area.h
        : side === "l"
          ? p.x === area.x
          : p.x === area.x + area.w,
  )
  return on ?? vertexAt(area, side)
}

// 接点ハンドルを出す範囲: ピクトを持つ形はピクト、ほかは形のつながる範囲（形が無ければ undefined）
export function handleAreaOf(areas: ReadonlyMap<string, PortArea>, id: string): PortArea | undefined {
  const a = areas.get(id)
  return a?.figure ? { ...a.figure, ...(a.ancestors ? { ancestors: a.ancestors } : {}) } : a
}

// 範囲 r の side の辺の接点ハンドルの中心（辺の真ん中から out だけ外）
export function handleAt(r: Rect & { points?: readonly Point[] }, side: Side, out: number): Point {
  const v = sideVertex(r, side)
  const d = OUTWARD[side]
  return { x: v.x + d.x * out, y: v.y + d.y * out }
}
