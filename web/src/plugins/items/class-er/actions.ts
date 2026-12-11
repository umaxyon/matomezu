// クラスの箱とテーブルの箱の行のアクション: 行を足す・変える・消す・並べ替える（同じ箱の同じ区画の中で）。行の id は変わらないので、行につないだ線は切れない。
// 行を足すと、箱の幅を文字から決まる幅まで広げる（利用者が狭めた幅は、ほかの操作では変えない）
import { z } from "zod"
import { type CoreCatalog, findShape, type ItemPage, NO_ITEM } from "../../../plugin-api"
import { CANNOT_PLACE, innerOfPiece, mergedProps, nextItemId, ownerOfPiece, replaceShapePushing } from "../../base"
import { CLASS, TABLE } from "./boxes"
import { kit } from "./kit"
import { ATTR_ITEM, AttrPropsSchema, COLUMN_ITEM, ColumnPropsSchema, OP_ITEM, OpPropsSchema } from "./model"
import { classNaturalWidth, tableNaturalWidth } from "./size"

const SECTIONS = ["attrs", "ops", "columns"] as const
export type Section = (typeof SECTIONS)[number]

const ROW_OF = {
  attrs: { item: ATTR_ITEM, schema: AttrPropsSchema },
  ops: { item: OP_ITEM, schema: OpPropsSchema },
  columns: { item: COLUMN_ITEM, schema: ColumnPropsSchema },
} as const

interface Row {
  id: string
  item: string
  props: Record<string, unknown>
}
type Box = { id: string; item: string; w?: number; props: Record<string, unknown> } & Partial<Record<Section, Row[]>>

const ON_BOXES = { items: [CLASS.id, TABLE.id] }

// ページの箱 id（クラスの箱かテーブルの箱。どの深さの子も探す）
function findBox(page: ItemPage, id: string): Box | null {
  const found = findShape(page, id)
  return found !== NO_ITEM && (found.shape.item === CLASS.id || found.shape.item === TABLE.id)
    ? (found.shape as unknown as Box)
    : null
}

// ページの箱を next に置き換えたページ（高さが行の数で変わるので、近づきすぎた相手を押してどけ、線を整える。行が無くなった線は箱の端に戻る）。
// どけられなければ断る
const withBox = (catalog: CoreCatalog, page: ItemPage, next: Box): { next: ItemPage } | { declined: string } => {
  const replaced = replaceShapePushing(catalog, page, next.id, () => next as never)
  return replaced === CANNOT_PLACE ? { declined: `box ${next.id} would not fit with its rows` } : { next: replaced }
}

// 箱の区画（クラスの箱は属性と操作、テーブルの箱は列）
const sectionsOf = (box: Pick<Box, "item">): readonly Section[] =>
  box.item === TABLE.id ? ["columns"] : ["attrs", "ops"]

// 行 row のある区画（無ければ null）
export const sectionOfRow = (box: Box, row: string): Section | null =>
  sectionsOf(box).find(s => (box[s] ?? []).some(r => r.id === row)) ?? null

// 文字から決まる幅まで広げた箱（幅を持たない箱はそのまま。文字から決まる幅で描く）
const widened = (box: Box): Box => {
  if (box.w === undefined) return box
  const natural = box.item === TABLE.id ? tableNaturalWidth(box as never) : classNaturalWidth(box as never)
  return natural > box.w ? { ...box, w: natural } : box
}

const refused = (box: Box | null, id: string, row?: string) =>
  !box ? `there is no class or table box ${id} on the page` : `box ${id} has no row ${row}`

export const ROW_ADD = kit.defineAction({
  id: "row-add",
  attach: ON_BOXES,
  aiDescription:
    "Add a row to a class box (section attrs or ops) or a table box (section columns), at the end of the section or before the row before. The props are those of an attribute, an operation or a column (props not given take their defaults). Returns the new row's id. read_page shows a box's rows in attrs, ops or columns, in order. The box widens to fit its text.",
  title: "Add row",
  target: "page",
  args: z.strictObject({
    box: z.string().min(1),
    section: z.enum(SECTIONS),
    props: z.record(z.string(), z.unknown()).optional(),
    before: z.string().min(1).optional(),
  }),
  permissionScope: { item: "box" },
  run: (page, args, ctx) => {
    const box = findBox(page, args.box)
    if (!box) return { declined: refused(box, args.box) }
    if (!sectionsOf(box).includes(args.section))
      return { declined: `a ${box.item} has no section ${args.section}; it has ${sectionsOf(box).join(" and ")}` }
    const kind = ROW_OF[args.section]
    const props = kind.schema.safeParse(args.props ?? {})
    if (!props.success) return { declined: `the props do not fit a row of ${args.section}` }
    const rows = box[args.section] ?? []
    const at = args.before === undefined ? rows.length : rows.findIndex(r => r.id === args.before)
    if (at < 0) return { declined: refused(box, args.box, args.before) }
    const row: Row = { id: nextItemId(page, ctx.newId), item: kind.item, props: props.data }
    const next = widened({ ...box, [args.section]: [...rows.slice(0, at), row, ...rows.slice(at)] })
    const done = withBox(ctx.catalog, page, next)
    return "declined" in done ? done : { ...done, result: { row: row.id } }
  },
})

export const ROW_UPDATE = kit.defineAction({
  id: "row-update",
  attach: ON_BOXES,
  aiDescription:
    "Change some props of a row of a class or table box. Props not given stay; a prop given as null goes back to its default.",
  title: "Update row",
  target: "page",
  args: z.strictObject({
    box: z.string().min(1),
    row: z.string().min(1),
    props: z.record(z.string(), z.unknown()),
  }),
  permissionScope: { item: "box" },
  // 検索の置換は、当たりの行の名前を替える（検索単位の名前は「行の id/name」）
  searchReplace: (box, { piece, after }) =>
    innerOfPiece(piece) === "name" && piece !== "name"
      ? { box: box.id, row: ownerOfPiece(piece), props: { name: after } }
      : "none",
  run: (page, args, ctx) => {
    const box = findBox(page, args.box)
    const section = box && sectionOfRow(box, args.row)
    if (!box || !section) return { declined: refused(box, args.box, args.row) }
    const rows = box[section] ?? []
    const now = rows.find(r => r.id === args.row) as Row
    const props = ROW_OF[section].schema.safeParse(mergedProps(now.props, args.props as never))
    if (!props.success) return { declined: `the props would not fit a row of ${section}` }
    const next = { ...box, [section]: rows.map(r => (r.id === args.row ? { ...r, props: props.data } : r)) }
    const done = withBox(ctx.catalog, page, next)
    return "declined" in done ? done : { ...done, result: {} }
  },
})

export const ROW_REMOVE = kit.defineAction({
  id: "row-remove",
  attach: ON_BOXES,
  aiDescription: "Remove rows of a class or table box. A line ending on a removed row then ends on the box itself.",
  title: "Remove rows",
  target: "page",
  args: z.strictObject({ box: z.string().min(1), rows: z.array(z.string().min(1)).min(1) }),
  permissionScope: { item: "box" },
  run: (page, args, ctx) => {
    const box = findBox(page, args.box)
    const missing = box ? args.rows.find(r => sectionOfRow(box, r) === null) : undefined
    if (!box || missing !== undefined) return { declined: refused(box, args.box, missing) }
    const gone = new Set(args.rows)
    const next = Object.fromEntries(
      sectionsOf(box).map(s => [s, (box[s] ?? []).filter(r => !gone.has(r.id))]),
    ) as Partial<Box>
    const done = withBox(ctx.catalog, page, { ...box, ...next })
    return "declined" in done ? done : { ...done, result: {} }
  },
})

export const ROW_MOVE = kit.defineAction({
  id: "row-move",
  attach: ON_BOXES,
  aiDescription:
    "Move a row of a class or table box to before the row before (of the same section), or to the end of its section without before. Its id stays, so lines on it stay.",
  title: "Move row",
  target: "page",
  args: z.strictObject({
    box: z.string().min(1),
    row: z.string().min(1),
    before: z.string().min(1).optional(),
  }),
  permissionScope: { item: "box" },
  run: (page, args, ctx) => {
    const box = findBox(page, args.box)
    const section = box && sectionOfRow(box, args.row)
    if (!box || !section) return { declined: refused(box, args.box, args.row) }
    if (args.before !== undefined && sectionOfRow(box, args.before) !== section)
      return { declined: `row ${args.before} is not in the same section as row ${args.row}` }
    const rows = box[section] ?? []
    const moved = rows.find(r => r.id === args.row) as Row
    const rest = rows.filter(r => r.id !== args.row)
    const at = args.before === undefined ? rest.length : rest.findIndex(r => r.id === args.before)
    if (at < 0) return { declined: "a row cannot go before itself" }
    const next = { ...box, [section]: [...rest.slice(0, at), moved, ...rest.slice(at)] }
    const done = withBox(ctx.catalog, page, next)
    return "declined" in done ? done : { ...done, result: {} }
  },
})
