// 描画シェイプ（SLIDE_ITEMS）。ページの items に置くアイテム（箱や線）とは別の物。
// 置き場はページの slide（ページのタイプが選ぶ）で、押し合わず、線もつながず、紙をはみ出てもよい（紙は表示の範囲）。
// slide に置ける形は、ほかのプラグインの形も、ケイパビリティ ON_SLIDE を宣言する（タイプの slide.allowed に書けるのは、宣言した形だけ。check.ts）。回せる形は ROTATES も宣言する（角度 rotation を項目に持つ）
// 線の点は、枠（幅と高さ）の中の割合（0 から 1）で持つ。枠を拡大すれば線も一緒に拡大する。
// 角度（rotation）は、描画シェイプのどれもが持つ
import { z } from "zod"
import type { Size } from "../../../plugin-api"
import {
  bodyText,
  ColorSchema,
  type MinimapMark,
  NOT_TRUNCATED,
  OUTLINE_RULES,
  type Outline,
  type OutlineForm,
  outlineMinimapMark,
} from "../../base"
import { kit } from "./kit"
import { textFitSize } from "./text-fit"

// slide に置ける形・slide の上で回せる形のケイパビリティ
export const ON_SLIDE = kit.name("on-slide")
export const ROTATES = kit.name("rotates")
const DRAWING_CAPABILITIES = [ON_SLIDE, ROTATES] as const

declare module "../../../core/catalog" {
  interface CapabilityTable {
    "@matomezu/slide:on-slide": true // 形だけの並び（ページの slide）に置ける
    "@matomezu/slide:rotates": true // slide の上で回せる（項目に角度 rotation を持つ）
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

// 文字枠の文字の大きさ（px）の既定
export const DEFAULT_FONT_SIZE = 24

// 線・楕円・長方形の枠の太さ（px）の既定と上限
export const DEFAULT_STROKE_WIDTH = 1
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

// 枠の色が「枠なし」を表す値（未設定は、文字色の枠）
export const NO_OUTLINE = "none"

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

// 文字枠の箱: 字の周りの外形・塗り・枠。余白は外形と字の大きさで決まる（text-fit.ts の textBoxInset）
export const TextBoxSchema = z.strictObject({
  form: z
    .enum(TEXT_BOX_FORMS)
    .optional()
    .describe("The box's outline form: rect, or rounded corners. Without it, rect"),
  ...FIGURE_PAINT,
})
export type TextBox = z.output<typeof TextBoxSchema>

// 文字枠の、字の置き方を決める項目
export interface TextLook {
  fontSize?: number
  box?: TextBox
}

// 箱の余白と角丸の丸み（字の大きさに対する倍率）。角のつまみで文字枠を広げると字の大きさと一緒に広がる
const BOX_PAD = 0.5

// 箱の枠の太さ（枠を描かなければ 0）
export const boxStrokeWidth = (box: TextBox): number =>
  box.stroke === NO_OUTLINE ? 0 : (box.width ?? DEFAULT_STROKE_WIDTH)

// 箱の余白（角丸の丸みも同じ）
export const textBoxPad = (look: TextLook): number => (look.box ? (look.fontSize ?? DEFAULT_FONT_SIZE) * BOX_PAD : 0)

// 字を置く所の、文字枠の端からの空き（箱が無ければ 0。箱は余白と枠の太さ）。描く・書く・寄せる・折り返しを測る所が使う
export const textBoxInset = (look: TextLook): number => (look.box ? textBoxPad(look) + boxStrokeWidth(look.box) : 0)

// 箱の輪郭（大きさ size の文字枠いっぱい）
export const textBoxOutline = (look: TextLook & { box: TextBox }, size: Size): Outline =>
  OUTLINE_RULES[look.box.form ?? "rect"].outline(size, textBoxPad(look))

// 吹き出しの字の置き方: 本体を、外形の既定が角丸の箱として読む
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

// 吹き出しの尻尾の先（本体の枠に対する割合。枠の外も書ける）の既定: 本体の左下の少し外
export const CALLOUT_TAIL = { x: 0.15, y: 1.6 } as const
// 尻尾の先を書ける範囲（割合）
const TAIL_MIN = -2
const TAIL_MAX = 3

export const CalloutProps = z.strictObject({
  text: bodyText(),
  fontSize: z.number().min(1).max(1000).optional().describe("Text size in pixels. Without it, 24"),
  align: z.enum(["left", "center", "right"]).optional().describe("Without it, left"),
  color: ColorSchema.optional().describe("Text color. Without it, the text color of the theme"),
  form: z.enum(TEXT_BOX_FORMS).optional().describe("The body's outline. Without it, rounded"),
  ...FIGURE_PAINT,
  tail: z
    .strictObject({ x: z.number().min(TAIL_MIN).max(TAIL_MAX), y: z.number().min(TAIL_MIN).max(TAIL_MAX) })
    .optional()
    .describe(
      `The tail's tip, as a fraction of the frame (the body); outside the frame, as the tail points out of the body from its nearest side. Inside the frame, no tail. Without it, ${CALLOUT_TAIL.x}, ${CALLOUT_TAIL.y}`,
    ),
  ...FRAME,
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

// 枠の中の点（0 から 1 の割合）
export type FractionPoint = z.output<typeof PointSchema>

// 直線の端の点の既定（枠の左上と右下）
const LINE_FROM: FractionPoint = { x: 0, y: 0 }
const LINE_TO: FractionPoint = { x: 1, y: 1 }

// 線の点: 直線は両端、自由な線はすべての点（線でないアイテムは無し）
export function linePointsOf(kind: string, props: Readonly<Record<string, unknown>>): readonly FractionPoint[] {
  if (kind === FREE_LINE.id) return (props.points as FractionPoint[] | undefined) ?? []
  if (kind === STRAIGHT_LINE.id)
    return [(props.from as FractionPoint | undefined) ?? LINE_FROM, (props.to as FractionPoint | undefined) ?? LINE_TO]
  return []
}

// 線の点を、そのアイテムの項目にする（直線は from・to、自由な線は points）
export function linePropsOf(kind: string, points: readonly FractionPoint[]): Record<string, unknown> {
  return kind === FREE_LINE.id ? { points } : { from: points[0], to: points[1] }
}

// 線の点を動かしたときの項目: 点と、角度を外す（枠を紙の上の点から出し直すため）
export function movedLineProps(kind: string, points: readonly FractionPoint[]): Record<string, unknown> {
  return { ...linePropsOf(kind, points), rotation: null }
}

// 選んだときにつまみを出す、項目の点（枠の中の割合）。reframes なら点を動かすと枠を点に合わせ直し（線）、そうでなければ枠はそのまま（吹き出しの尻尾の先）
export function handlePointsOf(
  kind: string,
  props: Readonly<Record<string, unknown>>,
): { points: readonly FractionPoint[]; reframes: boolean } {
  if (kind === CALLOUT.id)
    return { points: [(props.tail as FractionPoint | undefined) ?? CALLOUT_TAIL], reframes: false }
  return { points: linePointsOf(kind, props), reframes: true }
}

// つまみで動かした点の項目（線は movedLineProps。吹き出しは尻尾の先を、書ける範囲に収めて）
export function movedHandleProps(kind: string, points: readonly FractionPoint[]): Record<string, unknown> {
  if (kind !== CALLOUT.id) return movedLineProps(kind, points)
  const keep = (n: number) => Math.round(Math.min(Math.max(n, TAIL_MIN), TAIL_MAX) * 1000) / 1000
  const tip = points[0] ?? CALLOUT_TAIL
  return { tail: { x: keep(tip.x), y: keep(tip.y) } }
}

// 文字枠の行の高さ（文字の大きさに対する倍率）。文字枠の絵と書き換えの入力、置くときの大きさが同じ値を使う
export const TEXT_LINE_HEIGHT = 1.3
// 文字が空の文字枠の幅（px）: 1 文字より狭く、カーソルが 3 つ並ぶくらい。文字を打つと文字の幅に寄る
export const EMPTY_TEXT_WIDTH = 12
// 押しただけで置く文字枠の大きさ: 高さは文字 1 行分、幅は空の幅
const TEXT_FRAME_SIZE = { w: EMPTY_TEXT_WIDTH, h: Math.ceil(DEFAULT_FONT_SIZE * TEXT_LINE_HEIGHT) } as const

// アイテムの幅・高さの下限（px）
export const MIN_SIZE = 8
const MIN = { w: MIN_SIZE, h: MIN_SIZE } as const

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
  // 大きさを書かずに置いた文字枠は字に寄せる（幅だけ書けば、その幅で折り返した高さ）
  sizeOf: item =>
    item.w !== undefined && item.h !== undefined
      ? { w: item.w, h: item.h }
      : textFitSize(item.props.text, item.props, item.w ?? null),
  // 字が枠の高さに収まらなければ、切れた所（字）と、今の幅で全部を出す高さ
  truncatedOf: (item, size) => {
    const need = textFitSize(item.props.text, item.props, size.w).h
    return need > size.h + 1 ? { parts: ["text"], h: need } : NOT_TRUNCATED
  },
  // ミニマップには箱のある文字枠だけを、箱の外形で描く
  minimap: (item, r): MinimapMark[] =>
    item.props.box ? [outlineMinimapMark(textBoxOutline({ ...item.props, box: item.props.box }, r), r)] : [],
  labelOf: item => item.props.text, // 名前は、書いた文字（文字の装飾を読む。base の labelOf）
  // 文字枠の文字は、書いた文字（文字の装飾を読む。base の検索。base の textOf もこれから作る）
  search: {
    piecesOf: item => [{ piece: "text", text: item.props.text, marks: "rich-heads" as const }],
    props: ["text"],
  },
})

// 吹き出し: 文字枠と同じ字に、外形のある本体と、本体の外へ伸ばす尻尾。アイテムの枠は本体だけ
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
  sizeOf: item =>
    item.w !== undefined && item.h !== undefined
      ? { w: item.w, h: item.h }
      : textFitSize(item.props.text, calloutLook(item.props), item.w ?? null),
  truncatedOf: (item, size) => {
    const need = textFitSize(item.props.text, calloutLook(item.props), size.w).h
    return need > size.h + 1 ? { parts: ["text"], h: need } : NOT_TRUNCATED
  },
  minimap: (item, r): MinimapMark[] => [outlineMinimapMark(textBoxOutline(calloutLook(item.props), r), r)],
  labelOf: item => item.props.text,
  search: {
    piecesOf: item => [{ piece: "text", text: item.props.text, marks: "rich-heads" as const }],
    props: ["text"],
  },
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

export const SLIDE_ITEMS = [TEXT_FRAME, CALLOUT, FREE_LINE, STRAIGHT_LINE, ELLIPSE, RECTANGLE] as const

// 字を書くアイテム（文字枠と吹き出し）。置いてすぐ字を打ち、ダブルクリックで書き換え、角のつまみで字の大きさも変わる
export const TEXT_ITEMS: readonly string[] = [TEXT_FRAME.id, CALLOUT.id]
export const writesText = (kind: string): boolean => TEXT_ITEMS.includes(kind)

// 字の置き方（文字枠は項目のまま、吹き出しは calloutLook）
export function textLookOf(kind: string, props: Readonly<Record<string, unknown>>): TextLook {
  return kind === CALLOUT.id ? calloutLook(props as z.output<typeof CalloutProps>) : (props as TextLook)
}

// 線（自由な線・直線）。線は角度を数字で入れ、ほかは「水平に戻す」
export const isLineKind = (kind: string): boolean => kind === FREE_LINE.id || kind === STRAIGHT_LINE.id
// Ctrl（Mac は Command）で、置くときと角のつまみを引くときに縦横をそろえる種類（正円・正方形）
export const squarable = (kind: string): boolean => kind === ELLIPSE.id || kind === RECTANGLE.id
