// 文字の列: 形の中の幅のうち、文字を折り返して置く所。幅を書いていればその幅（least より狭くはしない。中の幅より広ければ中いっぱい）で、
// 置き場所は寄せに倣う。端のつまみで幅を変える計算も持つ。ブロック（blocks.ts）と、キャプションの付いた本文（caption-body.ts）が共に使う

import type { Align } from "./text-fields"

// 列: 中の左からの位置と幅
export interface BodyColumn {
  x: number
  w: number
}

// 列が中いっぱい（幅を持たない）
export const FULL_WIDTH = "full"

// 列の端
export type ColumnSide = "left" | "right"

// 列を決める物: 寄せと、書いてある幅（無ければ中いっぱい）
export interface ColumnLook {
  align: Align
  width?: number | undefined
}

// 中の幅 inner の列
export function columnOf({ align, width }: ColumnLook, inner: number, least: number): BodyColumn {
  const w = Math.min(inner, Math.max(width ?? inner, least))
  const x = align === "left" ? 0 : align === "right" ? inner - w : (inner - w) / 2
  return { x, w }
}

// 列の端のうち、つかんで動かせる側（寄せの側の端は動かさない）
export const columnSides = (align: Align): readonly ColumnSide[] =>
  align === "left" ? ["right"] : align === "right" ? ["left"] : ["left", "right"]

// 列の端（side）をつかんで、紙の上で dx だけ横に動かしたときの幅（中いっぱいになれば FULL_WIDTH。幅を消す）。
// 中央寄せなら両側が同じだけ縮み、左寄せなら右の端、右寄せなら左の端だけが動く
export function columnWidthAfter(
  look: ColumnLook,
  inner: number,
  least: number,
  side: ColumnSide,
  dx: number,
): number | typeof FULL_WIDTH {
  const now = columnOf(look, inner, least).w
  const grow = side === "right" ? dx : -dx
  const next = Math.round(now + (look.align === "center" ? 2 * grow : grow))
  if (next >= inner) return FULL_WIDTH
  return Math.max(next, least)
}
