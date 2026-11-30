// 箱: キャプションと本文を入れる四角。キャプションと本文の間に区切り線を引ける（本文があるときだけ）。
// 幅と高さは置いたアイテムの w・h で、利用者が変える（size.ts）。本文は高さに収まらない分を … で切る（本文の字数は BODY_MAX まで）。
// 色（color）はテーマの上の塗りの上書き: 代表色の名前ならそのテーマの色、#rrggbb ならどのテーマでもその色、無ければテーマの塗り（paint.ts）。
// 置くときは、置く所を覚えて追加のダイアログ（box-add）を開き、中身を決めてから置く。中身は編集のダイアログ（box-edit）で変える
import { z } from "zod"
import type { ShapeAddArgs, ShapeEditArgs } from "../../../plugin-api"
import { blockEmpty, blockLabel, ColorSchema, NEST_PADDING, textProps } from "../../base"
import { kit } from "./kit"
import { BOX_MIN, BOX_SIZE, headHeight, placedHeight, placedWidth, VALIGNS } from "./size"

// 箱の塗りのテーマキー（色の見本の「なし」もこの色）
export const BOX_FILL = {
  id: kit.name("box-fill"),
  fallback: "fill",
  themeValues: { "@matomezu/base:sticky": "#fff3a6", "@matomezu/base:simple": "#ffffff" },
} as const

// 箱の追加のダイアログ。開いたステージのブックの、ページ page の at（紙の上の左上）に置く
export const BOX_ADD_DIALOG = kit.defineDialogWith<ShapeAddArgs>()({ id: "box-add" })

// 箱の編集のダイアログ。開いたステージのブックの、ページ page の箱 item の中身を変える
export const BOX_EDIT_DIALOG = kit.defineDialogWith<ShapeEditArgs>()({ id: "box-edit", edits: a => [a.item] })

export const BoxPropsSchema = z
  .strictObject({
    ...textProps("center", false), // キャプション・区切り線・本文と寄せ（キャプションは中央寄せ）
    theme: z.string().min(1).optional(), // 箱に当てるテーマの id（無ければページのテーマ）
    color: ColorSchema.optional(), // 塗りの色（代表色の名前か #rrggbb。無ければテーマの塗り）
    // 本文の列の幅（無ければ箱の中いっぱい。base の文字の塊の bodyColumn）
    bodyWidth: z
      .number()
      .positive()
      .optional()
      .describe(
        "Width in pixels of the column the body wraps in (bodyAlign aligns inside it). It is never narrower than the caption, and a box narrower than it fills its inside. The column follows captionAlign: left-aligned under a left caption, centered under a centered one, right-aligned under a right one. Without it, the body fills the box's inside",
      ),
    // キャプション・区切り線・本文の塊を置く縦の位置（無ければ自動。size.ts の vAlignOf）
    vAlign: z
      .enum(VALIGNS)
      .optional()
      .describe(
        "Where the caption, divider and body sit together in the box: top, middle or bottom. Without it, middle when the box has no body and no children, else top. In a nest box holding children, middle is drawn as top, and bottom puts the children's area above the caption and body",
      ),
  })
  .describe(
    "A box placed without w is as wide as its caption up to 20 characters (64 at the least), and widens to show a longer caption up to 20 characters; without h, tall enough to show up to 5 lines of its body. The body wraps to the width and what does not fit in the height is cut with …",
  )

// 内包ボックスの追加のダイアログ（箱の追加のダイアログと同じ見た目で、内包ボックスを置く）
export const NEST_BOX_ADD_DIALOG = kit.defineDialogWith<ShapeAddArgs>()({ id: "nest-box-add" })

// 箱と内包ボックスで共通のテーマキー（同じ見た目。プラグインが持ち、アイテムは自分のテーマキーを持たない）
export const BOX_TOKENS = [
  BOX_FILL,
  {
    id: kit.name("box-line"),
    value: "#cdcdd6",
    themeValues: {
      "@matomezu/base:sticky": "#d9c873",
      "@matomezu/base:simple": "#262626",
      "@matomezu/base:matomezu": "#e3dbd2",
    },
  }, // 枠線（標準は淡い灰色。テーマごとの値は themeValues）
  {
    id: kit.name("box-text"),
    fallback: "text",
    themeValues: { "@matomezu/base:sticky": "#3b3524", "@matomezu/base:simple": "#1a1a1a" },
  },
  {
    id: kit.name("box-radius"),
    value: "8px",
    shades: "one",
    themeValues: { "@matomezu/base:sticky": "3px", "@matomezu/base:simple": "4px" },
  }, // 角の丸み
  {
    id: kit.name("box-shadow"),
    value: "drop-shadow(0 1px 3px rgba(0, 0, 0, 0.14))",
    shades: "one",
    themeValues: {
      "@matomezu/base:sticky": "drop-shadow(0 3px 5px rgba(70, 55, 20, 0.28))",
      "@matomezu/base:simple": "none",
      "@matomezu/base:matomezu": "drop-shadow(0 1px 3px rgba(90, 60, 30, 0.14))",
    },
  }, // 影（CSS の filter の値。標準は薄い影）
  { id: kit.name("box-fold"), value: "0px", shades: "one", themeValues: { "@matomezu/base:sticky": "12px" } }, // 右上の角を折り返す大きさ（付箋）
] as const

// 箱と内包ボックスに共通の定義。大きさは w・h（無ければキャプションの幅と、本文が 5 行まで見える高さ）
const BOX_BASE = {
  kind: "shape",
  version: 1,
  title: "Box",
  themeProp: "theme", // 個別のテーマ（この形だけ別のテーマで描く）
  captionProp: "caption", // キャプション（変わったら見える幅まで広げる）
  toolbox: true,
  props: BoxPropsSchema,
  size: BOX_SIZE, // 幅の既定と、置いたときの一番低い高さ
  min: BOX_MIN,
  sizeOf: (box: { w?: number; h?: number; props: z.output<typeof BoxPropsSchema> }) => {
    const w = box.w ?? placedWidth(box.props)
    return { w, h: box.h ?? placedHeight(box.props, w) }
  },
  captionWidth: (box: { props: z.output<typeof BoxPropsSchema> }) => placedWidth(box.props),
  // 名前はキャプション、無ければ本文の最初の行（base の labelOf）
  labelOf: (box: { props: z.output<typeof BoxPropsSchema> }) => blockLabel(box.props),
  tokens: [],
} as const

export const BOX = kit.defineShape({
  ...BOX_BASE,
  id: "shape-box",
  capabilities: ["connectable", "resizable"],
  dialogs: { add: BOX_ADD_DIALOG.id, edit: BOX_EDIT_DIALOG.id },
})

// 内包ボックス: 箱と同じ見た目で、子の形を持てる（ケイパビリティ nests）。子があれば、w・h は大きさの下限になる（子まで入る大きさは base が決める）。
// 子の領域は、キャプションと本文を全部出した下から（左は NEST_PADDING）。キャプションも本文も無ければ、上も NEST_PADDING から。縦の位置が下なら、上から NEST_PADDING で、下にキャプションと本文の高さを空ける。
// 縦の位置を下へ・下から変えたら、子を子の領域が動いた分だけ動かす（並びは崩さない）
type BoxData = { w?: number; props: z.output<typeof BoxPropsSchema>; shapes?: readonly { y: number }[] }
const below = (box: BoxData) => box.props.vAlign === "bottom"
const head = (box: BoxData) =>
  blockEmpty(box.props) ? NEST_PADDING : headHeight(box.props, box.w ?? placedWidth(box.props))
const originY = (box: BoxData) => (below(box) ? NEST_PADDING : head(box))
export const NEST_BOX = kit.defineShape({
  ...BOX_BASE,
  id: "shape-nest-box",
  capabilities: ["connectable", "resizable", "nests"],
  dialogs: { add: NEST_BOX_ADD_DIALOG.id, edit: BOX_EDIT_DIALOG.id },
  childOrigin: box => ({ x: NEST_PADDING, y: originY(box) }),
  childBottom: box => (below(box) ? head(box) : NEST_PADDING),
  "@matomezu/paper:settle": (box, before) => {
    if (!before || !box.shapes || below(box) === below(before)) return box
    const dy = originY(box) - originY(before)
    return { ...box, shapes: box.shapes.map(c => ({ ...c, y: c.y + dy })) }
  },
})
