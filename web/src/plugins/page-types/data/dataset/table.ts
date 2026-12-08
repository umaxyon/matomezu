// データの表: 型の決まった列と、列の数だけセルを持つ行の 2 次元の表。数の列のセルはどれも数、文字の列のセルはどれも文字で、空のセルは無い。
// 列と行は id を持ち（ページの中で重ならない）、グラフの軸は列を id で名指す。列の名前を変えても軸は外れない
import { z } from "zod"

// 列の型: 数（number）か文字（text）
const COLUMN_TYPES = ["number", "text"] as const
export type ColumnType = (typeof COLUMN_TYPES)[number]

const ColumnSchema = z.discriminatedUnion("type", [
  z.strictObject({
    id: z.string().min(1),
    name: z.string(), // 見出しに出す列の名前
    type: z.literal("number"),
    // 空のセルを許さない（編集のダイアログで、空のセルは誤り）。無ければ、空のセルは 0 として決める。表のセルは空にならない
    required: z.literal(true).optional(),
  }),
  z.strictObject({ id: z.string().min(1), name: z.string(), type: z.literal("text") }),
])
export type Column = z.infer<typeof ColumnSchema>

// 表の大きさの上限: 列・行の数と、文字のセルの字数（動くたびに表全体を調べるので、無限に大きな表は持たない）
export const MAX_COLUMNS = 30
export const MAX_ROWS = 1000
export const MAX_CELL_CHARS = 200

// セル: 数の列は有限の数、文字の列は文字（MAX_CELL_CHARS まで）
export const CellSchema = z.union([z.number().finite(), z.string().max(MAX_CELL_CHARS)])
export type Cell = z.infer<typeof CellSchema>

// セルを文字にした物（数は JavaScript の書き方の数）
export const cellText = (cell: Cell): string => (typeof cell === "number" ? String(cell) : cell)

const TableRowSchema = z.strictObject({
  id: z.string().min(1),
  cells: z.array(CellSchema), // 列の順に、列の数だけ
})

// セルの並びが列の数と型に合うか
export const cellsFit = (columns: readonly Pick<Column, "type">[], cells: readonly Cell[]): boolean =>
  cells.length === columns.length &&
  cells.every((c, i) => (columns[i]?.type === "number" ? typeof c === "number" : typeof c === "string"))

// 列と行の id がどれも重ならないか
const uniqueIds = (table: { columns: readonly { id: string }[]; rows: readonly { id: string }[] }): boolean => {
  const ids = [...table.columns, ...table.rows].map(x => x.id)
  return new Set(ids).size === ids.length
}

// 表: 列は 1 つ以上（列の無い表は持たない）、行は 0 個以上。どの行のセルも列に合う
export const TableSchema = z
  .strictObject({
    columns: z.array(ColumnSchema).min(1).max(MAX_COLUMNS),
    rows: z.array(TableRowSchema).max(MAX_ROWS),
  })
  .refine(t => t.rows.every(r => cellsFit(t.columns, r.cells)), {
    message: "Every row has one cell per column, a number in a number column and a string in a text column",
  })
  .refine(uniqueIds, { message: "Column and row ids are all different" })
export type Table = z.infer<typeof TableSchema>

// データセットのページの表: 列の無い表も持つ（作ったばかりのデータセット。列が無ければ行も無い）
export const DatasetTableSchema = z
  .strictObject({
    columns: z.array(ColumnSchema).max(MAX_COLUMNS),
    rows: z.array(TableRowSchema).max(MAX_ROWS),
  })
  .refine(t => t.columns.length > 0 || t.rows.length === 0, { message: "Rows need columns" })
  .refine(t => t.rows.every(r => cellsFit(t.columns, r.cells)), {
    message: "Every row has one cell per column, a number in a number column and a string in a text column",
  })
  .refine(uniqueIds, { message: "Column and row ids are all different" })
export type DatasetTable = z.infer<typeof DatasetTableSchema>

// 列の無い表
export const EMPTY_TABLE: DatasetTable = { columns: [], rows: [] }
