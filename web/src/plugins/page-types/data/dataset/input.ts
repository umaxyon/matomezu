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

// 作るときの列と行（今の表が無いので id を書かない）
export const FreshColumnsSchema = z
  .array(
    z.discriminatedUnion("type", [
      z.strictObject({ name: z.string(), type: z.literal("number"), required: z.literal(true).optional() }),
      z.strictObject({ name: z.string(), type: z.literal("text") }),
    ]),
  )
  .max(MAX_COLUMNS)
export const FreshRowsSchema = z.array(z.strictObject({ cells: z.array(CellSchema) })).max(MAX_ROWS)

// 行の差分: 行 id ごとのセルの置き換え・位置を言った足し・行 id での消し（消し → 置き換え → 足しの順に当てる）
export const RowEditsSchema = {
  setRows: z
    .array(z.strictObject({ id: z.string().min(1), cells: z.array(CellSchema) }))
    .describe("Rows whose cells are replaced, by row id (the cells in column order)")
    .optional(),
  addRows: z
    .array(
      z.strictObject({
        at: z
          .number()
          .int()
          .min(0)
          .describe(
            "The position (from 0) it goes to, among the rows after the ones before it; at the end without it or when past the end",
          )
          .optional(),
        cells: z.array(CellSchema),
      }),
    )
    .describe("Rows added, in order (each gets a new id)")
    .optional(),
  removeRows: z.array(z.string().min(1)).describe("The ids of the rows removed").optional(),
}

// 行の差分 edits
export type RowEdits = {
  setRows?: readonly { id: string; cells: readonly Cell[] }[] | undefined
  addRows?: readonly { at?: number | undefined; cells: readonly Cell[] }[] | undefined
  removeRows?: readonly string[] | undefined
}

// 差分の当たった表と、足した行の id（順に）
export interface EditedTable {
  table: DatasetTable
  added: readonly string[]
}

// 今の表 now に行の差分 edits を当てた表（新しい行の id は makeId で振る）。無い行・重ねて名指した行・列に合わないセル・上限を超える行の数なら断り。
// 足す位置が末尾を越えていれば末尾に足す
export function editedTable(now: DatasetTable, edits: RowEdits, makeId: () => string): EditedTable | Declined {
  const known = new Set(now.rows.map(r => r.id))
  const named = [...(edits.removeRows ?? []), ...(edits.setRows ?? []).map(r => r.id)]
  const unknown = named.find(id => !known.has(id))
  if (unknown !== undefined) return declined(`row ${unknown} is not in the table now`)
  const twice = named.find((id, i) => named.indexOf(id) !== i)
  if (twice !== undefined) return declined(`row ${twice} is named twice`)
  const misfitSet = (edits.setRows ?? []).find(r => !cellsFit(now.columns, r.cells))
  if (misfitSet) return declined(`setRows ${misfitSet.id}: the cells do not fit the columns`)
  const misfitAdd = (edits.addRows ?? []).findIndex(r => !cellsFit(now.columns, r.cells))
  if (misfitAdd >= 0) return declined(`addRows ${misfitAdd} (from 0): the cells do not fit the columns`)
  const removed = new Set(edits.removeRows ?? [])
  const set = new Map((edits.setRows ?? []).map(r => [r.id, r.cells]))
  const rows = now.rows.filter(r => !removed.has(r.id)).map(r => ({ id: r.id, cells: set.get(r.id) ?? r.cells }))
  const added: string[] = []
  for (const r of edits.addRows ?? []) {
    // 末尾を越えた位置は末尾（画面の足しは常駐の今の表の上で行い直すので、間にほかの者が行を消しても断らない）
    const at = Math.min(r.at ?? rows.length, rows.length)
    const id = makeId()
    added.push(id)
    rows.splice(at, 0, { id, cells: r.cells })
  }
  if (rows.length > MAX_ROWS) return declined(`a table has at most ${MAX_ROWS} rows`)
  const table = DatasetTableSchema.safeParse({ columns: now.columns, rows })
  if (!table.success) return declined("the table does not fit a dataset's table")
  return { table: table.data, added }
}
