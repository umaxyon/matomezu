// 箱: ブロック（base の text/blocks.ts）を上から並べる四角。同じ側のブロックの間には区切り線を引く。
// 幅と高さは置いたアイテムの w・h で、利用者が変える（size.ts）。ブロックは高さに収まらない分を … で切る（1 つのブロックの字数は BODY_MAX まで）。
// 色（color）はテーマの上の塗りの上書き: 代表色の名前ならそのテーマの色、#rrggbb ならどのテーマでもその色、無ければテーマの塗り（paint.ts）。
// テーマと色は編集のダイアログ（box-edit）で変える
import { z } from "zod"
import type { ShapeEditArgs, Size } from "../../../plugin-api"
import { SHOWN_KINDS } from "../../../plugin-api"
import { type BlockLines, BlockSchema, blocksLabel, ColorSchema, enumRef, NEST_PADDING, SERVICE_ICON } from "../../base"
import { kit } from "./kit"
import { paintVars } from "./paint"
import {
  BLOCK_POSITIONS,
  BOX_ICON_SIDE,
  BOX_MIN,
  BOX_SIZE,
  type BoxBlock,
  blockGroups,
  blockPosition,
  boxPartRects,
  boxShownLines,
  boxTruncated,
  headHeight,
  placedHeight,
  placedWidth,
  VALIGNS,
  vAlignOf,
} from "./size"

// 箱の塗りのテーマキー（色の見本の「なし」もこの色）
export const BOX_FILL = {
  id: kit.name("box-fill"),
  fallback: "fill",
  themeValues: { "@matomezu/base:sticky": "#fff3a6", "@matomezu/base:simple": "#ffffff" },
} as const

// 箱の編集のダイアログ。開いたステージのブックの、ページ page の箱 item の中身を変える
export const BOX_EDIT_DIALOG = kit.defineDialogWith<ShapeEditArgs>()({
  id: "box-edit",
  title: "Edit box",
  content: a => ({ kind: SHOWN_KINDS.item, id: a.item, page: a.page }),
  edits: a => [a.item],
})

// ブロックの並び（ブロックを押すと焦点が入る）のキー
export const BOX_BLOCKS_KEY_SCOPE = kit.defineKeyScope({ id: "blocks", title: "Box", commandsFrom: "stage" })
export const BOX_BLOCKS_SCOPE = BOX_BLOCKS_KEY_SCOPE.id

// ブロックをその場で書く間の、その場の編集の名前（in-place.ts）: 選んだ 1 つのブロックを書く・＋文追加で一番下に足すブロックを書く・置いた直後の箱の最初のブロックを書く。
// 足すブロックを書く間は、箱を選んでいる
export const BLOCK_WRITE = kit.name("block-write")
export const ADDED_WRITE = kit.name("added-write")
export const PLACED_WRITE = kit.name("placed-write")

const BoxPropsSchema = z
  .strictObject({
    theme: z.string().min(1).optional(), // 箱に当てるテーマの id（無ければページのテーマ）
    color: ColorSchema.optional(), // 塗りの色（代表色の名前か #rrggbb。無ければテーマの塗り）
    // ブロックの並びを置く縦の位置（無ければ自動。size.ts の vAlignOf）
    vAlign: z
      .enum(VALIGNS)
      .optional()
      .describe(
        "Where the blocks sit together in the box: top, middle or bottom. Without it, middle when the box has at most one block, no children and no icon, else top. In a nest box with children or an icon, middle is drawn as top, and bottom puts the children's area above the blocks",
      ),
  })
  .describe(
    `A box's texts are its blocks (read_page shows them in its blocks, with dividers between neighbors on the same side): give them in content of @matomezu/paper:item-place as blocks when placing it, or add them with ${kit.name("block-add")}. Placed without w, it is as wide as the first line of its first block up to 20 characters (64 at the least); without h, tall enough to show all its blocks. Text that does not fit in the height is cut with …`,
  )

// 内包ボックスだけ、塗る代わりに色を枠線に使える。太さは枠線だけのときに効く
export const OUTLINE_WIDTHS = [1, 2, 3, 4] as const
const NestBoxPropsSchema = BoxPropsSchema.extend({
  icon: enumRef(SERVICE_ICON.id)
    .optional()
    .describe(
      "Service icon at the top left, flush with the outer edges (24 px). Top blocks start to its right. Nearby edge attachments move clear.",
    ),
  textPadding: z
    .enum(["standard", "compact"])
    .optional()
    .describe("Text padding inside the nest box. Default standard."),
  fillMode: z
    .enum(["filled", "outline"])
    .optional()
    .describe(
      "Default filled. With outline, the inside is transparent and color sets the border and dividers (default text color).",
    ),
  outlineWidth: z
    .literal(OUTLINE_WIDTHS)
    .optional()
    .describe("Outer border width in pixels for outline only. Default 1."),
}).describe(BoxPropsSchema.description ?? "")

export const NestBlockSchema = BlockSchema.extend({
  vAlign: z
    .enum(BLOCK_POSITIONS)
    .optional()
    .describe(
      "Nest box only. Place this block at the top or bottom. Other blocks follow the box (middle becomes top while any block has its own position).",
    ),
})
const BOX_CONTENT = { blocks: z.array(BlockSchema) }
// 箱の形のデータ（項目とブロックの並び）
export type BoxShape = {
  w?: number
  h?: number
  props: z.output<typeof NestBoxPropsSchema>
  blocks?: readonly BoxBlock[]
}

// ブロックの項目 b の lines を 1 つの形にする: 折り返すなら lines を持たない
export function linesSettled<T extends { lines?: BlockLines | undefined }>(b: T): Omit<T, "lines"> {
  const { lines, ...rest } = b
  return lines === "single" ? { ...rest, lines } : rest
}
// 箱の中身の整え: どのブロックの lines も 1 つの形にする
const blocksSettled = <B extends BoxShape>(box: B): B =>
  box.blocks ? { ...box, blocks: box.blocks.map(b => linesSettled(b)) } : box

// 内包ボックスの枠線だけのとき、色の指定がない枠は文字と同じ色
export const BOX_TEXT = {
  id: kit.name("box-text"),
  fallback: "text",
  themeValues: { "@matomezu/base:sticky": "#3b3524", "@matomezu/base:simple": "#1a1a1a" },
} as const

// 箱と内包ボックスで共通のテーマキー（同じ見た目。プラグインが持ち、アイテムは自分のテーマキーを持たない）
export const BOX_TOKENS = [
  BOX_FILL,
  {
    id: kit.name("box-line"),
    value: "#cdcdd6",
    themeValues: {
      "@matomezu/base:calm": { light: "#94b9c2", dark: "#447687" },
      "@matomezu/base:letterpress": { light: "#493e34", dark: "#d9c7aa" },
      "@matomezu/base:fruit": "transparent",
      "@matomezu/base:sticky": "#d9c873",
      "@matomezu/base:simple": "#262626",
      "@matomezu/base:matomezu": "#e3dbd2",
    },
  }, // 枠線（標準は淡い灰色。テーマごとの値は themeValues）
  BOX_TEXT,
  {
    id: kit.name("box-radius"),
    value: "8px",
    shades: "one",
    themeValues: {
      "@matomezu/base:calm": "7px",
      "@matomezu/base:letterpress": "1px",
      "@matomezu/base:fruit": "14px",
      "@matomezu/base:sticky": "3px",
      "@matomezu/base:simple": "4px",
    },
  }, // 角の丸み
  {
    id: kit.name("box-shadow"),
    value: "drop-shadow(0 1px 3px rgba(0, 0, 0, 0.14))",
    shades: "one",
    themeValues: {
      "@matomezu/base:calm": "drop-shadow(0 1px 2px rgba(16, 35, 55, 0.15))",
      "@matomezu/base:letterpress": "none",
      "@matomezu/base:fruit": "none",
      "@matomezu/base:sticky": "drop-shadow(0 3px 5px rgba(70, 55, 20, 0.28))",
      "@matomezu/base:simple": "none",
      "@matomezu/base:matomezu": "drop-shadow(0 1px 3px rgba(90, 60, 30, 0.14))",
    },
  }, // 影（CSS の filter の値。標準は薄い影）
  { id: kit.name("box-fold"), value: "0px", shades: "one", themeValues: { "@matomezu/base:sticky": "12px" } }, // 右上の角を折り返す大きさ（付箋）
] as const

// 箱と内包ボックスに共通の定義。大きさは w・h（無ければ最初のブロックの最初の行の幅と、ブロックが全部見える高さ）
const BOX_BASE = {
  kind: "shape",
  version: 1,
  title: "Box",
  themeProp: "theme", // 個別のテーマ（この形だけ別のテーマで描く）
  toolbox: true,
  content: BOX_CONTENT,
  // 置いたら、空の箱の最初のブロックを書き始める
  "@matomezu/paper:in-place": { added: PLACED_WRITE },
  size: BOX_SIZE, // 幅の既定と、置いたときの一番低い高さ
  min: BOX_MIN,
  settle: blocksSettled,
  sizeOf: (box: BoxShape) => {
    const blocks = box.blocks ?? []
    const w = box.w ?? placedWidth(blocks, box.props)
    return { w, h: box.h ?? placedHeight(blocks, w, box.props) }
  },
  captionWidth: (box: BoxShape) => placedWidth(box.blocks ?? [], box.props),
  // 文字が全部は出ないブロックと、全部を出すのに要る大きさ（size.ts）
  truncatedOf: (box: BoxShape & { id: string }, size: Size) => boxTruncated(box.blocks ?? [], size, box.props),
  // AI に見せる語の途中の折り返しが見る、ブロックごとの描いた行
  shownLinesOf: (box: BoxShape, size: Size) => boxShownLines(box.blocks ?? [], size, box.props),
  // AI に見せる重なりが見る、ブロックごとの字の在る所（子があれば並びは上）
  partRectsOf: (box: BoxShape & { shapes?: readonly unknown[] }, size: Size) => {
    const blocks = box.blocks ?? []
    return boxPartRects(
      blocks,
      size,
      vAlignOf(box.props.vAlign, blocks, !!box.props.icon || (box.shapes ?? []).length > 0),
      box.props,
    )
  },

  // 箱の名前は最初の空白だけでない行、ブロックの名前はそのブロックの最初の空白だけでない行（base の labelOf）
  labelOf: (box: BoxShape & { id: string }, id: string) => {
    const blocks = box.blocks ?? []
    const block = blocks.find(b => b.id === id)
    return blocksLabel(block ? [block] : blocks)
  },
  // 箱の文字は、ブロックごとに探す（base の検索。base の textOf もこれから作る。替えるのは block-update の searchReplace）
  search: {
    piecesOf: (box: BoxShape) =>
      (box.blocks ?? []).map(b => ({ piece: b.id, text: b.text, marks: "rich-heads" as const })),
  },
  // AI に見せる描いた色（ビューの CSS と同じ変数。色を当てたときの上書きは paint.ts）
  aiPaint: {
    roles: { fill: "var(--box-fill)", text: "var(--box-text)", line: "var(--box-line)" },
    vars: (box: BoxShape) => paintVars(box.props.color, box.props.fillMode),
  },
  tokens: [],
} as const

export const BOX = kit.defineShape({
  ...BOX_BASE,
  id: "shape-box",
  props: BoxPropsSchema,
  capabilities: ["connectable", "resizable"],
  dialogs: { edit: BOX_EDIT_DIALOG.id },
})

// 内包ボックス: 既定は箱と同じ見た目で、子の形を持てる（ケイパビリティ nests）。子があれば、w・h は大きさの下限になる（子まで入る大きさは base が決める）。
// 子を置く場所の上下に、それぞれの側の文字が収まる高さを取る。
type BoxData = BoxShape & { shapes?: readonly { y: number }[] }
function reserved(box: BoxData, side: "top" | "bottom") {
  const blocks = box.blocks ?? []
  const group = blockGroups(blocks, box.props.vAlign)[side]
  const props = side === "top" ? box.props : { ...box.props, icon: undefined }
  if (!group.length) return props.icon ? BOX_ICON_SIDE : NEST_PADDING
  return headHeight(group, box.w ?? placedWidth(blocks, box.props), props)
}

// 上下の切り替え・余白の変更で子の並びを崩さず移す。通常の文字編集は settleChildren に任せる。
function shiftChildren<T extends BoxData>(box: T, before: BoxData): T {
  if (!box.shapes?.length) return box
  const dy = reserved(box, "top") - reserved(before, "top")
  return dy ? { ...box, shapes: box.shapes.map(c => ({ ...c, y: c.y + dy })) } : box
}

// 前からあるブロックのどれかが、上と下のもう一方の側へ移ったか（箱の縦の位置か、ブロックの個別の位置が変わったとき）
function sideChanged(box: BoxData, before: BoxData): boolean {
  const was = new Map((before.blocks ?? []).map(b => [b.id, blockPosition(b, before.props.vAlign)]))
  return (box.blocks ?? []).some(b => was.has(b.id) && was.get(b.id) !== blockPosition(b, box.props.vAlign))
}

export const NEST_BOX = kit.defineShape({
  ...BOX_BASE,
  id: "shape-nest-box",
  props: NestBoxPropsSchema,
  content: { blocks: z.array(NestBlockSchema) },
  capabilities: ["connectable", "resizable", "nests"],
  dialogs: { edit: BOX_EDIT_DIALOG.id },
  childOrigin: box => ({ x: NEST_PADDING, y: reserved(box, "top") }),
  childBottom: box => reserved(box, "bottom"),
  edgeObstacles: (box, size) => {
    if (!box.props.icon) return []
    const blocks = box.blocks ?? []
    const top = new Set(blockGroups(blocks, box.props.vAlign).top.map(b => b.id))
    const text = boxPartRects(blocks, size, vAlignOf(box.props.vAlign, blocks, true), box.props)
    return [
      { x: 0, y: 0, w: BOX_ICON_SIDE, h: BOX_ICON_SIDE },
      ...text.filter(b => top.has(b.part) && b.rect.w > 0).map(b => b.rect),
    ]
  },
  settle: (settling, before) => {
    const box = blocksSettled(settling)
    return before &&
      (sideChanged(box, before) ||
        box.props.icon !== before.props.icon ||
        box.props.textPadding !== before.props.textPadding ||
        box.props.fillMode !== before.props.fillMode ||
        box.props.outlineWidth !== before.props.outlineWidth)
      ? shiftChildren(box, before)
      : box
  },
})
