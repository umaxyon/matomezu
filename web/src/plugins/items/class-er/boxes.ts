// クラスの箱とテーブルの箱の定義。どちらも図面のページに置き、中身の行（クラスの属性・クラスの操作・テーブルの列）を上から順に持つ。
// 高さは中身から決まり（size.ts）、幅だけを利用者が変える。置いたときと行を足したときは、文字から決まる幅まで広げる（行のアクション）。
// 行は線の接点パート（partsOf）で、行を指さない線の端は上下の辺の真ん中と見出しの左右の 4 点だけにつなぐ（ports.points）。
// 簡略表示かフル表示かは、箱の項目 display、無ければページの設定 CLASS_ER_DISPLAY（大きさは変わらない）
import { z } from "zod"
import type { ShapeAddArgs, ShapeEditArgs } from "../../../plugin-api"
import { SHOWN_KINDS } from "../../../plugin-api"
import { ownedPiece } from "../../base"
import { kit } from "./kit"
import { AttrRowSchema, attrText, ColumnRowSchema, columnTexts, DISPLAYS, OpRowSchema, opText } from "./model"
import {
  BOX_MIN_W,
  boxPoints,
  classLayout,
  classNaturalWidth,
  classParts,
  headHeight,
  tableLayout,
  tableNaturalWidth,
  tableParts,
} from "./size"

// 簡略表示かフル表示か（ページの設定。箱の項目 display が無い箱はこれ）
export const CLASS_ER_DISPLAY = kit.defineSetting({
  id: "display",
  holder: "page",
  title: "Class and table display",
  schema: z
    .enum(DISPLAYS)
    .describe(
      "How the page's class and table boxes show their rows when they have no display of their own: full, or brief (class rows show only names and parameter names, without the stereotype; table rows show only the key and the column name)",
    ),
  default: "full",
  help: kit.message("Display help"),
})

const displayProp = z
  .enum(DISPLAYS)
  .optional()
  .describe("This box's display, over the page setting. Brief does not change the box's size.")

// 箱の色のテーマキー（塗り・文字・線。kind は class か table）と、AI に見せる描いた色（ビューの CSS は --er-* に写して描く）
const boxTokens = <K extends "class" | "table">(kind: K) =>
  [
    { id: `${kind}-fill`, fallback: "fill" },
    { id: `${kind}-text`, fallback: "text" },
    { id: `${kind}-line`, fallback: "line" },
  ] as const
const boxPaint = (kind: "class" | "table") => ({
  roles: { fill: `var(--${kind}-fill)`, text: `var(--${kind}-text)`, line: `var(--${kind}-line)` },
})

// 箱の追加と編集のダイアログ（行は行のダイアログで書く）
export const CLASS_ADD_DIALOG = kit.defineDialogWith<ShapeAddArgs>()({
  id: "class-add",
  title: "Add class",
  content: a => ({ kind: SHOWN_KINDS.page, id: a.page }),
})
export const CLASS_EDIT_DIALOG = kit.defineDialogWith<ShapeEditArgs>()({
  id: "class-edit",
  title: "Edit class",
  content: a => ({ kind: SHOWN_KINDS.item, id: a.item, page: a.page }),
  edits: a => [a.item],
})
export const TABLE_ADD_DIALOG = kit.defineDialogWith<ShapeAddArgs>()({
  id: "table-add",
  title: "Add table",
  content: a => ({ kind: SHOWN_KINDS.page, id: a.page }),
})
export const TABLE_EDIT_DIALOG = kit.defineDialogWith<ShapeEditArgs>()({
  id: "table-edit",
  title: "Edit table",
  content: a => ({ kind: SHOWN_KINDS.item, id: a.item, page: a.page }),
  edits: a => [a.item],
})

// 行の追加と編集のダイアログ（箱 box の、section の最後に足す・行 row を書く）
export const ROW_ADD_DIALOG = kit.defineDialogWith<{
  page: string
  box: string
  section: "attrs" | "ops" | "columns"
}>()({
  id: "row-add",
  title: "Add row",
  content: a => ({ kind: SHOWN_KINDS.item, id: a.box, page: a.page }),
})
export const ROW_EDIT_DIALOG = kit.defineDialogWith<{ page: string; box: string; row: string }>()({
  id: "row-edit",
  title: "Edit row",
  content: a => ({ kind: SHOWN_KINDS.item, id: a.row, page: a.page }),
  edits: a => [a.row],
})

export const CLASS = kit.defineShape({
  id: "shape-class",
  kind: "shape",
  version: 1,
  title: "Class",
  capabilities: ["connectable", "resizable"],
  themeProp: "theme",
  captionProp: "name",
  toolbox: "panel",
  content: { attrs: z.array(AttrRowSchema), ops: z.array(OpRowSchema) },
  props: z
    .strictObject({
      name: z.string().default("").describe("The class name, drawn in bold."),
      stereotype: z
        .string()
        .default("")
        .describe('Drawn as «...» above the name, such as "interface"; hidden in brief display. Empty for none.'),
      abstract: z.boolean().default(false).describe("Draws the name in italics."),
      display: displayProp,
      theme: z.string().min(1).optional(),
    })
    .describe(
      `A UML class box: the name, attributes (attrs) and operations (ops). Its height follows its rows; add rows with ${kit.name("row-add")}. A line can end on a row (exitPart/enterPart of the line).`,
    ),
  size: { w: BOX_MIN_W, h: classLayout({ props: { name: "", stereotype: "" } }).h },
  min: { w: BOX_MIN_W, h: classLayout({ props: { name: "", stereotype: "" } }).h },
  stretch: "width",
  sizeOf: c => ({ w: c.w ?? classNaturalWidth(c), h: classLayout(c).h }),
  captionWidth: c => classNaturalWidth(c),
  portsOf: c => ({ points: size => boxPoints(size, headHeight(c.props.stereotype)) }),
  partsOf: c => classParts(c),
  labelOf: (c, id) => {
    const attr = c.attrs?.find(r => r.id === id)
    if (attr) return attrText(attr.props, "full")
    const op = c.ops?.find(r => r.id === id)
    return op ? opText(op.props, "full") : c.props.name
  },
  search: {
    piecesOf: c => [
      { piece: "name", text: c.props.name, marks: "none" as const },
      ...(c.attrs ?? []).map(r => ({ piece: ownedPiece(r.id, "name"), text: r.props.name, marks: "none" as const })),
      ...(c.ops ?? []).map(r => ({ piece: ownedPiece(r.id, "name"), text: r.props.name, marks: "none" as const })),
    ],
    props: ["name"],
  },
  dialogs: { add: CLASS_ADD_DIALOG.id, edit: CLASS_EDIT_DIALOG.id },
  aiPaint: boxPaint("class"),
  tokens: boxTokens("class"),
})

export const TABLE = kit.defineShape({
  id: "shape-table",
  kind: "shape",
  version: 1,
  title: "Table",
  capabilities: ["connectable", "resizable"],
  themeProp: "theme",
  captionProp: "name",
  toolbox: "panel",
  content: { columns: z.array(ColumnRowSchema) },
  props: z
    .strictObject({
      name: z.string().default("").describe("The table name, drawn in bold."),
      display: displayProp,
      theme: z.string().min(1).optional(),
    })
    .describe(
      `A database table box (physical): the name and the columns, each with its key (PK/FK), name, type and whether NULL is allowed. Its height follows its columns; add them with ${kit.name("row-add")}. A line can end on a column (exitPart/enterPart of the line).`,
    ),
  size: { w: BOX_MIN_W, h: tableLayout({ props: { name: "" } }).h },
  min: { w: BOX_MIN_W, h: tableLayout({ props: { name: "" } }).h },
  stretch: "width",
  sizeOf: t => ({ w: t.w ?? tableNaturalWidth(t), h: tableLayout(t).h }),
  captionWidth: t => tableNaturalWidth(t),
  portsOf: () => ({ points: size => boxPoints(size, headHeight("")) }),
  partsOf: t => tableParts(t),
  labelOf: (t, id) => {
    const col = t.columns?.find(r => r.id === id)
    return col ? columnTexts(col.props, "full").name : t.props.name
  },
  search: {
    piecesOf: t => [
      { piece: "name", text: t.props.name, marks: "none" as const },
      ...(t.columns ?? []).map(r => ({ piece: ownedPiece(r.id, "name"), text: r.props.name, marks: "none" as const })),
    ],
    props: ["name"],
  },
  dialogs: { add: TABLE_ADD_DIALOG.id, edit: TABLE_EDIT_DIALOG.id },
  aiPaint: boxPaint("table"),
  tokens: boxTokens("table"),
})

// 行の右クリックのメニュー（このプラグインの ui で core/catalog.ts に書き足す）
export const ROW_CONTEXT = kit.name("row-context")
