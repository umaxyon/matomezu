// 描画シェイプの項目の形（zod）と、項目から読む値: どのアイテムも持つ枠と角度・線・塗りと枠・文字枠の箱・各形の項目・模様の起点の隅と間隔とグラデーションの端。定義は slide.ts

import { z } from "zod"
import type { Size } from "../../../plugin-api"
import { bodyText, ColorSchema, enumRef, OUTLINE_RULES, type Outline, type OutlineForm } from "../../base"
import { ARROW_HEADS } from "./block-arrow"
import { MAX_CURVE_POINTS } from "./curve"
import { CORNERS, type Corner, PATTERN, PATTERN_DOTS, SPACING } from "./pattern"
import {
  DEFAULT_STROKE_WIDTH,
  MAX_BOX_PAD,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  NO_OUTLINE,
  type TextLook,
  textBoxPad,
} from "./text-fit"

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

// 字のまわりの余白と角丸の丸み（文字枠の箱と吹き出し）。角のつまみで字を拡大すると、引く前の大きさがここに入る（textGripped）。
// 文字枠の箱を外しても残り、箱を付け直すと同じ余白に戻る（SLIDE_SET_BOX）
const BoxPad = z
  .number()
  .min(0)
  .max(MAX_BOX_PAD)
  .optional()
  .describe("Margin around the text and radius of rounded corners, in pixels. Without it, half the text size")

// 文字枠の箱: 字の周りの外形・塗り・枠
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
  ...(props.pad === undefined ? {} : { pad: props.pad }),
})

export const ALIGNS = ["left", "center", "right"] as const
export type Align = (typeof ALIGNS)[number]
export const VALIGNS = ["top", "middle", "bottom"] as const
export type VAlign = (typeof VALIGNS)[number]
export const alignOf = (align: unknown): Align => (align === "center" || align === "right" ? align : "left")
export const vAlignOf = (vAlign: unknown): VAlign => (vAlign === "middle" || vAlign === "bottom" ? vAlign : "top")

export const TextFrameProps = z.strictObject({
  text: bodyText(),
  fontSize: z.number().min(MIN_FONT_SIZE).max(MAX_FONT_SIZE).optional().describe("Text size in pixels. Without it, 24"),
  align: z.enum(ALIGNS).optional().describe("Without it, left"),
  vAlign: z.enum(VALIGNS).optional().describe("Without it, top"),
  color: ColorSchema.optional().describe("Text color. Without it, the text color of the theme"),
  box: TextBoxSchema.optional().describe(
    "A box drawn around the text, with a margin (pad, used only with a box) inside the frame. Without it, no box. To change one of its fields, send the whole box",
  ),
  pad: BoxPad,
  ...FRAME,
})

// 吹き出しの尾の先（本体の枠に対する割合。枠の外も書ける）の既定: 本体の左下の少し外
export const CALLOUT_TAIL = { x: 0.15, y: 1.6 } as const
// 尾の先を書ける範囲（割合）。つまみで引くときは HANDLE_RANGE で止め、尾を固定して本体が動いたときは紙の点に残すので、項目は広く受ける
export const HANDLE_RANGE = { min: -2, max: 3 } as const
export const TAIL_RANGE = { min: -1000, max: 1000 } as const

export const CalloutProps = z.strictObject({
  text: bodyText(),
  fontSize: z.number().min(MIN_FONT_SIZE).max(MAX_FONT_SIZE).optional().describe("Text size in pixels. Without it, 24"),
  align: z.enum(ALIGNS).optional().describe("Without it, left"),
  vAlign: z.enum(VALIGNS).optional().describe("Without it, top"),
  color: ColorSchema.optional().describe("Text color. Without it, the text color of the theme"),
  form: z.enum(TEXT_BOX_FORMS).optional().describe("The body's outline. Without it, rounded"),
  pad: BoxPad,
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

// Curve grips may lie outside the frame
const CurveCoord = z.number().min(-100).max(100)
const CurveGripSchema = z.strictObject({ x: CurveCoord, y: CurveCoord })
const CurvePointSchema = z.strictObject({
  x: CurveCoord.describe("The point, as a fraction of the frame"),
  y: CurveCoord,
  kind: z
    .enum(["corner", "smooth"])
    .describe("A corner keeps its grips independent; a smooth point moves the opposite grip with the one dragged"),
  in: CurveGripSchema.optional().describe("The curve grip toward the previous point"),
  out: CurveGripSchema.optional().describe("The curve grip toward the next point"),
})

export const CurveProps = z.strictObject({
  points: z
    .array(CurvePointSchema)
    .min(2)
    .max(MAX_CURVE_POINTS)
    .describe("The curve's points in order, as fractions of the frame, each with optional curve grips"),
  join: z.enum(["open", "closed"]).optional().describe("Whether the curve is open or closed. Without it, open"),
  fill: ColorSchema.optional().describe("Fill color of a closed curve. Without it, no fill. An open curve has no fill"),
  endHead: z
    .enum(["none", "arrow"])
    .optional()
    .describe("A head at the end of an open curve. Without it, none. A closed curve has no head"),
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
