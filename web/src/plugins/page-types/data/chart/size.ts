// チャートの表の寸法: 列の幅は、見出し（太字）とセルのうち一番長い文字（星の列は星と値の数）の幅に、左右の余白と罫線を足した幅。行の高さは 1 行ぶんで決まった高さ（セルの中では折り返さない）。
// 文字の幅は base の text で計算するので、画面でも常駐でも同じ大きさになる。画面（ChartItemView）はこの値のとおりに描く

import { starGap, starRowWidth, TEXT_LOOK, textWidth } from "../../../base"
import type { Cell, Table } from "../dataset/table"
import { cellText } from "../dataset/table"
import { badgeOf, type CellVisuals, starsOf } from "./cell-visuals"
import type { StarsVisual } from "./chart"

// 表の見た目の寸法（px）。ChartItemView.module.css と同じ値にする
export const TABLE_LOOK = {
  border: 1, // 外枠
  rule: 1, // 罫線
  padX: 8, // セルの左右の余白
  padY: 2, // セルの上下の余白
  line: TEXT_LOOK.line,
  head: TEXT_LOOK.caption, // 見出しの字
  cell: TEXT_LOOK.body, // セルの字
  badge: TEXT_LOOK.caption, // バッジの字（太字）
  badgePadX: 8, // バッジの字の左右の余白
  star: 14, // 星の大きさ
} as const

const L = TABLE_LOOK

// 行の高さ（罫線を含まない。2 行目からは上に罫線を引く）
export const ROW_HEIGHT = L.line + 2 * L.padY

// 列の幅（2 列目からは左の罫線を含む）
export function columnWidths(table: Table, visuals?: CellVisuals): number[] {
  return table.columns.map((c, i) => {
    const stars = starsOf(visuals, c.id)
    // バッジは太字で、左右に余白を持つ
    const cellWidth = (cell: Cell) =>
      badgeOf(visuals, c.id, cell) === undefined
        ? textWidth(cellText(cell), L.cell)
        : textWidth(cellText(cell), L.badge) + 2 * L.badgePadX
    const cells = stars ? [starsCellWidth(stars, table, i)] : table.rows.map(r => cellWidth(r.cells[i] ?? ""))
    const widest = Math.max(textWidth(c.name, L.head), ...cells)
    return Math.ceil(widest) + 2 * L.padX + (i > 0 ? L.rule : 0)
  })
}

// 星の列のセルの幅: 星の列の幅。値の数を出すなら、星の間を空けて、列で一番広い値の幅を足す
function starsCellWidth(stars: StarsVisual, table: Table, col: number): number {
  const row = starRowWidth(stars.max, L.star)
  if (stars.valueShown !== "shown") return row
  return row + starGap(L.star) + Math.max(0, ...table.rows.map(r => textWidth(cellText(r.cells[col] ?? ""), L.cell)))
}
