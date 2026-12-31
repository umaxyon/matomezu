// データセットのページの格子: 選んだセル・入り方・書いている字と、画面だけに置く足した行を、ステージごとのプラグイン状態 DATASET_SHEET に置き（ビューが描く）、
// それを動かす・入る・決める・戻す純な変わり（コマンドとキーは commands.ts）。表はページの物を毎回読み、下書きに持たない。
// セルを決めると（動く・Enter・Tab・ほかのセルを押す）、その行のセルを行の差分（page-update の setRows）で書く。数として読めない字のセルは決められず、そのまま残る（印はビュー。Escape で戻す）。
// 足した行（行番号の右クリック、最後の行での Enter・Tab）は、どのセルも決められる字になるまで画面だけに置き、なったら addRows で書く（1 つだけ）。
// 書いているセルは、焦点が外れても決める。最後の行での Enter・Tab で足した行は、何も書かずに離れると消える。入っていないときの Escape は何も書いていない足した行を捨て、書いた足した行は行の消しで捨てる。
// 貼り付けは、タブ区切りの字を選んだセルから右下へ（はみ出す行は足す）、書き換わる行と足す行を 1 回の page-update で書く（読めない字があれば貼らない）
import { kit } from "../kit"
import { blank, cellOk, type DraftColumn, parseNumber, pasteCells } from "./draft"
import type { RowEdits } from "./input"
import { type Cell, cellText, type DatasetTable, MAX_ROWS } from "./table"

// 入り方: 入っていない・打って入った（矢印で決めて動く）・今の字のまま入った（F2・ダブルクリック。矢印は字の中を動く）
type Entered = "none" | "typed" | "edit"

// 画面だけに置く足した行: 見せる行の中の位置と、セルの字。auto は最後の行での Enter・Tab で足し、まだ何も決めていない行
interface AddedRow {
  at: number
  cells: readonly string[]
  auto: boolean
}
export const NO_ADDED = "none"

export interface SheetState {
  page: string // どのページの格子か
  cell: { row: number; col: number } // 選んだセル（見せる行の中の位置）
  entered: Entered
  text: string // 入っている間の、書いている字
  added: AddedRow | typeof NO_ADDED
}

export const DATASET_SHEET = kit.definePluginStateOf<SheetState>()({ id: "sheet", scope: "stage" })

// 開いたときの格子: 左上を選ぶ
export const startSheet = (page: string): SheetState => ({
  page,
  cell: { row: 0, col: 0 },
  entered: "none",
  text: "",
  added: NO_ADDED,
})

// 見せる行の 1 つ: 表の行（id）か、画面だけの足した行（added）
export type ShownRow =
  | { added: false; id: string; cells: readonly string[] }
  | { added: true; cells: readonly string[] }

// 見せる行: 表の行に、足した行を挿した物
export function shownRows(table: DatasetTable, added: SheetState["added"]): ShownRow[] {
  const rows: ShownRow[] = table.rows.map(r => ({ added: false, id: r.id, cells: r.cells.map(cellText) }))
  if (added !== NO_ADDED) rows.splice(Math.min(added.at, rows.length), 0, { added: true, cells: added.cells })
  return rows
}

// 行のメニューを開いた行: 表の行（id）か、画面だけの足した行か、行の無い表の先頭。
// 開いている間にほかの窓や AI が行を足すか消すと位置はずれるので、位置では覚えない
export type RowRef = { id: string } | "added" | "start"
export const rowRefOf = (row: ShownRow): RowRef => (row.added ? "added" : { id: row.id })

// 行 ref の、見せる行の中の今の位置（もう無ければ ROW_GONE）
export const ROW_GONE = -1
export const positionOf = (s: SheetState, table: DatasetTable, ref: RowRef): number =>
  ref === "start"
    ? 0
    : shownRows(table, s.added).findIndex(r => (r.added ? ref === "added" : ref !== "added" && r.id === ref.id))

// 決めた字 text の、列 c のセル（数の列の空は 0）
const cellValue = (c: DraftColumn | undefined, text: string): Cell =>
  c?.type === "number" ? (parseNumber(text) ?? 0) : text

// 格子の変わり: 次の格子と、書く行の差分（書く物が無ければ無し）
export interface Step {
  sheet: SheetState
  edits?: RowEdits
}
// 選んだセルが決められない（読めない字）ので、変えない
export const STUCK = "stuck"

// 足した行が、どのセルも決められる字なら、書く差分にする
function flushAdded(s: SheetState, table: DatasetTable): Step {
  const a = s.added
  if (a === NO_ADDED || a.auto || !a.cells.every((text, i) => cellOk(table.columns[i], text))) return { sheet: s }
  const cells = a.cells.map((text, i) => cellValue(table.columns[i], text))
  return { sheet: { ...s, added: NO_ADDED }, edits: { addRows: [{ at: a.at, cells }] } }
}

// 2 つの差分を 1 回の書き込みにまとめる（どちらも無ければ無し）
function joined(a: RowEdits | undefined, b: RowEdits | undefined): RowEdits | undefined {
  if (!a || !b) return a ?? b
  const setRows = [...(a.setRows ?? []), ...(b.setRows ?? [])]
  const addRows = [...(a.addRows ?? []), ...(b.addRows ?? [])]
  const removeRows = [...(a.removeRows ?? []), ...(b.removeRows ?? [])]
  const edits = {
    ...(setRows.length ? { setRows } : {}),
    ...(addRows.length ? { addRows } : {}),
    ...(removeRows.length ? { removeRows } : {}),
  }
  return Object.keys(edits).length > 0 ? edits : undefined
}

// 差分 edits があれば添えた、格子の変わり
const withEdits = (sheet: SheetState, edits: RowEdits | undefined): Step => (edits ? { sheet, edits } : { sheet })

// 選んだセルの書いている字を決める（入っていなければそのまま。読めない字なら STUCK）
export function settle(s: SheetState, table: DatasetTable): Step | typeof STUCK {
  if (s.entered === "none") return { sheet: s }
  const column = table.columns[s.cell.col]
  if (!cellOk(column, s.text)) return STUCK
  const out = { ...s, entered: "none" as const, text: "" }
  const row = shownRows(table, s.added)[s.cell.row]
  if (!row) return { sheet: out }
  if (row.added && s.added !== NO_ADDED) {
    const cells = s.added.cells.map((t, i) => (i === s.cell.col ? s.text : t))
    return flushAdded({ ...out, added: { ...s.added, cells, auto: false } }, table)
  }
  const now = row.added ? undefined : table.rows.find(r => r.id === row.id)
  if (!now || row.cells[s.cell.col] === s.text) return { sheet: out }
  const cells = now.cells.map((c, i) => (i === s.cell.col ? cellValue(column, s.text) : c))
  return { sheet: out, edits: { setRows: [{ id: now.id, cells }] } }
}

// 見せる行の数
const rowCount = (s: SheetState, table: DatasetTable) => table.rows.length + (s.added === NO_ADDED ? 0 : 1)

// 選んだセルを決めてから、行 row・列 col を選ぶ（端で止める）。何も書かずに足した行（auto）を離れたら、その行を捨てる
export function select(s: SheetState, table: DatasetTable, row: number, col: number): Step | typeof STUCK {
  const done = settle(s, table)
  if (done === STUCK) return STUCK
  let next = done.sheet
  let to = row
  if (next.added !== NO_ADDED && next.added.auto && row !== next.added.at) {
    if (row > next.added.at) to = row - 1
    next = { ...next, added: NO_ADDED }
  }
  const rows = rowCount(next, table)
  const at = { row: clamp(to, rows - 1), col: clamp(col, table.columns.length - 1) }
  return { ...done, sheet: { ...next, cell: at } }
}

const clamp = (n: number, max: number) => Math.max(0, Math.min(n, max))

// 選んだセルを決めてから、下（up なら上）へ動く。最後の行からは、行を足して動く（足した行が既にあるか、MAX_ROWS なら動かない）
export function moveDown(s: SheetState, table: DatasetTable, up: boolean): Step | typeof STUCK {
  const { row, col } = s.cell
  if (up) return select(s, table, row - 1, col)
  return row >= rowCount(s, table) - 1 ? toNewRow(s, table, col) : select(s, table, row + 1, col)
}

// 選んだセルを決めてから、右（back なら左）へ動く。行の端からは次（前）の行の端へ。最後のセルからは、行を足して次の行の初めへ
export function moveNext(s: SheetState, table: DatasetTable, back: boolean): Step | typeof STUCK {
  const { row, col } = s.cell
  const cols = table.columns.length
  if (back) return col > 0 ? select(s, table, row, col - 1) : select(s, table, row - 1, row > 0 ? cols - 1 : 0)
  if (col < cols - 1) return select(s, table, row, col + 1)
  return row >= rowCount(s, table) - 1 ? toNewRow(s, table, 0) : select(s, table, row + 1, 0)
}

// 選んだセルを決めてから、最後に行を足して、その列 col を選ぶ
function toNewRow(s: SheetState, table: DatasetTable, col: number): Step | typeof STUCK {
  const done = settle(s, table)
  if (done === STUCK) return STUCK
  if (done.sheet.added !== NO_ADDED || table.rows.length >= MAX_ROWS)
    return { ...done, sheet: { ...done.sheet, cell: { ...s.cell } } }
  // 決めた差分は、ページに当たる前なので、足す行の位置は差分のあとの行の数
  const at = table.rows.length + (done.edits?.addRows?.length ?? 0)
  const added = { at, cells: table.columns.map(blank), auto: true }
  return { ...done, sheet: { ...done.sheet, added, cell: { row: at, col } } }
}

// 行の位置 at に行を足す（行番号の右クリック）。どのセルも決められる字なら、すぐ書く
export function addRowAt(s: SheetState, table: DatasetTable, at: number): Step | typeof STUCK {
  const done = settle(s, table)
  if (done === STUCK || done.sheet.added !== NO_ADDED || table.rows.length >= MAX_ROWS) return STUCK
  // 決めたセルの書き込み（setRows か、埋まった足した行の addRows）と、足す行を 1 回で書く（消し → 置き換え → 足しの順に、前から足す）
  const added = { at, cells: table.columns.map(blank), auto: false }
  const next = flushAdded({ ...done.sheet, added, cell: { row: at, col: s.cell.col } }, table)
  return withEdits(next.sheet, joined(done.edits, next.edits))
}

// 選んだセルを決めてから、行 row を消す（足した行なら捨てる）。決めた書き込みと消すのは 1 回で書く。足した行より上を消したら、足した行も 1 つ上がる
export function removeRowAt(s: SheetState, table: DatasetTable, row: number): Step | typeof STUCK {
  const shown = shownRows(table, s.added)[row]
  if (!shown) return { sheet: s }
  // 足した行の中で書いている字は、行といっしょに捨てる（決めると、埋まった行が書かれてしまう）
  const inside = shown.added && s.cell.row === row
  const done = inside ? { sheet: { ...s, entered: "none" as const, text: "" } } : settle(s, table)
  if (done === STUCK) return STUCK
  const kept = done.sheet
  const cell = (n: number) => ({
    row: clamp(kept.cell.row > row ? kept.cell.row - 1 : kept.cell.row, n),
    col: kept.cell.col,
  })
  if (shown.added) return withEdits({ ...kept, added: NO_ADDED, cell: cell(table.rows.length - 1) }, done.edits)
  // 消すのは足すより先に当たるので、決めて書く足した行（addRows）と画面だけの足した行は、消した行より後ろなら 1 つ上がる
  const up = (at: number) => (at > row ? at - 1 : at)
  const flushed = done.edits?.addRows?.map(r => ({ ...r, at: up(r.at ?? Number.MAX_SAFE_INTEGER) }))
  const edits = done.edits && flushed ? { ...done.edits, addRows: flushed } : done.edits
  const added = kept.added === NO_ADDED ? kept.added : { ...kept.added, at: up(kept.added.at) }
  const last = table.rows.length + (flushed?.length ?? 0) + (added === NO_ADDED ? 0 : 1) - 2
  return withEdits({ ...kept, added, cell: cell(last) }, joined(edits, { removeRows: [shown.id] }))
}

// 選んだセルの字を text にする（入っていなければ、打って入る）
export const typed = (s: SheetState, text: string): SheetState => ({
  ...s,
  entered: s.entered === "none" ? "typed" : s.entered,
  text,
})

// 選んだセルに、今の字のまま入る（F2・ダブルクリック）
export function enterCell(s: SheetState, table: DatasetTable): SheetState {
  const text = shownRows(table, s.added)[s.cell.row]?.cells[s.cell.col]
  return text === undefined ? s : { ...s, entered: "edit", text }
}

// 入っていれば入る前の字に戻し、入っていなくて足した行を選んでいれば、その行を捨てる
export function cancel(s: SheetState, table: DatasetTable): SheetState {
  if (s.entered !== "none") return { ...s, entered: "none", text: "" }
  const empty = s.added !== NO_ADDED && s.added.cells.every((text, i) => text === blank(table.columns[i]))
  if (s.added !== NO_ADDED && s.added.at === s.cell.row && empty)
    return { ...s, added: NO_ADDED, cell: { ...s.cell, row: Math.max(0, s.cell.row - 1) } }
  return s
}

// 選んだセルを空にして決める（決められなければ、空のまま入っている）
export function clear(s: SheetState, table: DatasetTable): Step {
  const emptied = { ...s, entered: "typed" as const, text: "" }
  const done = settle(emptied, table)
  return done === STUCK ? { sheet: emptied } : done
}

// 貼れない理由: 数の列に数として読めない字が入る（not-numbers）か、足した行の空を許さないセルが空のまま（added-unfilled）か
export type PasteRefusal = "not-numbers" | "added-unfilled"

// 選んだセルから右下へ、セルの並び grid を貼る（決められないセルが残るなら、貼らずにその理由）
export function paste(s: SheetState, table: DatasetTable, grid: readonly (readonly string[])[]): Step | PasteRefusal {
  const rows = shownRows(table, s.added)
  const draft = {
    columns: [...table.columns],
    rows: rows.map(r => ({ ...(r.added ? {} : { id: r.id }), cells: [...r.cells] })),
  }
  const done = pasteCells(draft, s.cell, grid)
  if (done.rows === 0) return { sheet: s }
  const stuck = done.draft.rows.findIndex(r => r.cells.some((text, i) => !cellOk(table.columns[i], text)))
  if (stuck >= 0) {
    const cells = done.draft.rows[stuck]?.cells ?? []
    const typed = cells.some((text, i) => text.trim() !== "" && !cellOk(table.columns[i], text))
    return s.added !== NO_ADDED && stuck === s.added.at && !typed ? "added-unfilled" : "not-numbers"
  }
  const values = (cells: readonly string[]) => cells.map((text, i) => cellValue(table.columns[i], text))
  const setRows = done.draft.rows.flatMap((r, i) =>
    r.id !== undefined && r.cells.some((text, j) => text !== rows[i]?.cells[j])
      ? [{ id: r.id, cells: values(r.cells) }]
      : [],
  )
  // id の無い行は、足した行とはみ出した行。前から順に足すので、位置は見せる行の中の位置
  const addRows = done.draft.rows.flatMap((r, i) => (r.id === undefined ? [{ at: i, cells: values(r.cells) }] : []))
  return withEdits({ ...s, added: NO_ADDED }, joined({ setRows }, { addRows }))
}
