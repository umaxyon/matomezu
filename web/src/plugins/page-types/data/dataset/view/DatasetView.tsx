// データセットのページのビュー: 題の行に名前、その下に表の格子（線 1 本の表。上に列の名前（その上に小さく薄く型）、左に行番号。見出しの行と行番号はスクロールしても残る）。
// セルは字だけで描き、選んだセルには見た目の無い入力Form 1 つを重ねる（枠。入ると、地にセルの字を出して書ける）。入力Form はセルを動いても同じ要素のまま動かし（焦点と変換を切らない）、
// キーの範囲 DATASET_SHEET_KEY_SCOPE を名乗る（キーは sheet.ts のコマンド）。入っていないときに打った字は、上書きで入る。
// セルを押すと選び、ダブルクリックで入る。行番号を右クリックすると行の足し消しのメニュー（DATASET_ROW_CONTEXT）、ほかの所ではページのメニュー（DATASET_CONTEXT。基本設定… など共通の行）。
// 入っていないときの Ctrl+V は、タブ区切りの字を選んだセルから右下へ貼る。入っている間はそのセルに貼り、タブと改行は空白にする。
// 決められない字のセル（数の列の数でない字・空を許さない列の空）は赤。入っている間と、画面だけの足した行がある間は、ページに編集ロックを掛ける。
// 色はページのテーマのテーマキー（罫・見出しの地・偶数の行の地）。書けない者には入力Form を出さない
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
  useState,
} from "react"
import type { ActionId } from "../../../../../plugin-api"
import { type ItemPage, NO_STATE } from "../../../../../plugin-api"
import {
  useAllowed,
  useCommand,
  useContextMenu,
  useMessages,
  usePluginState,
  useSetPluginState,
  useShownPage,
} from "../../../../../plugin-api/ui"
import { ActionButton, EmojiText, OneLineText, TextField, useEditLock } from "../../../../base/ui"
import { kit } from "../../kit"
import { ColumnsModal } from "../ColumnsModal"
import {
  columnsReplaced,
  DATASET_CONTEXT,
  DATASET_ROW_ADD_ABOVE,
  DATASET_ROW_CONTEXT,
  DATASET_SHEET_EDIT,
  DATASET_SHEET_KEY_SCOPE,
  DATASET_SHEET_PASTE,
  DATASET_SHEET_REPLACE,
  DATASET_SHEET_SELECT,
  DATASET_SHEET_SETTLE,
  DATASET_SHEET_TYPE,
} from "../commands"
import { DATASET, tableOf } from "../dataset"
import { cellOk, type DraftColumn, parseTsv, pasteInCell, toDraft } from "../draft"
import { ImportModal } from "../ImportModal"
import { DATASET_SHEET, NO_ADDED, type SheetState, type ShownRow, shownRows, startSheet } from "../sheet"
import { MAX_CELL_CHARS } from "../table"
import styles from "./DatasetView.module.css"

const NO_LOCK: readonly string[] = []
const PAGE_UPDATE = "@matomezu/base:page-update" satisfies ActionId

export function DatasetView() {
  const page = useShownPage()
  if (typeof page !== "object" || page.type !== DATASET.id) return null
  return <DatasetBody page={page} />
}

function DatasetBody({ page }: { page: ItemPage }) {
  const t = useMessages(kit)
  const stored = usePluginState(kit, DATASET_SHEET)
  const set = useSetPluginState(kit, DATASET_SHEET)
  const sheet = stored !== NO_STATE && stored.page === page.id ? stored : startSheet(page.id)
  // 開いたページの格子が無ければ、左上を選んだ格子を置く
  useEffect(() => {
    if (stored === NO_STATE || stored.page !== page.id) set(startSheet(page.id))
  }, [stored, page.id, set])
  const writable = useAllowed(PAGE_UPDATE, { page: page.id }).ok
  const firstRow = useCommand(DATASET_ROW_ADD_ABOVE.id)
  const replace = useCommand(DATASET_SHEET_REPLACE.id)
  const [modal, setModal] = useState<"none" | "columns" | "importing">("none")
  const holding = sheet.entered !== "none" || sheet.added !== NO_ADDED || modal !== "none"
  useEditLock(page.id, holding ? [page.id] : NO_LOCK)
  const openMenu = useContextMenu(DATASET_CONTEXT)
  const table = tableOf(page)
  const draft = toDraft(table)
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 右クリックのメニューはポインタの操作で、キーの操作はメニューとコマンドが受ける
    <div className={styles.dataset} onContextMenu={(e: MouseEvent) => openMenu(e, {})}>
      <div className={styles.head}>
        <h2 className={styles.title}>
          <EmojiText text={page.title} />
        </h2>
        {writable && (
          <div className={styles.tools}>
            <ActionButton raised onClick={() => setModal("columns")}>
              {t("Column settings…")}
            </ActionButton>
            <ActionButton raised onClick={() => setModal("importing")}>
              {t("Import…")}
            </ActionButton>
          </div>
        )}
      </div>
      {table.columns.length === 0 ? (
        <p className={styles.empty}>{t("No columns yet")}</p>
      ) : (
        <SheetView sheet={sheet} columns={table.columns} rows={shownRows(table, sheet.added)} writable={writable} />
      )}
      {writable && table.columns.length > 0 && table.rows.length === 0 && sheet.added === NO_ADDED && (
        <div className={styles.firstRow}>
          <ActionButton raised onClick={() => firstRow.run({ row: 0 })}>
            ＋ {t("Add row")}
          </ActionButton>
        </div>
      )}
      {modal === "columns" && (
        <ColumnsModal
          columns={draft.columns}
          onApply={plan => {
            const done = columnsReplaced(table, plan)
            if ("why" in done) return done
            replace.run({ draft: done })
            return null
          }}
          onClose={() => setModal("none")}
        />
      )}
      {modal === "importing" && (
        <ImportModal before={draft} onApply={next => replace.run({ draft: next })} onClose={() => setModal("none")} />
      )}
    </div>
  )
}

function SheetView({
  sheet,
  columns,
  rows,
  writable,
}: {
  sheet: SheetState
  columns: readonly DraftColumn[]
  rows: readonly ShownRow[]
  writable: boolean
}) {
  const t = useMessages(kit)
  const input = useRef<HTMLInputElement>(null)
  const openMenu = useContextMenu(DATASET_ROW_CONTEXT)
  const select = useCommand(DATASET_SHEET_SELECT.id)
  const type = useCommand(DATASET_SHEET_TYPE.id)
  const settleCell = useCommand(DATASET_SHEET_SETTLE.id)
  const pasteCells = useCommand(DATASET_SHEET_PASTE.id)
  const enter = useCommand(DATASET_SHEET_EDIT.id)
  const menu = useRef(openMenu)
  menu.current = openMenu
  const openRowMenu = useCallback((e: MouseEvent, i: number) => menu.current(e, { row: i }), [])
  const { cell, entered } = sheet
  const text = entered === "none" ? (rows[cell.row]?.cells[cell.col] ?? "") : sheet.text
  const bad = rows[cell.row] !== undefined && !cellOk(columns[cell.col], text)
  // 選んだセルが動いたら、入力Form をそのセルに見せる（焦点がある間だけ）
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
  // セルか行番号を押したら、そのセル（行番号なら行の今の列）を選んで入力Form に焦点を当てる
  const press = (e: PointerEvent<HTMLElement>) => {
    const target = (e.target as Element).closest<HTMLElement>("[data-row]")
    if (!target || e.button !== 0) return
    const r = Number(target.dataset.row)
    const c = target.dataset.col === undefined ? cell.col : Number(target.dataset.col)
    e.preventDefault()
    if (r !== cell.row || c !== cell.col) select.run({ row: r, col: c })
    input.current?.focus()
  }
  const paste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault()
    const el = e.currentTarget
    const pasted = e.clipboardData.getData("text/plain")
    if (entered !== "none") {
      const at = el.selectionStart ?? el.value.length
      const done = pasteInCell(el.value, at, el.selectionEnd ?? at, pasted)
      type.run({ text: done.text })
      requestAnimationFrame(() => el.setSelectionRange(done.caret, done.caret))
      return
    }
    pasteCells.run({ grid: parseTsv(pasted) })
  }
  return (
    <div className={styles.grid} onPointerDown={press}>
      <table>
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
          onDoubleClick={e => {
            if (writable && (e.target as Element).closest("td[data-row]")) enter.run()
          }}
        >
          {rows.map((r, i) => (
            <SheetRow
              key={r.added ? "added" : r.id}
              row={i}
              cells={r.cells}
              columns={columns}
              added={r.added}
              onMenu={writable ? openRowMenu : undefined}
            />
          ))}
        </tbody>
      </table>
      <TextField
        ref={input}
        className={styles.cell}
        style={{ "--at-row": cell.row, "--at-col": cell.col } as CSSProperties}
        data-key-scope={DATASET_SHEET_KEY_SCOPE.id}
        data-entered={entered !== "none"}
        data-type={columns[cell.col]?.type}
        aria-invalid={bad}
        aria-label={t("Dataset cells")}
        assists={entered !== "none"}
        readOnly={!writable}
        maxLength={MAX_CELL_CHARS}
        value={entered === "none" ? "" : text}
        onChange={e => type.run({ text: e.target.value })}
        onPaste={writable ? paste : undefined}
        onBlur={() => settleCell.run()}
      />
    </div>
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
