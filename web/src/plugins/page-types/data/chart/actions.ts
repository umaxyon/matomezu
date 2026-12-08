// データのアクション: 中身の表を丸ごと入れ替える（data-set）。見た目・文字・軸も一緒に変えられる
import { z } from "zod"
import { type Declined, findShape, type ItemPage, NO_ITEM, type PlacedShape } from "../../../../plugin-api"
import {
  CANNOT_PLACE,
  contentIdMaker,
  declined,
  replaceShapePushing,
  roomOf,
  textPatch,
  widenForCaption,
} from "../../../base"
import { CellSchema, cellsFit, MAX_COLUMNS, MAX_ROWS, TableSchema } from "../dataset/table"
import { kit } from "../kit"
import { settleAxes } from "./axes"
import {
  BAR_DIRECTIONS,
  CROWDS,
  DATA,
  DATA_VIEWS,
  DataPropsSchema,
  MAX_SERIES,
  SERIES_CHARTS,
  SKIPS,
  SORTS,
  TEXT_ATS,
} from "./data"
import { fitTable } from "./size"

// 入れる列と行（id を書けば、今の表にあるその列・行の id を保つ。書かなければ新しく振る）
// 空を許さない（required）のは数の列だけ
const NewColumnSchema = z.discriminatedUnion("type", [
  z.strictObject({
    id: z.string().min(1).optional(),
    name: z.string(),
    type: z.literal("number"),
    required: z.literal(true).optional(),
  }),
  z.strictObject({ id: z.string().min(1).optional(), name: z.string(), type: z.literal("text") }),
])
const NewRowSchema = z.strictObject({ id: z.string().min(1).optional(), cells: z.array(CellSchema) })

// 表と一緒に変える項目（書いた項目だけを変え、null は消して既定に戻す）。軸の列と選んだ行は、columns・rows の位置（0 から）で書く
// （足したばかりの列と行は、まだ id を持たないため）
const position = z.number().int().min(0)
const PropsSchema = z.strictObject({
  ...textPatch(),
  textAt: z.enum(TEXT_ATS).nullable().optional(),
  view: z.enum(DATA_VIEWS).nullable().optional(),
  x: position.nullable().optional(),
  series: z
    .array(z.strictObject({ column: position, chart: z.enum(SERIES_CHARTS).optional() }))
    .max(MAX_SERIES)
    .nullable()
    .optional(),
  label: position.nullable().optional(),
  bar: z.enum(BAR_DIRECTIONS).nullable().optional(),
  sort: z.enum(SORTS).nullable().optional(),
  sortBy: position.nullable().optional(),
  crowd: z.enum(CROWDS).nullable().optional(),
  skip: z.enum(SKIPS).nullable().optional(),
  picked: z.array(position).nullable().optional(),
})
type DataSetProps = z.infer<typeof PropsSchema>

// 位置で書いた項目を、列と行の id で名指す項目（patch）に直す（無い位置を書いたなら、その項目と位置を名指す断り）
function propsByIds(
  props: DataSetProps,
  columns: readonly string[],
  rows: readonly string[],
): { patch: Record<string, unknown> } | Declined {
  const { x, series, label, sortBy, picked, ...rest } = props
  const refs: [string, number | null | undefined][] = [
    ["x", x],
    ["label", label],
    ["sortBy", sortBy],
    ...(series ?? []).map((s): [string, number] => ["series", s.column]),
  ]
  const column = refs.find(([, i]) => typeof i === "number" && columns[i] === undefined)
  if (column)
    return declined(`props ${column[0]} names column ${column[1]} (from 0), but there are ${columns.length} columns`)
  const row = picked?.find(i => rows[i] === undefined)
  if (row !== undefined) return declined(`props picked names row ${row} (from 0), but there are ${rows.length} rows`)
  const columnAt = (i: number | null | undefined) => (typeof i === "number" ? columns[i] : i)
  const out: Record<string, unknown> = { ...rest }
  if (x !== undefined) out.x = columnAt(x)
  if (label !== undefined) out.label = columnAt(label)
  if (sortBy !== undefined) out.sortBy = columnAt(sortBy)
  if (series !== undefined) out.series = series?.map(s => ({ ...s, column: columnAt(s.column) })) ?? null
  if (picked !== undefined) out.picked = picked?.map(i => rows[i]) ?? null
  return { patch: out }
}

// 今の項目 now に、書いた項目 patch を重ねる（null は消す。データの項目の形に合わなければ null）
function patchedProps(now: Record<string, unknown>, patch: Record<string, unknown>) {
  const props = Object.fromEntries(Object.entries({ ...now, ...patch }).filter(([, v]) => v !== null))
  const parsed = DataPropsSchema.safeParse(props)
  return parsed.success ? parsed.data : null
}

// 書いた id がどれも今の表の id で、重ならない
const IDS_KEPT = "kept"

// 書いた id（kind は列か行か）がどれも今の表の id で重ならなければ IDS_KEPT。そうでなければ、無い id か重ねて書いた id かを名指す断り
function keptIds(
  kind: "column" | "row",
  now: readonly { id: string }[] | undefined,
  given: readonly (string | undefined)[],
): typeof IDS_KEPT | Declined {
  const known = new Set((now ?? []).map(x => x.id))
  const ids = given.filter((id): id is string => id !== undefined)
  const unknown = ids.find(id => !known.has(id))
  if (unknown !== undefined) return declined(`${kind} ${unknown} is not in the table now`)
  const twice = ids.find((id, i) => ids.indexOf(id) !== i)
  return twice !== undefined ? declined(`${kind} ${twice} is given twice`) : IDS_KEPT
}

// 形の候補 shapes を順に put で置き、最初に置けたページ（どれも置けなければ CANNOT_PLACE）
function firstPlaced(
  shapes: readonly PlacedShape[],
  put: (shape: PlacedShape) => ItemPage | typeof CANNOT_PLACE,
): ItemPage | typeof CANNOT_PLACE {
  for (const s of shapes) {
    const next = put(s)
    if (next !== CANNOT_PLACE) return next
  }
  return CANNOT_PLACE
}

// データ item の表を、columns と rows で丸ごと入れ替える。props を書けば、見た目・文字・軸も一緒に変える（item-update と同じく書いた項目だけ。軸は列の位置で書く）。
// 表の見た目なら、表と文字の領域が全部見える大きさ（紙の端まで）に合わせ、ほかの見た目でキャプションが変わったら、見える幅まで広げる（widenForCaption）。
// 列が無ければ表を消す（No Data に戻す）。行のセルが列の数と型に合わない・今の表に無い id を書いた・props が無い位置を書いたか項目に合わない・データでないなら断る

export const DATA_SET = kit.defineAction({
  id: "data-set",
  attach: { items: [DATA.id] },
  aiDescription:
    "Replace the whole table of a data item (@matomezu/data:shape-data). Each column has a name and a type, number or text; each row has one cell per column, in column order: a finite number in a number column, a string in a text column. No cell may be empty: write 0 where a number is missing. A number column may have required true: the user's data editing dialog then refuses an empty cell in it instead of reading it as 0 (without it, an empty cell is read as 0); a text column cannot have it. As the whole table is replaced, read the table with read_page first and give each column's required back, or the user's choice is lost. A table has at most 30 columns and 1000 rows, and a text cell at most 200 characters. A column or row given with the id of one in the table now keeps that id (and what refers to it); one without an id gets a new id. While the item shows the table (view table), it is resized to show the whole table, up to the paper's edge, pushing the items it would come too close to (when they cannot move, it keeps its size); a column is as wide as its longest text and a row is one line high. With no columns, the table is removed and the item shows No Data. props, when given, changes the item's look, text and axes together with the table, as @matomezu/paper:item-update does (only the props given; null removes one), except that x, series columns, label and sortBy are positions (from 0) in columns and picked are positions in rows, so a new column or row can be named before it has an id; outside the table view, a caption that grows widens the item to show it. It is refused when a row's cells do not fit the columns, when an id is not in the table now, or when props names a position that is not there or does not fit the item. Axes naming a column that is gone or no longer a number column are dropped. Returns the ids of the columns and rows, in order. read_page shows the table in the item's table field.",
  title: "Set data",
  target: "page",
  args: z.strictObject({
    item: z.string().min(1),
    columns: z.array(NewColumnSchema).max(MAX_COLUMNS),
    rows: z.array(NewRowSchema).max(MAX_ROWS),
    props: PropsSchema.optional(),
  }),
  permissionScope: { item: "item" },
  run: (page, args, ctx) => {
    const found = findShape(page, args.item)
    if (found === NO_ITEM || found.shape.item !== DATA.id)
      return {
        declined:
          found === NO_ITEM
            ? `there is no item ${args.item} on the page`
            : `${args.item} is not a data item (${DATA.id})`,
      }
    const now = found.shape
    const before = now.table
    if (args.columns.length === 0) {
      if (args.rows.length > 0)
        return { declined: "rows need columns (with no columns, give no rows to remove the table)" }
      const byIds = args.props ? propsByIds(args.props, [], []) : { patch: {} }
      if ("declined" in byIds) return byIds
      const props = patchedProps(now.props, byIds.patch)
      if (!props) return declined("props do not fit a data item")
      const { table: _, ...rest } = now
      const emptied = { ...rest, props }
      const shown = widenForCaption(ctx.catalog, page, now, emptied as PlacedShape)
      const tries = [shown, ...(shown !== emptied ? [emptied as PlacedShape] : [])]
      const next = firstPlaced(tries, s => replaceShapePushing(ctx.catalog, page, args.item, () => s))
      return next !== CANNOT_PLACE
        ? { next, result: { columns: [], rows: [] } }
        : { declined: `${args.item} cannot be placed: the items it would push cannot move` }
    }
    const columnIds = args.columns.map(c => c.id)
    const rowIds = args.rows.map(r => r.id)
    const columnsKept = keptIds("column", before?.columns, columnIds)
    if (columnsKept !== IDS_KEPT) return columnsKept
    const rowsKept = keptIds("row", before?.rows, rowIds)
    if (rowsKept !== IDS_KEPT) return rowsKept
    if (!args.rows.every(r => cellsFit(args.columns, r.cells)))
      return {
        declined: `row ${args.rows.findIndex(r => !cellsFit(args.columns, r.cells))} (from 0) does not fit the columns: one cell per column, a number in a number column and a string in a text column`,
      }
    const newId = contentIdMaker(page, ctx.newId)
    const table = TableSchema.safeParse({
      columns: args.columns.map(c => ({
        id: c.id ?? newId(),
        name: c.name,
        type: c.type,
        ...(c.type === "number" && c.required ? { required: true as const } : {}),
      })),
      rows: args.rows.map(r => ({ id: r.id ?? newId(), cells: r.cells })),
    })
    if (!table.success) return { declined: "the table does not fit a data item's table" }
    const columns = table.data.columns.map(c => c.id)
    const rows = table.data.rows.map(r => r.id)
    const byIds = args.props ? propsByIds(args.props, columns, rows) : { patch: {} }
    if ("declined" in byIds) return byIds
    const patched = patchedProps(now.props, byIds.patch)
    if (!patched) return declined("props do not fit a data item")
    // 軸は新しい表に合わせる（無くなった列の軸を外し、グラフで軸が無ければ既定の列を選ぶ）
    const props = settleAxes(patched, table.data)
    // 表の見た目なら、表と文字の領域が全部見える大きさ（紙の端で止める）に合わせる。合わせて置けなければ、大きさはそのまま
    const paper = roomOf(ctx.catalog, page)
    const onPage = page.items?.some(i => i.id === args.item) ?? false
    const room = onPage ? { w: paper.w - now.x, h: paper.h - now.y } : paper
    const fitted = props.view === "table" ? fitTable(table.data, props, room) : null
    const item = { ...now, props, table: table.data }
    // 表に合わせないときは、キャプションが見える幅まで広げる（広げて置けなければ、大きさはそのまま）
    const shown = fitted ? item : widenForCaption(ctx.catalog, page, now, item as PlacedShape)
    const tries = [
      ...(fitted ? [{ ...item, ...fitted }] : []),
      ...(shown !== item ? [shown] : []),
      item,
    ] as PlacedShape[]
    const next = firstPlaced(tries, s => replaceShapePushing(ctx.catalog, page, args.item, () => s))
    return next !== CANNOT_PLACE
      ? { next, result: { columns, rows } }
      : { declined: `${args.item} cannot be placed: the items it would push cannot move` }
  },
})
