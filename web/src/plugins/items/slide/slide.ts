// 描画シェイプ（SLIDE_ITEMS）。ページの items に置くアイテム（箱や線）とは別の物。
// 置き場はページの slide（ページのタイプが選ぶ）で、押し合わず、線もつながず、紙をはみ出てもよい（紙は表示の範囲）。
// slide に置ける形は、ほかのプラグインの形も、ケイパビリティ ON_SLIDE を宣言する（タイプの slide.allowed に書けるのは、宣言した形だけ。check.ts）。回せる形は ROTATES も宣言する（角度 rotation を項目に持つ）
// 線の点は、枠（幅と高さ）の中の割合（0 から 1）で持つ。枠を拡大すれば線も一緒に拡大する。
// 角度（rotation）は、描画シェイプのどれもが持つ
import { z } from "zod"
import type { CoreCatalog, Rect, ShapeData, Size } from "../../../plugin-api"
import {
  bodyText,
  ColorSchema,
  enumRef,
  type MinimapMark,
  NOT_TRUNCATED,
  OUTLINE_RULES,
  type Outline,
  type OutlineForm,
  outlineMinimapMark,
} from "../../base"
import {
  ARROW_HEADS,
  arrowFitLength,
  arrowFontSize,
  arrowOutline,
  arrowTextArea,
  arrowTextCut,
  BLOCK_ARROW_SIZE,
} from "./block-arrow"
import { kit } from "./kit"
import {
  CORNERS,
  type Corner,
  PATTERN,
  PATTERN_DOTS,
  patternDataOf,
  patternFieldApplies,
  SPACING,
  spacingHandleOf,
  spacingMovedTo,
} from "./pattern"
import { fractionIn, movedPoint, pointsOnPaper } from "./rect"
import {
  DEFAULT_FONT_SIZE,
  DEFAULT_STROKE_WIDTH,
  EMPTY_TEXT_WIDTH,
  NO_OUTLINE,
  TEXT_LINE_HEIGHT,
  type TextLook,
  textBoxPad,
  textFitSize,
} from "./text-fit"

// 置くと最背面に入る形の印（拡張ポイントに書き足した、自分の名前）
export const BEHIND = kit.name("behind")

// slide に置ける形・slide の上で回せる形のケイパビリティ
export const ON_SLIDE = kit.name("on-slide")
export const ROTATES = kit.name("rotates")
const DRAWING_CAPABILITIES = [ON_SLIDE, ROTATES] as const

declare module "../../../core/catalog" {
  interface CapabilityTable {
    "@matomezu/slide:on-slide": true // 形だけの並び（ページの slide）に置ける
    "@matomezu/slide:rotates": true // slide の上で回せる（項目に角度 rotation を持つ）
  }
  interface ShapeItemExtras<D extends ShapeData = ShapeData> {
    // 置くと最背面に入る形（模様など）。置くアクション slide-place が読む（写しを貼るときも slide-place を通る）
    "@matomezu/slide:behind"?: true
  }
}

// どのアイテムも持つ項目
const FRAME = {
  rotation: z
    .number()
    .min(-360)
    .max(360)
    .optional()
    .describe("Angle in degrees, clockwise, around the center. Without it, 0"),
}

// 枠の中の点（枠の左上が 0, 0、右下が 1, 1）
const PointSchema = z.strictObject({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) })

// 線・楕円・長方形の枠の太さ（px）の上限（既定は text-fit.ts の DEFAULT_STROKE_WIDTH）
export const MAX_STROKE_WIDTH = 200

// 線の項目（色・太さ・点線）
const STROKE = {
  color: ColorSchema.optional().describe("Line color (a palette name or #rrggbb). Without it, the text color"),
  width: z
    .number()
    .positive()
    .max(MAX_STROKE_WIDTH)
    .optional()
    .describe(`Line width in pixels. Without it, ${DEFAULT_STROKE_WIDTH}`),
  dash: z.enum(["solid", "dashed"]).optional().describe("Without it, solid"),
}

// 塗り・枠の色・枠の太さ（楕円・長方形と、文字枠の箱）
const FIGURE_PAINT = {
  fill: ColorSchema.optional().describe("Fill color. Without it, no fill"),
  stroke: z
    .union([ColorSchema, z.literal(NO_OUTLINE)])
    .optional()
    .describe(`Outline color, or "${NO_OUTLINE}" for no outline. Without it, the text color`),
  width: z
    .number()
    .min(0)
    .max(MAX_STROKE_WIDTH)
    .optional()
    .describe(`Outline width in pixels (0 for none). Without it, ${DEFAULT_STROKE_WIDTH}`),
}

// 楕円と長方形の項目（塗り・枠の色・枠の太さ）
export const FigureProps = z.strictObject({ ...FIGURE_PAINT, ...FRAME })
export type FigurePaint = Pick<z.output<typeof FigureProps>, keyof typeof FIGURE_PAINT>

// 文字枠の箱の外形（base の外形の表の一部）
export const TEXT_BOX_FORMS = ["rect", "rounded"] as const satisfies readonly OutlineForm[]

// 文字枠の箱: 字の周りの外形・塗り・枠。余白は外形と字の大きさで決まる（textBoxInset）
const TextBoxSchema = z.strictObject({
  form: z
    .enum(TEXT_BOX_FORMS)
    .optional()
    .describe("The box's outline form: rect, or rounded corners. Without it, rect"),
  ...FIGURE_PAINT,
})
export type TextBox = z.output<typeof TextBoxSchema>

// 文字枠の箱 box を patch で変えた箱。箱が無ければ、塗りから作る箱は枠なしにする（塗っただけのカード）。
// 塗りも枠も無く外形が長方形になれば、箱を外す（null）
export function changedBox(box: TextBox | undefined, patch: Partial<Record<keyof TextBox, unknown>>): TextBox | null {
  const start: Record<string, unknown> = box ? { ...box } : "fill" in patch ? { stroke: NO_OUTLINE } : {}
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete start[key]
    else start[key] = value
  }
  const next = start as TextBox
  const plain = next.fill === undefined && next.stroke === NO_OUTLINE && (next.form ?? "rect") === "rect"
  return plain ? null : next
}

// 箱の輪郭（大きさ size の文字枠いっぱい）
export const textBoxOutline = (look: TextLook & { box: TextBox }, size: Size): Outline =>
  OUTLINE_RULES[look.box.form ?? "rect"].outline(size, textBoxPad(look))

// 吹き出しの字の置き方: 本体を、文字枠の箱と同じに読む（外形の既定は角丸）
export const calloutLook = (props: z.output<typeof CalloutProps>): TextLook & { box: TextBox } => ({
  ...(props.fontSize === undefined ? {} : { fontSize: props.fontSize }),
  box: {
    form: props.form ?? "rounded",
    ...(props.fill === undefined ? {} : { fill: props.fill }),
    ...(props.stroke === undefined ? {} : { stroke: props.stroke }),
    ...(props.width === undefined ? {} : { width: props.width }),
  },
})

export const TextFrameProps = z.strictObject({
  text: bodyText(),
  fontSize: z.number().min(1).max(1000).optional().describe("Text size in pixels. Without it, 24"),
  align: z.enum(["left", "center", "right"]).optional().describe("Without it, left"),
  color: ColorSchema.optional().describe("Text color. Without it, the text color of the theme"),
  box: TextBoxSchema.optional().describe(
    "A box drawn around the text, with a margin that follows the text size. Without it, no box. To change one of its fields, send the whole box",
  ),
  ...FRAME,
})

// 吹き出しの尾の先（本体の枠に対する割合。枠の外も書ける）の既定: 本体の左下の少し外
export const CALLOUT_TAIL = { x: 0.15, y: 1.6 } as const
// 尾の先を書ける範囲（割合）。つまみで引くときは HANDLE_RANGE で止め、尾を固定して本体が動いたときは紙の点に残すので、項目は広く受ける
const HANDLE_RANGE = { min: -2, max: 3 } as const
const TAIL_RANGE = { min: -1000, max: 1000 } as const

export const CalloutProps = z.strictObject({
  text: bodyText(),
  fontSize: z.number().min(1).max(1000).optional().describe("Text size in pixels. Without it, 24"),
  align: z.enum(["left", "center", "right"]).optional().describe("Without it, left"),
  color: ColorSchema.optional().describe("Text color. Without it, the text color of the theme"),
  form: z.enum(TEXT_BOX_FORMS).optional().describe("The body's outline. Without it, rounded"),
  ...FIGURE_PAINT,
  tail: z
    .strictObject({
      x: z.number().min(TAIL_RANGE.min).max(TAIL_RANGE.max),
      y: z.number().min(TAIL_RANGE.min).max(TAIL_RANGE.max),
    })
    .optional()
    .describe(
      `The tail's tip, as a fraction of the frame (the body); outside the frame, as the tail points out of the body from its nearest side. Inside the frame, no tail. Keep it within ${HANDLE_RANGE.min} to ${HANDLE_RANGE.max} (the handle stops there). Without it, ${CALLOUT_TAIL.x}, ${CALLOUT_TAIL.y}. With tailFixed, moving, resizing or turning the body rewrites it so the tip stays at the same place on the paper, even beyond that`,
    ),
  tailFixed: z
    .boolean()
    .optional()
    .describe(
      "Whether the tail's tip stays on the paper when the body moves. Without it, false: the tip moves with the body",
    ),
  ...FRAME,
})

// 矢印: 字は 1 行で胴の中に書き、字の大きさは高さで決まる。塗り・枠・字の色は文字枠の箱と同じ
export const BlockArrowProps = z.strictObject({
  text: bodyText().describe(
    "One line inside the shaft; the text size follows the height. What does not fit is cut with … (widen the arrow to show it all)",
  ),
  color: ColorSchema.optional().describe("Text color. Without it, the text color of the theme"),
  ...FIGURE_PAINT,
  heads: z
    .enum(ARROW_HEADS)
    .optional()
    .describe(
      "Which ends have an arrowhead: tip (the end the direction points to), base (the other end), or both. Without it, tip",
    ),
  rotation: FRAME.rotation.describe(
    "The arrow's direction in degrees, clockwise: 0 points right, 90 down, 180 left. The text turns with the arrow. Without it, 0",
  ),
})

export const FreeLineProps = z.strictObject({
  points: z.array(PointSchema).min(2).max(500).describe("The line's points in order, as fractions of the frame"),
  ...STROKE,
  ...FRAME,
})

export const StraightLineProps = z.strictObject({
  from: PointSchema.optional().describe("Start, as a fraction of the frame. Without it, the top-left corner"),
  to: PointSchema.optional().describe("End, as a fraction of the frame. Without it, the bottom-right corner"),
  endHead: z.enum(["none", "arrow"]).optional().describe("A head at the end. Without it, none"),
  ...STROKE,
  ...FRAME,
})

// 線・文字・枠の色の「なし」（テーマの文字の色）。描くときも、色を選ぶ見本の「なし」も、これを使う。プラグインのテーマキー
export const SLIDE_INK = { id: kit.name("slide-ink"), fallback: "text" } as const
// 模様の既定の色（淡いテーマの色。上に重ねた字を邪魔しない）
export const SLIDE_PATTERN_INK = {
  id: kit.name("slide-pattern"),
  value: { light: "#c5d3ea", dark: "#34425a" },
} as const

// 枠の中の点（0 から 1 の割合）
export type FractionPoint = z.output<typeof PointSchema>

// 模様の項目の、起点の隅と間隔（無ければ既定）
export const cornerOf = (props: Readonly<Record<string, unknown>>): Corner =>
  (props.corner as Corner | undefined) ?? "bottom-right"
export const spacingOf = (props: Readonly<Record<string, unknown>>): number =>
  (props.spacing as number | undefined) ?? SPACING.initial

// グラデーションの始まり（色）と終わり（透けきる所）の既定: 右下から左上へ
export const GRADIENT_FROM: FractionPoint = { x: 1, y: 1 }
export const GRADIENT_TO: FractionPoint = { x: 0, y: 0 }
// 模様の項目の、グラデーションの始まりと終わり
export const gradientEndsOf = (props: Readonly<Record<string, unknown>>): [FractionPoint, FractionPoint] => [
  (props.from as FractionPoint | undefined) ?? GRADIENT_FROM,
  (props.to as FractionPoint | undefined) ?? GRADIENT_TO,
]

// 直線の端の点の既定（枠の左上と右下）
const LINE_FROM: FractionPoint = { x: 0, y: 0 }
const LINE_TO: FractionPoint = { x: 1, y: 1 }

// 線の点（線でないアイテムは無し）
export const linePointsOf = (kind: string, props: Readonly<Record<string, unknown>>): readonly FractionPoint[] =>
  LINE_POINT_RULES[kind]?.of(props) ?? []

// 線の点を、そのアイテムの項目にする
export const linePropsOf = (kind: string, points: readonly FractionPoint[]): Record<string, unknown> =>
  LINE_POINT_RULES[kind]?.props(points) ?? {}

// 線の点を動かしたときの項目: 点と、角度を外す（枠を紙の上の点から出し直すため）
export function movedLineProps(kind: string, points: readonly FractionPoint[]): Record<string, unknown> {
  return { ...linePropsOf(kind, points), rotation: null }
}

// 押しただけで置く文字枠の大きさ: 高さは文字 1 行分、幅は空の幅
const TEXT_FRAME_SIZE = { w: EMPTY_TEXT_WIDTH, h: Math.ceil(DEFAULT_FONT_SIZE * TEXT_LINE_HEIGHT) } as const

// アイテムの幅・高さの下限（px）
export const MIN_SIZE = 8
const MIN = { w: MIN_SIZE, h: MIN_SIZE } as const

// 字を書くアイテム（文字枠・吹き出し）の定義の共通の所。look は項目から字の置き方を出す
//  - 大きさを書かずに置けば字に寄せる（幅だけ書けば、その幅で折り返した高さ）
//  - 字が枠の高さに収まらなければ、切れた所（字）と、今の幅で全部を出す高さ
//  - ミニマップには箱（吹き出しは本体）のあるものだけを、その外形で描く
//  - 名前と検索は書いた字（文字の装飾を読む。base の labelOf・検索）
function textItemParts<P extends { text: string }>(look: (props: P) => TextLook) {
  return {
    sizeOf: (item: { w?: number; h?: number; props: P }): Size =>
      item.w !== undefined && item.h !== undefined
        ? { w: item.w, h: item.h }
        : textFitSize(item.props.text, look(item.props), item.w ?? null),
    truncatedOf: (item: { props: P }, size: Size) => {
      const need = textFitSize(item.props.text, look(item.props), size.w).h
      return need > size.h + 1 ? { parts: ["text"], h: need } : NOT_TRUNCATED
    },
    minimap: (item: { props: P }, r: Rect): MinimapMark[] => {
      const l = look(item.props)
      return l.box ? [outlineMinimapMark(textBoxOutline({ ...l, box: l.box }, r), r)] : []
    },
    labelOf: (item: { props: P }) => item.props.text,
    search: {
      piecesOf: (item: { props: P }) => [{ piece: "text", text: item.props.text, marks: "rich-heads" as const }],
      props: ["text"],
    },
  }
}

export const TEXT_FRAME = kit.defineShape({
  id: "slide-text",
  kind: "shape",
  version: 1,
  title: "Text frame",
  capabilities: DRAWING_CAPABILITIES,
  toolbox: true,
  props: TextFrameProps,
  tokens: [],
  size: TEXT_FRAME_SIZE,
  min: MIN,
  ...textItemParts((props: z.output<typeof TextFrameProps>) => props),
})

// 吹き出し: 文字枠と同じ字に、外形のある本体と、本体の外へ伸ばす尾。アイテムの枠は本体だけ
export const CALLOUT = kit.defineShape({
  id: "slide-callout",
  kind: "shape",
  version: 1,
  title: "Callout",
  capabilities: DRAWING_CAPABILITIES,
  toolbox: true,
  props: CalloutProps,
  tokens: [],
  size: TEXT_FRAME_SIZE,
  min: MIN,
  ...textItemParts(calloutLook),
})

// 枠 r の中の割合の点 p の、紙の上の点
const inRect = (p: { x: number; y: number }, r: { x: number; y: number; w: number; h: number }) => ({
  x: r.x + p.x * r.w,
  y: r.y + p.y * r.h,
})

export const FREE_LINE = kit.defineShape({
  id: "slide-free-line",
  kind: "shape",
  version: 1,
  title: "Free line",
  capabilities: DRAWING_CAPABILITIES,
  toolbox: true,
  props: FreeLineProps,
  tokens: [],
  size: { w: 160, h: 80 },
  min: MIN,
  minimap: (item, r): MinimapMark[] => [{ kind: "polyline", points: item.props.points.map(p => inRect(p, r)) }],
})

export const STRAIGHT_LINE = kit.defineShape({
  id: "slide-line",
  kind: "shape",
  version: 1,
  title: "Straight line",
  capabilities: DRAWING_CAPABILITIES,
  toolbox: true,
  props: StraightLineProps,
  tokens: [],
  size: { w: 160, h: 80 },
  min: MIN,
  minimap: (item, r): MinimapMark[] => [
    { kind: "polyline", points: linePointsOf(STRAIGHT_LINE.id, item.props).map(p => inRect(p, r)) },
  ],
})

export const ELLIPSE = kit.defineShape({
  id: "slide-ellipse",
  kind: "shape",
  version: 1,
  title: "Ellipse",
  capabilities: DRAWING_CAPABILITIES,
  toolbox: true,
  props: FigureProps,
  tokens: [],
  size: { w: 160, h: 100 },
  min: MIN,
  minimap: (_, r): MinimapMark[] => [{ kind: "ellipse", x: r.x, y: r.y, w: r.w, h: r.h }],
})

export const RECTANGLE = kit.defineShape({
  id: "slide-rectangle",
  kind: "shape",
  version: 1,
  title: "Rectangle",
  capabilities: DRAWING_CAPABILITIES,
  toolbox: true,
  props: FigureProps,
  tokens: [],
  size: { w: 160, h: 100 },
  min: MIN,
  minimap: (_, r): MinimapMark[] => [{ kind: "rect", x: r.x, y: r.y, w: r.w, h: r.h }],
})

// 模様の項目: 模様（列挙 pattern の値）・色・間隔・起点の隅・グラデーションの始まりと終わり
export const PatternProps = z.strictObject({
  pattern: enumRef(PATTERN.id).optional().describe(`The pattern. Without it, ${PATTERN_DOTS.id}`),
  color: ColorSchema.optional().describe("Pattern color (a palette name or #rrggbb). Without it, a pale theme color"),
  spacing: z
    .number()
    .min(SPACING.min)
    .max(SPACING.max)
    .optional()
    .describe(
      `How far apart the marks of the pattern are, as a multiple (a tile and the marks in it grow with it; for arcs, the gap between them). Without it, ${SPACING.initial}. Not for solid or gradient patterns`,
    ),
  corner: z
    .enum(CORNERS)
    .optional()
    .describe(
      "The corner the pattern starts from (the center of arcs, where tiles line up from). Without it, bottom-right. Not for solid or gradient patterns",
    ),
  from: PointSchema.optional().describe(
    "Where a gradient's color starts, as a fraction of the frame (before it, the color stays full). Without it, the bottom-right corner. Only for gradient patterns",
  ),
  to: PointSchema.optional().describe(
    "Where a gradient has faded out, as a fraction of the frame (beyond it, nothing is drawn). Without it, the top-left corner. Only for gradient patterns",
  ),
  ...FRAME,
})

// 模様: 枠の中を、選んだ模様で埋める。字は持たない。線と塗りだけを描き、模様の間は透ける
export const PATTERN_SHAPE = kit.defineShape({
  id: "slide-pattern",
  kind: "shape",
  version: 2,
  title: "Pattern",
  capabilities: DRAWING_CAPABILITIES,
  toolbox: true,
  props: PatternProps,
  tokens: [SLIDE_PATTERN_INK],
  [BEHIND]: true,
  size: { w: 240, h: 160 },
  min: MIN,
  minimap: (_, r): MinimapMark[] => [{ kind: "rect", x: r.x, y: r.y, w: r.w, h: r.h }],
})

// 矢印: 枠は矢印全体（幅＝長さ、高さ＝矢じりの幅）。長さを書かずに置けば字に合わせる。線とはつながらない
export const BLOCK_ARROW = kit.defineShape({
  id: "slide-block-arrow",
  kind: "shape",
  version: 1,
  title: "Block arrow",
  capabilities: DRAWING_CAPABILITIES,
  toolbox: true,
  props: BlockArrowProps,
  tokens: [],
  size: BLOCK_ARROW_SIZE,
  min: { w: MIN_SIZE * 3, h: MIN_SIZE * 2 },
  sizeOf: item => {
    const h = item.h ?? BLOCK_ARROW_SIZE.h
    return { w: item.w ?? arrowFitLength(item.props.text, h, item.props.heads), h }
  },
  truncatedOf: (item, size) =>
    arrowTextCut(item.props.text, size, item.props.heads)
      ? { parts: ["text"], w: arrowFitLength(item.props.text, size.h, item.props.heads) }
      : NOT_TRUNCATED,
  minimap: (item, r): MinimapMark[] => [outlineMinimapMark(arrowOutline(r, item.props.heads), r)],
  labelOf: item => item.props.text,
  search: {
    piecesOf: item => [{ piece: "text", text: item.props.text, marks: "rich-heads" as const }],
    props: ["text"],
  },
})

export const SLIDE_ITEMS = [
  TEXT_FRAME,
  CALLOUT,
  FREE_LINE,
  STRAIGHT_LINE,
  ELLIPSE,
  RECTANGLE,
  BLOCK_ARROW,
  PATTERN_SHAPE,
] as const

// 線の点と項目の変換の表: 直線は両端（from・to）、自由な線はすべての点（points）。線でないアイテムは行が無い
interface LinePointRule {
  of(props: Readonly<Record<string, unknown>>): readonly FractionPoint[]
  props(points: readonly FractionPoint[]): Record<string, unknown>
}
const LINE_POINT_RULES: Readonly<Record<string, LinePointRule>> = {
  [FREE_LINE.id]: {
    of: props => (props.points as FractionPoint[] | undefined) ?? [],
    props: points => ({ points }),
  },
  [STRAIGHT_LINE.id]: {
    of: props => [
      (props.from as FractionPoint | undefined) ?? LINE_FROM,
      (props.to as FractionPoint | undefined) ?? LINE_TO,
    ],
    props: points => ({ from: points[0], to: points[1] }),
  },
}

// 吹き出しの尾の先（書いていなければ既定）
const tailOf = (props: Readonly<Record<string, unknown>>): FractionPoint =>
  (props.tail as FractionPoint | undefined) ?? CALLOUT_TAIL

// 枠を字に寄せて書くアイテム（文字枠と吹き出し）の表。置いてすぐ字を打ち、ダブルクリックで書き換え、角のつまみで字の大きさも変わる。
// look は字の置き方、tail は書き換えている間も描く尾の先（吹き出し）、title は書き換えの入力Form の名前
export interface TextItemRule {
  look(props: Readonly<Record<string, unknown>>): TextLook
  tail?(props: Readonly<Record<string, unknown>>): FractionPoint
  title: "Text frame" | "Callout"
}
const TEXT_ITEM_RULES: Readonly<Record<string, TextItemRule>> = {
  [TEXT_FRAME.id]: { look: props => props as TextLook, title: "Text frame" },
  [CALLOUT.id]: {
    look: props => calloutLook(props as z.output<typeof CalloutProps>),
    tail: tailOf,
    title: "Callout",
  },
}
export const NOT_TEXT_ITEM = "not-text-item"
export const textItemRuleOf = (kind: string): TextItemRule | typeof NOT_TEXT_ITEM =>
  TEXT_ITEM_RULES[kind] ?? NOT_TEXT_ITEM

// 胴の中に 1 行の字を書くアイテム（矢印）の表。置いてすぐ字を打ち、ダブルクリックで書き換える。枠は字で変わらず、字の大きさは枠の大きさで決まる。
// area は項目 props と大きさ size の枠の中の字の置き場、fontSize は字の大きさ、title は書き換えの入力Form の名前
export interface OneLineTextRule {
  area(props: Readonly<Record<string, unknown>>, size: Size): Rect
  fontSize(size: Size): number
  title: "Block arrow"
}
const ONE_LINE_TEXT_RULES: Readonly<Record<string, OneLineTextRule>> = {
  [BLOCK_ARROW.id]: {
    area: (props, size) => arrowTextArea(size, (props as z.output<typeof BlockArrowProps>).heads),
    fontSize: size => arrowFontSize(size.h),
    title: "Block arrow",
  },
}
export const oneLineTextRuleOf = (kind: string): OneLineTextRule | typeof NOT_TEXT_ITEM =>
  ONE_LINE_TEXT_RULES[kind] ?? NOT_TEXT_ITEM

// 字を書くアイテム: 置いてすぐ字を打ち、ダブルクリックで書き換え、空の字で置く
export const writesText = (kind: string): boolean => kind in TEXT_ITEM_RULES || kind in ONE_LINE_TEXT_RULES
// 角のつまみで、枠と一緒に字の大きさも変わるアイテム（文字枠・吹き出し）
export const scalesText = (kind: string): boolean => kind in TEXT_ITEM_RULES

// つまみの点 index を紙の上の点 to へ動かしたときの、枠・角度と枠の中の割合の点（min は枠の幅・高さの下限）
export type Reframe = (
  frame: PaperFrame,
  points: readonly FractionPoint[],
  index: number,
  to: { x: number; y: number },
  min: number,
) => PaperFrame & { points: FractionPoint[] }
// 枠はそのままで、点だけを動かす（吹き出しの尾の先）
export const KEEP_FRAME: Reframe = (frame, points, index, to) => ({
  ...frame,
  points: points.map((p, i) => (i === index ? fractionIn(frame.rect, frame.rotation, to) : p)),
})
// 枠を点に合わせ直し、角度を外す（線。紙の上の見た目は変わらない）
const FIT_POINTS: Reframe = (frame, points, index, to, min) => ({
  ...movedPoint(frame.rect, frame.rotation, points, index, to, min),
  rotation: 0,
})

// 枠の左右の辺の真ん中の 2 点（根元と先）
export const AXIS_ENDS: readonly FractionPoint[] = [
  { x: 0, y: 0.5 },
  { x: 1, y: 0.5 },
]
// 紙の上の 2 点（根元 from・先 to）を左右の辺の真ん中に置く、高さ h の枠と角度（0〜360 度）。幅は 2 点の間の長さで、min で止める（止めたら fixed の端を留める）
function frameAlong(
  from: { x: number; y: number },
  to: { x: number; y: number },
  h: number,
  min: number,
  fixed: "from" | "to" = "from",
): PaperFrame {
  const angle = Math.atan2(to.y - from.y, to.x - from.x)
  const length = Math.max(Math.hypot(to.x - from.x, to.y - from.y), min)
  // 留めた端から、長さの半分だけ向きに沿って進んだ（先を留めたなら戻った）所が真ん中
  const kept = fixed === "from" ? from : to
  const sign = fixed === "from" ? 1 : -1
  const center = {
    x: kept.x + (sign * Math.cos(angle) * length) / 2,
    y: kept.y + (sign * Math.sin(angle) * length) / 2,
  }
  const degrees = Math.round((((angle * 180) / Math.PI + 360) % 360) * 100) / 100
  return {
    rect: { x: center.x - length / 2, y: center.y - h / 2, w: length, h },
    rotation: degrees === 360 ? 0 : degrees,
  }
}
// 根元か先を動かすと、もう一方の端を紙に留めて、2 点を結ぶ向きに枠を回し、幅を 2 点の間の長さにする（高さはそのまま。幅は min で止める）
export const ALONG_AXIS: Reframe = (frame, _points, index, to, min) => {
  const [base, tip] = pointsOnPaper(frame.rect, frame.rotation, AXIS_ENDS)
  const moved =
    index === 0
      ? frameAlong(to, tip ?? to, frame.rect.h, min, "to")
      : frameAlong(base ?? to, to, frame.rect.h, min, "from")
  return { ...moved, points: [...AXIS_ENDS] }
}

// 根元から先へ引いて置くアイテム（矢印）の、押しただけで置く大きさ（右向き）。引いて置けば、引いた 2 点を根元と先にし、高さはこの大きさ
const PLACED_ALONG: Readonly<Record<string, Size>> = {
  [BLOCK_ARROW.id]: BLOCK_ARROW_SIZE,
}
export const NOT_PLACED_ALONG = "not-placed-along"
// kind を、紙の上の点 from から to へ引いて置く枠と角度（moved でなければ from を左上に右向き）。引いて置くアイテムでなければ NOT_PLACED_ALONG
export function placedAlong(
  kind: string,
  from: { x: number; y: number },
  to: { x: number; y: number },
  moved: boolean,
  min: number,
): PaperFrame | typeof NOT_PLACED_ALONG {
  const size = PLACED_ALONG[kind]
  if (!size) return NOT_PLACED_ALONG
  if (!moved) return { rect: { x: from.x, y: from.y, w: size.w, h: size.h }, rotation: 0 }
  return frameAlong(from, to, size.h, min)
}

// 選んだときにつまみを出す項目の点（枠の中の割合）の表。moved は動かした点の項目、reframe は点を動かしたときの枠の出し直し
// of と moved は、選んだ形（項目・枠の大きさ・機能台帳）を受ける（つまみの点とその意味が、枠の大きさや、項目の値の定義で決まる形のため）
export interface HandleSubject {
  props: Readonly<Record<string, unknown>>
  size: Size
  catalog: CoreCatalog
}
interface HandlePointRule {
  of(on: HandleSubject): readonly FractionPoint[]
  moved(points: readonly FractionPoint[], on: HandleSubject): Record<string, unknown>
  reframe: Reframe
}
const lineHandles = (kind: string): HandlePointRule => ({
  of: ({ props }) => linePointsOf(kind, props),
  moved: points => movedLineProps(kind, points),
  reframe: FIT_POINTS,
})
// 枠の中の点に収める（グラデーションの始まりと終わり）
const inFrame = (p: FractionPoint): FractionPoint => ({
  x: Math.round(Math.min(Math.max(p.x, 0), 1) * 1000) / 1000,
  y: Math.round(Math.min(Math.max(p.y, 0), 1) * 1000) / 1000,
})
// 尾の先を範囲 range に収める
const keepTail = (n: number, range: { min: number; max: number }) =>
  Math.round(Math.min(Math.max(n, range.min), range.max) * 1000) / 1000
const HANDLE_POINT_RULES: Readonly<Record<string, HandlePointRule>> = {
  [FREE_LINE.id]: lineHandles(FREE_LINE.id),
  [STRAIGHT_LINE.id]: lineHandles(STRAIGHT_LINE.id),
  [CALLOUT.id]: {
    of: ({ props }) => [tailOf(props)],
    moved: ([tip = CALLOUT_TAIL]) => ({ tail: { x: keepTail(tip.x, HANDLE_RANGE), y: keepTail(tip.y, HANDLE_RANGE) } }),
    reframe: KEEP_FRAME,
  },
  // 模様: グラデーションは始まりと終わり（枠の中だけを動く）、タイルと円弧は間隔のつまみ（pattern.ts の spacingHandleOf）。枠は変えない
  [PATTERN_SHAPE.id]: {
    of: ({ props, size, catalog }) => {
      const data = patternDataOf(catalog, typeof props.pattern === "string" ? props.pattern : undefined)
      if (data === undefined) return []
      if (patternFieldApplies(data, "ends")) return gradientEndsOf(props)
      const at = spacingHandleOf(data, cornerOf(props), spacingOf(props), size)
      return at === undefined ? [] : [at]
    },
    moved: (points, { props, size, catalog }) => {
      const data = patternDataOf(catalog, typeof props.pattern === "string" ? props.pattern : undefined)
      if (data === undefined) return {}
      if (patternFieldApplies(data, "ends")) {
        const [from = GRADIENT_FROM, to = GRADIENT_TO] = points
        return { from: inFrame(from), to: inFrame(to) }
      }
      const [to] = points
      if (to === undefined || !patternFieldApplies(data, "spacing")) return {}
      const spacing = spacingMovedTo(data, cornerOf(props), spacingOf(props), size, to)
      return { spacing: spacing === SPACING.initial ? null : spacing }
    },
    reframe: KEEP_FRAME,
  },
  // 矢印の根元と先: 動かすと、枠を回して伸ばす（項目は変えない）
  [BLOCK_ARROW.id]: { of: () => AXIS_ENDS, moved: () => ({}), reframe: ALONG_AXIS },
}
export function handlePointsOf(
  kind: string,
  on: HandleSubject,
): { points: readonly FractionPoint[]; reframe: Reframe } {
  const rule = HANDLE_POINT_RULES[kind]
  return rule ? { points: rule.of(on), reframe: rule.reframe } : { points: [], reframe: KEEP_FRAME }
}
export const movedHandleProps = (
  kind: string,
  points: readonly FractionPoint[],
  on: HandleSubject,
): Record<string, unknown> => HANDLE_POINT_RULES[kind]?.moved(points, on) ?? {}

// 紙の上の枠（左上・大きさ）と角度
export interface PaperFrame {
  rect: Rect
  rotation: number
}
// 枠が変わったとき（動かす・大きさを変える・回す・字で大きさが変わる）に、同じ書き込みで直す項目の表（before・after は変わる前と後の項目）。
// 吹き出しは、尾の先を紙に固定しているとき、先の紙の上の点を残す（つまみの範囲を越えてもよい。同じ書き込みで先を書いたときは、書いたまま）
type FrameFollowRule = (
  before: Readonly<Record<string, unknown>>,
  after: Readonly<Record<string, unknown>>,
  from: PaperFrame,
  to: PaperFrame,
) => Record<string, unknown> | null
const FRAME_FOLLOW_RULES: Readonly<Record<string, FrameFollowRule>> = {
  [CALLOUT.id]: (before, after, from, to) => {
    if (after.tailFixed !== true) return null
    const tail = tailOf(before)
    if (tail.x !== tailOf(after).x || tail.y !== tailOf(after).y) return null
    const [onPaper] = pointsOnPaper(from.rect, from.rotation, [tail])
    if (!onPaper) return null
    const tip = fractionIn(to.rect, to.rotation, onPaper)
    return { tail: { x: keepTail(tip.x, TAIL_RANGE), y: keepTail(tip.y, TAIL_RANGE) } }
  },
}
export const followsFrame = (kind: string): boolean => kind in FRAME_FOLLOW_RULES
// 枠が from から to に変わり、項目が before から after に変わった kind の項目（直す物が無ければ after をそのまま返す）
export function propsOnFrameChange(
  kind: string,
  before: Readonly<Record<string, unknown>>,
  after: Readonly<Record<string, unknown>>,
  from: PaperFrame,
  to: PaperFrame,
): Readonly<Record<string, unknown>> {
  const rule = FRAME_FOLLOW_RULES[kind]
  if (!rule || sameFrame(from, to)) return after
  const changed = rule(before, after, from, to)
  return changed ? { ...after, ...changed } : after
}
const sameFrame = (a: PaperFrame, b: PaperFrame) =>
  a.rotation === b.rotation &&
  a.rect.x === b.rect.x &&
  a.rect.y === b.rect.y &&
  a.rect.w === b.rect.w &&
  a.rect.h === b.rect.h

// 選んだときの出し方の表: grips は枠のつまみ（frame: 8 つ・height: 上下の辺だけで、真ん中の線を留めて両側に広げる・none: 出さずに点で形を変える）、
// angle はバーの角度（number: 数字で入れる・level: 水平に戻す）、turnGrip は回すつまみを出すか（回せる物だけ）、
// squarable は Ctrl（Mac は Command）で、置くときと角のつまみを引くときに縦横をそろえる（正円・正方形）。行の無い種類は、枠のつまみ 8 つ・「水平に戻す」・回すつまみ
export interface SelectionRule {
  grips: "frame" | "height" | "none"
  angle: "number" | "level"
  turnGrip: boolean
  squarable: boolean
}
const FRAME_SELECTION: SelectionRule = { grips: "frame", angle: "level", turnGrip: true, squarable: false }
const LINE_SELECTION: SelectionRule = { grips: "none", angle: "number", turnGrip: true, squarable: false }
// 矢印は根元と先で回すので、回すつまみは出さない
const ARROW_SELECTION: SelectionRule = { grips: "height", angle: "number", turnGrip: false, squarable: false }
const SQUARABLE_SELECTION: SelectionRule = { ...FRAME_SELECTION, squarable: true }
const SELECTION_RULES: Readonly<Record<string, SelectionRule>> = {
  [FREE_LINE.id]: LINE_SELECTION,
  [STRAIGHT_LINE.id]: LINE_SELECTION,
  [ELLIPSE.id]: SQUARABLE_SELECTION,
  [RECTANGLE.id]: SQUARABLE_SELECTION,
  [BLOCK_ARROW.id]: ARROW_SELECTION,
}
export const selectionRuleOf = (kind: string): SelectionRule => SELECTION_RULES[kind] ?? FRAME_SELECTION
export const squarable = (kind: string): boolean => selectionRuleOf(kind).squarable
