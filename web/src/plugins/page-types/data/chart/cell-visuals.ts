// 表のセルのビジュアル（data の cellVisuals）: バッジの列のセルは、文字から文字の色を引き、書いていない文字は色なしのバッジ。
// 星の列のセルは、値を 0〜星の数に収め、刻みの近い方に丸めた数だけ星を塗る（値の数を出すなら、星の右にセルの値をそのまま書く）
import { colorPaint, textColorId } from "../../../base"
import { type Cell, cellText } from "../dataset/table"
import type { ChartProps, StarsVisual } from "./chart"

export type CellVisuals = NonNullable<ChartProps["cellVisuals"]>

// 色なしのバッジ
export const PLAIN_BADGE = null

// 列 column のセル cell のバッジ: 文字の色の id か、色なし（PLAIN_BADGE）。バッジの列でなければ undefined
export const badgeOf = (visuals: CellVisuals | undefined, column: string, cell: Cell): string | null | undefined => {
  const visual = visuals?.[column]
  if (visual?.visual !== "badge") return undefined
  const ref = visual.colors[cellText(cell)]
  return ref === undefined ? PLAIN_BADGE : textColorId(ref)
}

// 列 column の星の表し方。星の列でなければ undefined
export const starsOf = (visuals: CellVisuals | undefined, column: string): StarsVisual | undefined => {
  const visual = visuals?.[column]
  return visual?.visual === "stars" ? visual : undefined
}

// 星で描く値: 0〜星の数に収め、刻みの近い方に丸める（数でないセルは 0）
export function starValue(visual: Pick<StarsVisual, "max" | "step">, cell: Cell): number {
  const units = visual.step === "half" ? 2 : 1
  const v = typeof cell === "number" ? Math.round(cell * units) / units : 0
  return Math.max(0, Math.min(visual.max, v))
}

// 塗った星の色（決めていなければテーマの色）
export const starFill = (visual: Pick<StarsVisual, "color">): string =>
  visual.color === undefined ? "var(--data-star-fill)" : colorPaint(visual.color).fill
