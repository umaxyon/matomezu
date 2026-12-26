// 描画シェイプ（SLIDE_ITEMS）。ページの items に置くアイテム（箱や線）とは別の物。
// 置き場はページの slide（ページのタイプが選ぶ）で、押し合わず、線もつながず、紙をはみ出てもよい（紙は表示の範囲）。
// slide に置ける形は、ほかのプラグインの形も、ケイパビリティ ON_SLIDE を宣言する（タイプの slide.allowed に書けるのは、宣言した形だけ。check.ts）。回せる形は ROTATES も宣言する（角度 rotation を項目に持つ）
// 線の点は、枠（幅と高さ）の中の割合（0 から 1）で持つ。枠を拡大すれば線も一緒に拡大する。
// 角度（rotation）は、描画シェイプのどれもが持つ
import type { z } from "zod"
import type { Rect, ShapeData, Size } from "../../../plugin-api"
import { type MinimapMark, NOT_TRUNCATED, outlineMinimapMark } from "../../base"
import {
  arrowFitLength,
  arrowFontSize,
  arrowOutline,
  arrowTextArea,
  arrowTextCut,
  BLOCK_ARROW_SIZE,
} from "./block-arrow"
import { curveJoinOf, curveMinimapPoints, curvePointsOf, fittedCurve, settledCurveProps } from "./curve"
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
import { turnedMarks } from "./minimap"
import { patternDataOf, patternFieldApplies, SPACING, spacingHandleOf, spacingMovedTo } from "./pattern"
import {
  BlockArrowProps,
  CALLOUT_TAIL,
  CalloutProps,
  CurveProps,
  calloutLook,
  cornerOf,
  FigureProps,
  type FractionPoint,
  FreeLineProps,
  GRADIENT_FROM,
  GRADIENT_TO,
  gradientEndsOf,
  HANDLE_RANGE,
  PatternProps,
  StraightLineProps,
  spacingOf,
  TAIL_RANGE,
  TextFrameProps,
  textBoxOutline,
} from "./props"
import { fractionIn, pointsOnPaper } from "./rect"
import {
  DEFAULT_FONT_SIZE,
  EMPTY_TEXT_WIDTH,
  TEXT_LINE_HEIGHT,
  type TextLook,
  textFitSize,
  textFrameLines,
} from "./text-fit"

// 置くと最背面に入る形の印（拡張ポイントに書き足した、自分の名前）
export const BEHIND = kit.name("behind")

// slide に置ける形・slide の上で回せる形・slide で中身ごと拡大して描ける形のケイパビリティ
export const ON_SLIDE = kit.name("on-slide")
export const ROTATES = kit.name("rotates")
const DRAWING_CAPABILITIES = [ON_SLIDE, ROTATES] as const

declare module "../../../core/catalog" {
  interface CapabilityTable {
    "@matomezu/slide:on-slide": true // 形だけの並び（ページの slide）に置ける
    "@matomezu/slide:rotates": true // slide の上で回せる（項目に角度 rotation を持つ）
    "@matomezu/slide:scales": true // slide で中身ごと拡大して描ける（タイプが slide.scaled に印で選ぶ）
  }
  interface ShapeItemExtras<D extends ShapeData = ShapeData> {
    // 置くと最背面に入る形（模様など）。置くアクション slide-place が読む（写しを貼るときも slide-place を通る）
    "@matomezu/slide:behind"?: true
  }
}

// 線・文字・枠の色の「なし」（テーマの文字の色）。描くときも、色を選ぶ見本の「なし」も、これを使う。プラグインのテーマキー
export const SLIDE_INK = { id: kit.name("slide-ink"), fallback: "text" } as const
// 模様の既定の色（淡いテーマの色。上に重ねた字を邪魔しない）
export const SLIDE_PATTERN_INK = {
  id: kit.name("slide-pattern"),
  value: { light: "#c5d3ea", dark: "#34425a" },
} as const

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
function textItemParts<P extends { text: string; rotation?: number | undefined }>(look: (props: P) => TextLook) {
  return {
    sizeOf: (item: { w?: number; h?: number; props: P }): Size =>
      item.w !== undefined && item.h !== undefined
        ? { w: item.w, h: item.h }
        : textFitSize(item.props.text, look(item.props), item.w ?? null),
    truncatedOf: (item: { props: P }, size: Size) => {
      const need = textFitSize(item.props.text, look(item.props), size.w).h
      return need > size.h + 1 ? { parts: ["text"], h: need } : NOT_TRUNCATED
    },
    // AI に見せる語の途中の折り返しが見る、描いた行
    shownLinesOf: (item: { props: P }, size: Size) => [
      { part: "text", lines: textFrameLines(item.props.text, look(item.props), size.w) },
    ],
    minimap: (item: { props: P }, r: Rect): MinimapMark[] => {
      const l = look(item.props)
      return l.box ? turnedMarks(item, r, [outlineMinimapMark(textBoxOutline({ ...l, box: l.box }, r), r)]) : []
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
  [kit.name("style-fields")]: [
    "text-color",
    "text-align",
    "text-v-align",
    "box-fill",
    "box-outline",
    "box-outline-width",
    "box-form",
  ], // 箱は項目 box の中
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
  [kit.name("style-fields")]: [
    "text-color",
    "text-align",
    "text-v-align",
    "fill",
    "outline",
    "outline-width",
    "form",
    "tail-fixed",
  ], // 本体の外形の既定は角丸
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
  toolbox: false,
  props: FreeLineProps,
  tokens: [],
  size: { w: 160, h: 80 },
  min: MIN,
  [kit.name("line")]: FREE_LINE_POINTS,
  [kit.name("handles")]: lineHandles(FREE_LINE_POINTS),
  [kit.name("selection")]: LINE_SELECTION,
  [kit.name("style-fields")]: ["color", "width", "dashed"],
  minimap: (item, r): MinimapMark[] =>
    turnedMarks(item, r, [{ kind: "polyline", points: item.props.points.map(p => inRect(p, r)) }]),
})

const CURVE_SELECTION: SelectionRule = { grips: "frame", angle: "number", turnGrip: true, squarable: false }

export const CURVE = kit.defineShape({
  id: "slide-curve",
  kind: "shape",
  version: 1,
  title: "Curve",
  capabilities: DRAWING_CAPABILITIES,
  toolbox: true,
  props: CurveProps,
  tokens: [],
  size: { w: 160, h: 80 },
  min: MIN,
  settle: item => ({ ...item, props: settledCurveProps(item.props) as typeof item.props }),
  [kit.name("selection")]: CURVE_SELECTION,
  [kit.name("style-fields")]: ["color", "width", "dashed", "arrow", "fill", "join"],
  sizeOf: item => {
    if (item.w !== undefined && item.h !== undefined) return { w: item.w, h: item.h }
    const fitted = fittedCurve({ x: 0, y: 0, w: 160, h: 80 }, curvePointsOf(item.props), curveJoinOf(item.props))
    return { w: fitted.rect.w, h: fitted.rect.h }
  },
  minimap: (item, r): MinimapMark[] => {
    const points = curveMinimapPoints(curvePointsOf(item.props), curveJoinOf(item.props), r)
    return points.length > 0 ? turnedMarks(item, r, [{ kind: "polyline", points }]) : []
  },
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
  minimap: (item, r): MinimapMark[] =>
    turnedMarks(item, r, [{ kind: "polyline", points: STRAIGHT_LINE_POINTS.of(item.props).map(p => inRect(p, r)) }]),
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
  minimap: (item, r): MinimapMark[] => turnedMarks(item, r, [{ kind: "ellipse", x: r.x, y: r.y, w: r.w, h: r.h }]),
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
  minimap: (item, r): MinimapMark[] => turnedMarks(item, r, [{ kind: "rect", x: r.x, y: r.y, w: r.w, h: r.h }]),
})

// 模様: 枠の中を、選んだ模様で埋める。字は持たない。線と塗りだけを描き、模様の間は透ける
export const PATTERN_SHAPE = kit.defineShape({
  id: "slide-pattern",
  kind: "shape",
  version: 1,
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
  minimap: (item, r): MinimapMark[] => turnedMarks(item, r, [{ kind: "rect", x: r.x, y: r.y, w: r.w, h: r.h }]),
})

// 矢印: 枠は矢印全体（幅＝長さ、高さ＝矢じりの幅）。長さを書かずに置けば字に合わせる。線とはつながらない
const ARROW_MIN = { w: MIN_SIZE * 3, h: MIN_SIZE * 2 }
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
  min: ARROW_MIN,
  [kit.name("one-line-text")]: {
    area: (props, size) => arrowTextArea(size, (props as z.output<typeof BlockArrowProps>).heads),
    fontSize: size => arrowFontSize(size.h),
    title: "Block arrow",
  },
  [kit.name("placed-along")]: {
    ...BLOCK_ARROW_SIZE,
    // 最初に引くときだけ、既定の縦横比で矢じりの幅を240pxまで広げる
    heightAt: length => Math.max(ARROW_MIN.h, Math.min(240, (length * BLOCK_ARROW_SIZE.h) / BLOCK_ARROW_SIZE.w)),
  },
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
  minimap: (item, r): MinimapMark[] => turnedMarks(item, r, [outlineMinimapMark(arrowOutline(r, item.props.heads), r)]),
  labelOf: item => item.props.text,
  search: {
    piecesOf: item => [{ piece: "text", text: item.props.text, marks: "rich-heads" as const }],
    props: ["text"],
  },
})

// 並びは機能台帳の順になり、スライドと背景のツールボックスに並ぶ順を決める
export const SLIDE_ITEMS = [
  TEXT_FRAME,
  RECTANGLE,
  ELLIPSE,
  STRAIGHT_LINE,
  BLOCK_ARROW,
  CALLOUT,
  PATTERN_SHAPE,
  CURVE,
  FREE_LINE,
] as const
