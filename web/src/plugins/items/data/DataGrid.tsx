// データの編集の格子: 線 1 本の表。上に列の名前（その上に小さく薄く型）、左に行番号のラベル（棒・折れ線で選んだ行だけ文字を出すときは、その印も）。見出しの行と行番号はスクロールしても残る。
// セルは文字だけで描き、選んだセルには見た目の無い入力Form 1 つを重ねる（青い枠。入ると、白地にセルの文字を出して書ける）。入力Form はセルを動いても同じ要素のまま動かし（焦点と変換を切らない）、
// キーの範囲 DATA_GRID_KEY_SCOPE を名乗る（キーは grid.ts のコマンド）。入っていないときに打った字は、上書きで入る（grid.ts の typed）。
// セルを押すと選び、ダブルクリックか F2 で入る。行番号を右クリックすると行の足し消しのメニュー（DATA_ROW_CONTEXT）。列の名前をダブルクリックすると列の設定を開く。
// 入っていないときの Ctrl+V は、タブ区切りの文字を選んだセルから右下へ貼る（draft.ts の parseTsv・pasteCells）。入っている間はそのセルに貼り、タブと改行は空白にする（pasteInCell）。
// 数の列で決められないセルは赤
import {
  type ClipboardEvent,
  type CSSProperties,
  type MouseEvent,
  memo,
  type PointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react"
import { useContextMenu, useMessages } from "../../../plugin-api/ui"
import { OneLineText, TextField } from "../../base/ui"
import styles from "./DataDialog.module.css"
import { cellOk, type DraftColumn, parseTsv, pasteCells, pasteInCell } from "./draft"
import {
  DATA_GRID_KEY_SCOPE,
  DATA_ROW_CONTEXT,
  edited,
  enterCell,
  type GridState,
  selectCell,
  typed,
  withPicked,
} from "./grid"
import { kit } from "./kit"
import { MAX_CELL_CHARS } from "./table"

export function DataGrid({
  grid,
  set,
  onColumns,
}: {
  grid: GridState
  set: (g: GridState) => void
  onColumns: () => void
}) {
  const t = useMessages(kit)
  const input = useRef<HTMLInputElement>(null)
  const openMenu = useContextMenu(DATA_ROW_CONTEXT)
  // 描き直さない行が押したときに、今の下書きで変える
  const latest = useRef(grid)
  latest.current = grid
  const pick = useCallback(
    (i: number) => {
      set(withPicked(latest.current, i))
    },
    [set],
  )
  const menu = useRef(openMenu)
  menu.current = openMenu
  const openRowMenu = useCallback((e: MouseEvent, i: number) => menu.current(e, { row: i }), [])
  const { draft, axes, cell, entered } = grid
  // 行ごとに項目の文字を出すかの印（棒と折れ線で、選んだ行だけを出すとき）
  const picking = (axes.view === "bar" || axes.view === "line") && axes.skip === "picked"
  const picked = new Set(axes.picked)
  const row = draft.rows[cell.row]
  const text = row?.cells[cell.col] ?? ""
  const bad = row !== undefined && !cellOk(draft.columns[cell.col], text)
  // 選んだセルが動いたら、入力Form をそのセルに見せる（焦点がある間だけ。開いたときにキャプションから焦点を奪わない）
  // biome-ignore lint/correctness/useExhaustiveDependencies: 入力Form の位置は選んだセルで変わる
  useLayoutEffect(() => {
    const el = input.current
    if (el && document.activeElement === el) el.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [cell.row, cell.col])
  // F2・ダブルクリックで入ったら、書く所を末尾に
  useEffect(() => {
    const el = input.current
    if (el && entered === "edit") el.setSelectionRange(el.value.length, el.value.length)
  }, [entered])
  if (draft.columns.length === 0) return <div className={styles.grid} />
  // セルか行番号を押したら、そのセル（行番号なら行の今の列）を選んで入力Form に焦点を当てる
  const press = (e: PointerEvent<HTMLElement>) => {
    const target = (e.target as Element).closest<HTMLElement>("[data-row]")
    if (!target || e.button !== 0 || (e.target as Element).closest("input[type=checkbox]")) return
    const r = Number(target.dataset.row)
    const c = target.dataset.col === undefined ? cell.col : Number(target.dataset.col)
    e.preventDefault()
    if (r !== cell.row || c !== cell.col || entered !== "none") set(selectCell(grid, r, c))
    input.current?.focus()
  }
  const paste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault()
    const el = e.currentTarget
    if (entered !== "none") {
      const at = el.selectionStart ?? el.value.length
      const done = pasteInCell(el.value, at, el.selectionEnd ?? at, e.clipboardData.getData("text/plain"))
      set(typed(grid, done.text.slice(0, MAX_CELL_CHARS)))
      requestAnimationFrame(() => el.setSelectionRange(done.caret, done.caret))
      return
    }
    const done = pasteCells(draft, cell, parseTsv(e.clipboardData.getData("text/plain")))
    if (done.rows > 0) set(edited(grid, { draft: done.draft }))
  }
  return (
    <div className={styles.grid} onPointerDown={press}>
      <table>
        <thead>
          <tr>
            <th className={styles.corner} />
            {draft.columns.map((c, i) => (
              <th key={c.id ?? `new-${i}`} className={styles.head} onDoubleClick={onColumns}>
                <span className={styles.type}>{c.type === "number" ? t("Number") : t("Text")}</span>
                <OneLineText text={c.name} className={styles.name} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody
          onDoubleClick={e => {
            if ((e.target as Element).closest("td[data-row]")) set(enterCell(grid))
          }}
        >
          {draft.rows.map((r, i) => (
            <GridRow
              key={r.id ?? `new-${i}`}
              row={i}
              cells={r.cells}
              columns={draft.columns}
              picking={picking}
              picked={picked.has(i)}
              onPick={pick}
              onMenu={openRowMenu}
            />
          ))}
        </tbody>
      </table>
      <TextField
        ref={input}
        className={styles.cell}
        style={{ "--at-row": cell.row, "--at-col": cell.col } as CSSProperties}
        data-key-scope={DATA_GRID_KEY_SCOPE.id}
        data-entered={entered !== "none"}
        data-type={draft.columns[cell.col]?.type}
        aria-invalid={bad}
        aria-label={t("Data cells")}
        assists={entered !== "none"}
        maxLength={MAX_CELL_CHARS}
        value={entered === "none" ? "" : text}
        onChange={e => set(typed(grid, e.target.value))}
        onPaste={paste}
      />
    </div>
  )
}

// 1 行: 行番号のラベル（選んだ行だけ文字を出すときは印も）と、セルの文字。表の行の物が変わらなければ描き直さない
const GridRow = memo(function GridRow({
  row,
  cells,
  columns,
  picking,
  picked,
  onPick,
  onMenu,
}: {
  row: number
  cells: readonly string[]
  columns: readonly DraftColumn[]
  picking: boolean
  picked: boolean
  onPick: (row: number) => void
  onMenu: (e: MouseEvent, row: number) => void
}) {
  const t = useMessages(kit)
  return (
    <tr>
      <th scope="row" className={styles.rowHead} data-row={row} onContextMenu={e => onMenu(e, row)}>
        <span>{row + 1}</span>
        {picking && (
          <input type="checkbox" aria-label={t("Show label")} checked={picked} onChange={() => onPick(row)} />
        )}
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
