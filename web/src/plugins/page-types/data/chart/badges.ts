// 表のバッジ: 列ごとに、セルの文字から字の色を引く（data の badges）。合う文字のセルは、その字の色のバッジで描く
import { textColorId } from "../../../base"
import { type Cell, cellText } from "../dataset/table"
import type { DataProps } from "./data"

export type Badges = NonNullable<DataProps["badges"]>

// 列 column のセル cell のバッジの字の色の id（バッジにしないセルは undefined）
export const badgeColorOf = (badges: Badges | undefined, column: string, cell: Cell): string | undefined => {
  const ref = badges?.[column]?.[cellText(cell)]
  return ref === undefined ? undefined : textColorId(ref)
}
