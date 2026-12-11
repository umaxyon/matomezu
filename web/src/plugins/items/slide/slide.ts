// 描画シェイプ（SLIDE_ITEMS）。ページの items に置くアイテム（箱や線）とは別の物。
// 置き場はページの slide（ページのタイプが選ぶ）で、押し合わず、線もつながず、紙をはみ出てもよい（紙は表示の範囲）。
// slide に置ける形は、ほかのプラグインの形も、ケイパビリティ ON_SLIDE を宣言する（タイプの slide.allowed に書けるのは、宣言した形だけ。check.ts）。回せる形は ROTATES も宣言する（角度 rotation を項目に持つ）
// 線の点は、枠（幅と高さ）の中の割合（0 から 1）で持つ。枠を拡大すれば線も一緒に拡大する。
// 角度（rotation）は、描画シェイプのどれもが持つ
import { z } from "zod"
import type { Rect, ShapeData, Size } from "../../../plugin-api"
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
import {
  ALONG_AXIS,
  AXIS_ENDS,
  FRAME_SELECTION,
  type FrameFollowRule,
  type HandlePointRule,
  KEEP_FRAME,
  type LinePointRule,
  lineHandles,
  type SelectionRule,
  type StyleField,
} from "./item-rules"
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
import { fractionIn, pointsOnPaper } from "./rect"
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

// 描画シェイプのふるまい（item-rules.ts。各定義に書く）
// 自由な線はすべての点（points）、直線は両端（from・to）
const FREE_LINE_POINTS: LinePointRule = {
  of: props => (props.points as FractionPoint[] | undefined) ?? [],
  props: points => ({ points }),
  drawn: "free",
}
export const STRAIGHT_LINE_POINTS: LinePointRule = {
  of: props => [
    (props.from as FractionPoint | undefined) ?? LINE_FROM,
    (props.to as FractionPoint | undefined) ?? LINE_TO,
  ],
  props: points => ({ from: points[0], to: points[1] }),
  drawn: "ends",
}

// 吹き出しの尾の先（書いていなければ既定）
const tailOf = (props: Readonly<Record<string, unknown>>): FractionPoint =>
  (props.tail as FractionPoint | undefined) ?? CALLOUT_TAIL
const inFrame = (p: FractionPoint): FractionPoint => ({
  x: Math.round(Math.min(Math.max(p.x, 0), 1) * 1000) / 1000,
  y: Math.round(Math.min(Math.max(p.y, 0), 1) * 1000) / 1000,
})
const keepTail = (n: number, range: { min: number; max: number }) =>
  Math.round(Math.min(Math.max(n, range.min), range.max) * 1000) / 1000

// 吹き出しの尾のつまみ: 尾の先を動かし、枠はそのまま
const CALLOUT_HANDLES: HandlePointRule = {
  of: ({ props }) => [tailOf(props)],
  moved: ([tip = CALLOUT_TAIL]) => ({ tail: { x: keepTail(tip.x, HANDLE_RANGE), y: keepTail(tip.y, HANDLE_RANGE) } }),
  reframe: KEEP_FRAME,
}
// 尾を留めた吹き出し（tailFixed）は、枠が変わっても尾の先を紙の上の同じ所に残す（尾を一緒に動かしたときは直さない）
const CALLOUT_FRAME_FOLLOW: FrameFollowRule = (before, after, from, to) => {
  if (after.tailFixed !== true) return null
  const tail = tailOf(before)
  if (tail.x !== tailOf(after).x || tail.y !== tailOf(after).y) return null
  const [onPaper] = pointsOnPaper(from.rect, from.rotation, [tail])
  if (!onPaper) return null
  const tip = fractionIn(to.rect, to.rotation, onPaper)
  return { tail: { x: keepTail(tip.x, TAIL_RANGE), y: keepTail(tip.y, TAIL_RANGE) } }
}

// 模様のつまみ: グラデーションは始まりと終わりの 2 点、間隔を持つ模様は間隔の点（知らない模様・どちらも効かない模様は無し）
const PATTERN_HANDLES: HandlePointRule = {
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
}

const LINE_SELECTION: SelectionRule = { grips: "none", angle: "number", turnGrip: true, squarable: false }
const SQUARABLE_SELECTION: SelectionRule = { ...FRAME_SELECTION, squarable: true }
// 楕円と長方形の見た目の入力Form
const FIGURE_FIELDS: readonly StyleField[] = ["fill", "outline", "outline-width"]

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
  [kit.name("text")]: { look: props => props as TextLook, title: "Text frame" },
  [kit.name("style-fields")]: ["text-color", "box-fill", "box-outline", "box-outline-width", "box-form"], // 箱は項目 box の中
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
  [kit.name("text")]: {
    look: props => calloutLook(props as z.output<typeof CalloutProps>),
    tail: tailOf,
    title: "Callout",
  },
  [kit.name("handles")]: CALLOUT_HANDLES,
  [kit.name("frame-follow")]: CALLOUT_FRAME_FOLLOW,
  [kit.name("style-fields")]: ["text-color", "fill", "outline", "outline-width", "form", "tail-fixed"], // 本体の外形の既定は角丸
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
  [kit.name("line")]: FREE_LINE_POINTS,
  [kit.name("handles")]: lineHandles(FREE_LINE_POINTS),
  [kit.name("selection")]: LINE_SELECTION,
  [kit.name("style-fields")]: ["color", "width", "dashed"],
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
  [kit.name("line")]: STRAIGHT_LINE_POINTS,
  [kit.name("handles")]: lineHandles(STRAIGHT_LINE_POINTS),
  [kit.name("selection")]: LINE_SELECTION,
  [kit.name("style-fields")]: ["color", "width", "dashed", "arrow"],
  minimap: (item, r): MinimapMark[] => [
    { kind: "polyline", points: STRAIGHT_LINE_POINTS.of(item.props).map(p => inRect(p, r)) },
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
  [kit.name("selection")]: SQUARABLE_SELECTION,
  [kit.name("style-fields")]: FIGURE_FIELDS,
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
  [kit.name("selection")]: SQUARABLE_SELECTION,
  [kit.name("style-fields")]: FIGURE_FIELDS,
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
  [kit.name("handles")]: PATTERN_HANDLES,
  [kit.name("style-fields")]: ["pattern", "color", "corner"], // 起点の隅は、その模様に効くときだけ出す（StyleFields の fieldShown）
  [kit.name("ink")]: SLIDE_PATTERN_INK,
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
  [kit.name("one-line-text")]: {
    area: (props, size) => arrowTextArea(size, (props as z.output<typeof BlockArrowProps>).heads),
    fontSize: size => arrowFontSize(size.h),
    title: "Block arrow",
  },
  [kit.name("placed-along")]: BLOCK_ARROW_SIZE,
  [kit.name("handles")]: { of: () => AXIS_ENDS, moved: () => ({}), reframe: ALONG_AXIS },
  [kit.name("selection")]: { grips: "height", angle: "number", turnGrip: false, squarable: false },
  [kit.name("style-fields")]: ["text-color", "fill", "outline", "outline-width", "arrow-heads"], // 色は吹き出しの本体と同じ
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
