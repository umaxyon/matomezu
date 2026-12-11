// チャートの表の寸法: 列の幅は、見出し（太字）とセルのうち一番長い文字の幅に、左右の余白と罫線を足した幅。行の高さは 1 行ぶんで決まった高さ（セルの中では折り返さない）。
// 文字の幅は base の text で計算するので、画面でも常駐でも同じ大きさになる。画面（ChartItemView）はこの値のとおりに描く

import { TEXT_LOOK, textWidth } from "../../../base"
import type { Cell, Table } from "../dataset/table"
import { cellText } from "../dataset/table"
import { type Badges, badgeOf } from "./badges"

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
} as const

const L = TABLE_LOOK

// 行の高さ（罫線を含まない。2 行目からは上に罫線を引く）
export const ROW_HEIGHT = L.line + 2 * L.padY

// 列の幅（2 列目からは左の罫線を含む）
export function columnWidths(table: Table, badges?: Badges): number[] {
  return table.columns.map((c, i) => {
    // バッジは太字で、左右に余白を持つ
    const cellWidth = (cell: Cell) =>
      badgeOf(badges, c.id, cell) === undefined
        ? textWidth(cellText(cell), L.cell)
        : textWidth(cellText(cell), L.badge) + 2 * L.badgePadX
    const widest = Math.max(textWidth(c.name, L.head), ...table.rows.map(r => cellWidth(r.cells[i] ?? "")))
    return Math.ceil(widest) + 2 * L.padX + (i > 0 ? L.rule : 0)
  })
}
