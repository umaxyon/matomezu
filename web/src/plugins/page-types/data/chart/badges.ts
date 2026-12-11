// 表のバッジ: badges に書いた列のセルは、どれもバッジで描く。セルの文字から文字の色を引き、書いていない文字は色なしのバッジ（data の badges）
import { textColorId } from "../../../base"
import { type Cell, cellText } from "../dataset/table"
import type { ChartProps } from "./chart"

export type Badges = NonNullable<ChartProps["badges"]>

// 色なしのバッジ
export const PLAIN_BADGE = null

// 列 column のセル cell のバッジ: 文字の色の id か、色なし（PLAIN_BADGE）。バッジの列でなければ undefined
export const badgeOf = (badges: Badges | undefined, column: string, cell: Cell): string | null | undefined => {
  const colors = badges?.[column]
  if (colors === undefined) return undefined
  const ref = colors[cellText(cell)]
  return ref === undefined ? PLAIN_BADGE : textColorId(ref)
}
