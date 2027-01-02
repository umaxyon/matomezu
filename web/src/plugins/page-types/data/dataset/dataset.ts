// データセットのページのタイプ: ページ 1 枚が表 1 つで、ページのフィールド table に列と行を持つ（列が無ければ行も無い）。紙を持たず、印刷しない。
// データセットのページは、データセットのフォルダ（システムフォルダ）とその下にだけ置ける（base の holds-page-type）。チャートは、どのデータセットかを指して描く。
// 作るときは列と行を id 無しで受け、直すときは表を丸ごと（列と行。id を書いた物はその id を保つ）か、行の差分（setRows・addRows・removeRows）で受ける。
// 振った列と行の id を返すのは、そのあと行を id で直せるように
import { z } from "zod"
import { DOCUMENT_THEME_TYPE, PAPER_IDS, pageFieldsWay } from "../../../base"
import { kit } from "../kit"
import { INQUIRIES_BY_MONTH_EXAMPLE, OPEN_INQUIRIES_EXAMPLE, OPTION_SCORES_EXAMPLE } from "./examples"
import {
  builtTable,
  editedTable,
  FreshColumnsSchema,
  FreshRowsSchema,
  NewColumnsSchema,
  NewRowsSchema,
  RowEditsSchema,
} from "./input"
import { type DatasetTable, DatasetTableSchema, EMPTY_TABLE, MAX_CELL_CHARS, MAX_COLUMNS, MAX_ROWS } from "./table"

// ページ page の表（無いか形が違えば列の無い表）
export function tableOf(page: object): DatasetTable {
  const table = DatasetTableSchema.safeParse("table" in page ? page.table : undefined)
  return table.success ? table.data : EMPTY_TABLE
}

// 探すのは、列の名前とセル（探すだけ。セルごとに 1 つの検索単位で、当たりはセルをまたがない）
export const DATASET_PRESENTATION = kit.definePresentation({
  id: "dataset",
  paper: false,
  drawn: false,
  search: {
    piecesOf: page => {
      const table = tableOf(page)
      return [
        ...table.columns.map(c => ({ piece: `column/${c.id}`, text: c.name, marks: "none" as const })),
        ...table.rows.flatMap(r =>
          r.cells.map((cell, i) => ({
            piece: `cell/${r.id}/${table.columns[i]?.id ?? i}`,
            text: String(cell),
            marks: "none" as const,
          })),
        ),
      ]
    },
  },
})

const TABLE_LIMITS = `A table has at most ${MAX_COLUMNS} columns and ${MAX_ROWS} rows, and a text cell at most ${MAX_CELL_CHARS} characters. Each column has a name and a type, number or text; each row has one cell per column, in column order: a finite number in a number column, a string in a text column. No cell may be empty: write 0 where a number is missing. A number column may have required true: the user's screen then refuses an empty cell in it instead of reading it as 0; a text column cannot have it`

export const DATASET = kit.definePageType({
  id: "dataset",
  version: 1,
  title: "Dataset",
  examples: [OPTION_SCORES_EXAMPLE, INQUIRIES_BY_MONTH_EXAMPLE, OPEN_INQUIRIES_EXAMPLE],
  examplesDescription: kit.message("The table a chart placed on a drawing is made from"),
  duplicatesPages: true, // 中の物は無く、写しは同じ表を持つ（チャートは元のデータセットを指したまま）
  grouping: "none",
  grow: { always: { up: false, down: true, left: false, right: false } },
  paper: { allowed: PAPER_IDS, default: "@matomezu/base:a4", orientation: "portrait" },
  fields: {
    table: DatasetTableSchema.describe(
      "The table: its columns and rows (no rows while it has no columns); none when missing",
    ).optional(),
  },
  pageFieldsInput: {
    add: pageFieldsWay({
      args: z.strictObject({
        columns: FreshColumnsSchema.describe(`The columns, in order. ${TABLE_LIMITS}`).optional(),
        rows: FreshRowsSchema.describe("The rows, in order").optional(),
      }),
      write: (_page, input, makeId) => {
        const built = builtTable(EMPTY_TABLE, input.columns ?? [], input.rows ?? [], makeId)
        if ("declined" in built) return { declined: `fields: ${built.declined}` }
        return { fields: { table: built.table }, result: { columns: built.columns, rows: built.rows } }
      },
    }),
    update: pageFieldsWay({
      args: z.strictObject({
        columns: NewColumnsSchema.describe(
          `With rows, the whole table replaced: the columns, in order (one given with the id of a column in the table now keeps that id; read the table first and give each column's required back). ${TABLE_LIMITS}`,
        ).optional(),
        rows: NewRowsSchema.describe(
          "With columns, the rows, in order (one given with the id of a row in the table now keeps that id)",
        ).optional(),
        ...RowEditsSchema,
      }),
      write: (page, input, makeId) => {
        const now = tableOf(page)
        const { columns, rows, ...edits } = input
        const whole = columns !== undefined || rows !== undefined
        const editing = Object.values(edits).some(e => e !== undefined)
        if (whole && editing)
          return { declined: "fields: give the whole table (columns and rows) or row edits, not both" }
        if (whole) {
          if (columns === undefined || rows === undefined)
            return { declined: "fields: give columns and rows together to replace the whole table" }
          const built = builtTable(now, columns, rows, makeId)
          if ("declined" in built) return { declined: `fields: ${built.declined}` }
          return { fields: { table: built.table }, result: { columns: built.columns, rows: built.rows } }
        }
        const edited = editedTable(now, edits, makeId)
        if ("declined" in edited) return { declined: `fields: ${edited.declined}` }
        return { fields: { table: edited.table }, result: { rows: edited.added } }
      },
    }),
  },
  items: { allowed: [] },
  actions: {},
  theme: "@matomezu/base:standard",
  themeTypes: [DOCUMENT_THEME_TYPE],
  presentation: DATASET_PRESENTATION.id,
  tools: "@matomezu/base:select-bird",
  // 既存のテーマが参照できるよう、以前の格子のテーマキーを残す。編集画面の色は全体設定のスキンに従う
  tokens: [
    { id: "dataset-line", fallback: "line" },
    { id: "dataset-head-fill", fallback: "surface" },
    { id: "dataset-stripe", fallback: "surface" },
  ],
  // AI の read_page の目次では、行の代わりに列と行の数と、行ごとの id と最初の列のセルを見せ、item で 1 行を引く
  aiFieldsOutline: {
    aiDescription:
      "With outline, table is {columns: [{id, name, type}], rowCount, rows: [{id, first}]} (first: the row's cell of the first column) instead of the whole rows; with item (a row's id), read_page answers that row with its cells. Read these rather than the whole page when the table is large.",
    fields: {
      table: {
        outlineOf: page => {
          const table = tableOf(page)
          return {
            columns: table.columns.map(({ id, name, type }) => ({ id, name, type })),
            rowCount: table.rows.length,
            rows: table.rows.map(r => ({ id: r.id, first: r.cells[0] })),
          }
        },
        itemOf: (page, id) => tableOf(page).rows.find(r => r.id === id),
      },
    },
  },
})

// データセットのフォルダ: 書庫ホームのシステムフォルダ。データセットのページは、この中とその下のフォルダにだけ置ける（base の holds-page-type が守る）
export const DATASETS = kit.defineSystemFolder({
  id: "datasets",
  title: "Datasets",
  order: 60,
  holdsPageType: DATASET.id,
  aiDescription: `Only dataset pages (tables of data that charts show), which are only here and in subfolders. Make a dataset here with @matomezu/base:page-create (type ${DATASET.id}, fields {columns, rows}); change its table with @matomezu/base:page-update (fields: the whole table, or setRows, addRows and removeRows).`,
})
