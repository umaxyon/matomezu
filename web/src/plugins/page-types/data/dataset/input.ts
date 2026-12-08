// 表を受ける形と組み立て: 列と行を受け、id を書いた物は今の表のその列・行の id を保ち、書かない物には新しい id を振る。
// データセットのページのフィールドの受け方（page-add・page-update）と、チャートの data-set が使う
import { z } from "zod"
import type { Declined } from "../../../../plugin-api"
import { declined } from "../../../base"
import { type Cell, CellSchema, cellsFit, type DatasetTable, DatasetTableSchema, MAX_COLUMNS, MAX_ROWS } from "./table"

// 入れる列（id を書けば、今の表にあるその列の id を保つ）。空を許さない（required）のは数の列だけ
const NewColumnSchema = z.discriminatedUnion("type", [
  z.strictObject({
    id: z.string().min(1).optional(),
    name: z.string(),
    type: z.literal("number"),
    required: z.literal(true).optional(),
  }),
  z.strictObject({ id: z.string().min(1).optional(), name: z.string(), type: z.literal("text") }),
])
export type NewColumn = z.infer<typeof NewColumnSchema>

// 入れる行（id を書けば、今の表にあるその行の id を保つ）
const NewRowSchema = z.strictObject({ id: z.string().min(1).optional(), cells: z.array(CellSchema) })
export type NewRow = z.infer<typeof NewRowSchema>

export const NewColumnsSchema = z.array(NewColumnSchema).max(MAX_COLUMNS)
export const NewRowsSchema = z.array(NewRowSchema).max(MAX_ROWS)

// 組んだ表と、その列・行の id（順に）
export interface BuiltTable {
  table: DatasetTable
  columns: readonly string[]
  rows: readonly string[]
}

// 書いた id がどれも今の表の id で、重ならない
const IDS_KEPT = "kept"

// 書いた id（kind は列か行か）がどれも今の表の id で重ならなければ IDS_KEPT。そうでなければ、無い id か重ねて書いた id かを名指す断り
function keptIds(
  kind: "column" | "row",
  now: readonly { id: string }[],
  given: readonly (string | undefined)[],
): typeof IDS_KEPT | Declined {
  const known = new Set(now.map(x => x.id))
  const ids = given.filter((id): id is string => id !== undefined)
  const unknown = ids.find(id => !known.has(id))
  if (unknown !== undefined) return declined(`${kind} ${unknown} is not in the table now`)
  const twice = ids.find((id, i) => ids.indexOf(id) !== i)
  return twice !== undefined ? declined(`${kind} ${twice} is given twice`) : IDS_KEPT
}

// セルの並び cells が列 columns に合わない最初の行の位置（どれも合えば -1）
const misfitRow = (columns: readonly NewColumn[], rows: readonly { cells: readonly Cell[] }[]): number =>
  rows.findIndex(r => !cellsFit(columns, r.cells))

// 列 columns と行 rows で、今の表 now を丸ごと置き換えた表（id は makeId で振る）。合わなければ断り
export function builtTable(
  now: DatasetTable,
  columns: readonly NewColumn[],
  rows: readonly NewRow[],
  makeId: () => string,
): BuiltTable | Declined {
  if (columns.length === 0 && rows.length > 0) return declined("rows need columns")
  const columnsKept = keptIds(
    "column",
    now.columns,
    columns.map(c => c.id),
  )
  if (columnsKept !== IDS_KEPT) return columnsKept
  const rowsKept = keptIds(
    "row",
    now.rows,
    rows.map(r => r.id),
  )
  if (rowsKept !== IDS_KEPT) return rowsKept
  const misfit = misfitRow(columns, rows)
  if (misfit >= 0)
    return declined(
      `row ${misfit} (from 0) does not fit the columns: one cell per column, a number in a number column and a string in a text column`,
    )
  const table = DatasetTableSchema.safeParse({
    columns: columns.map(c => ({
      id: c.id ?? makeId(),
      name: c.name,
      type: c.type,
      ...(c.type === "number" && c.required ? { required: true as const } : {}),
    })),
    rows: rows.map(r => ({ id: r.id ?? makeId(), cells: r.cells })),
  })
  if (!table.success) return declined("the table does not fit a dataset's table")
  return { table: table.data, columns: table.data.columns.map(c => c.id), rows: table.data.rows.map(r => r.id) }
}
