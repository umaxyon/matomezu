// データセットの表: 上に列の名前（その上に小さく薄く型）、左に行番号、セルは字だけ。データセットのページ（DatasetView）と、作例を見るだけの表（DatasetExample）が使う。
// 列の幅と行の高さは、置く所の CSS 変数（--row-head・--col・--head・--line）で決まる。セルを選ぶ・書く動きは持たず、置く所が足す
import { type MouseEvent, memo } from "react"
import { useMessages } from "../../../../../plugin-api/ui"
import { OneLineText } from "../../../../base/ui"
import { kit } from "../../kit"
import { cellOk, type DraftColumn } from "../draft"
import type { ShownRow } from "../sheet"
import styles from "./SheetTable.module.css"

export function SheetTable({
  columns,
  rows,
  onRowMenu,
  onCellDoubleClick,
}: {
  columns: readonly DraftColumn[]
  rows: readonly ShownRow[]
  onRowMenu?: ((e: MouseEvent, row: number) => void) | undefined
  onCellDoubleClick?: (() => void) | undefined
}) {
  const t = useMessages(kit)
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th className={styles.corner} />
          {columns.map((c, i) => (
            <th key={c.id ?? i} className={styles.colHead}>
              <span className={styles.type}>{c.type === "number" ? t("Number") : t("Text")}</span>
              <OneLineText text={c.name} className={styles.name} />
            </th>
          ))}
        </tr>
      </thead>
      <tbody
        onDoubleClick={
          onCellDoubleClick &&
          (e => {
            if ((e.target as Element).closest("td[data-row]")) onCellDoubleClick()
          })
        }
      >
        {rows.map((r, i) => (
          <SheetRow
            key={r.added ? "added" : r.id}
            row={i}
            cells={r.cells}
            columns={columns}
            added={r.added}
            onMenu={onRowMenu}
          />
        ))}
      </tbody>
    </table>
  )
}

// 1 行: 行番号のラベルと、セルの字。表の行の物が変わらなければ描き直さない
const SheetRow = memo(function SheetRow({
  row,
  cells,
  columns,
  added,
  onMenu,
}: {
  row: number
  cells: readonly string[]
  columns: readonly DraftColumn[]
  added: boolean
  onMenu: ((e: MouseEvent, row: number) => void) | undefined
}) {
  return (
    <tr data-added={added}>
      <th scope="row" className={styles.rowHead} data-row={row} onContextMenu={onMenu && (e => onMenu(e, row))}>
        {added ? "＋" : row + 1}
      </th>
      {cells.map((text, col) => {
        const column = columns[col]
        return (
          <td
            // biome-ignore lint/suspicious/noArrayIndexKey: セルは列の順の並び
            key={col}
            data-row={row}
            data-col={col}
            data-type={column?.type}
            aria-invalid={!cellOk(column, text)}
          >
            <OneLineText text={text} />
          </td>
        )
      })}
    </tr>
  )
})
