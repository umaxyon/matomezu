// 描画シェイプのビュー: 文字枠・吹き出し・自由な線・直線・楕円・長方形。枠いっぱい（size）に描く。角度は見せ方が枠にかけるので、ここでは傾けない。
// 線の点は枠の中の割合なので、枠の大きさを掛けて描く。色は代表色の名前か #rrggbb（base の colorPaint）で、無ければ SLIDE_INK（テーマの文字の色。描く要素のテーマキーの範囲 useTokenScope が要る）

import { type ReactNode, useId } from "react"
import type { z } from "zod"
import type { Point } from "../../../plugin-api"
import type { ItemViewProps } from "../../../plugin-api/ui"
import { colorPaint, themeVar } from "../../base"
import { OneLineText, OutlineShape, RichText } from "../../base/ui"
import { arrowFontSize, arrowOutline, arrowTextArea } from "./block-arrow"
import { calloutTail, tailMaskRegion } from "./callout-tail"
import { curveEndFrom, curveJoinOf, curvePath, curvePointsOf } from "./curve"
import {
  type BlockArrowProps,
  CALLOUT_TAIL,
  type CalloutProps,
  type CurveProps,
  calloutLook,
  type FigurePaint,
  type FigureProps,
  type FreeLineProps,
  type StraightLineProps,
  type TextBox,
  type TextFrameProps,
  textBoxOutline,
} from "./props"
import { SLIDE_INK, STRAIGHT_LINE_POINTS } from "./slide"
import face from "./TextFace.module.css"
import {
  DEFAULT_FONT_SIZE,
  DEFAULT_STROKE_WIDTH,
  NO_OUTLINE,
  TEXT_LINE_HEIGHT,
  type TextLook,
  textBoxInset,
  textBoxPad,
  textDrawnVAlign,
  textFrameLines,
  textLinesHeight,
  textVShift,
} from "./text-fit"

const INK = themeVar(SLIDE_INK.id)
const paint = (color: string | undefined): string => (color === undefined ? INK : colorPaint(color).fill)
const WIDTH = DEFAULT_STROKE_WIDTH

// 文字は base が分けた行で描く（枠の大きさを決めたのと同じ行。ブラウザには折り返させない）。箱があれば、後ろに外形を描き、字は textBoxInset だけ内側に置く
export function TextFrameView({ props, size }: ItemViewProps<z.output<typeof TextFrameProps>>) {
  return (
    <TextLines props={props} look={props} size={size}>
      {props.box && <TextBoxShape look={{ ...props, box: props.box }} size={size} />}
    </TextLines>
  )
}

// 吹き出し: 本体（calloutLook の箱）と尾を後ろに描き、字は文字枠と同じに置く
export function CalloutView({ props, size }: ItemViewProps<z.output<typeof CalloutProps>>) {
  const look = calloutLook(props)
  return (
    <TextLines props={props} look={look} size={size}>
      <TextBoxShape look={look} size={size} tail={props.tail ?? CALLOUT_TAIL} />
    </TextLines>
  )
}

// 字の行（look の textBoxInset だけ内側）と、その後ろに描く物 children
function TextLines({
  props,
  look,
  size,
  children,
}: {
  props: { text: string; color?: string; align?: "left" | "center" | "right"; vAlign?: "top" | "middle" | "bottom" }
  look: TextLook
  size: { w: number; h: number }
  children: ReactNode
}) {
  const fontSize = look.fontSize ?? DEFAULT_FONT_SIZE
  const inset = textBoxInset(look)
  const lines = textFrameLines(props.text, look, size.w)
  const textH = textLinesHeight(lines.length, fontSize)
  const shift = textVShift(size.h, inset, textH, textDrawnVAlign(props.text, look, size, props.vAlign))
  return (
    <div style={{ position: "relative", width: size.w, height: size.h }}>
      {children}
      <div
        className={face.face}
        style={{
          position: "absolute",
          top: inset + shift,
          right: inset,
          bottom: inset,
          left: inset,
          overflow: "hidden",
          whiteSpace: "pre",
          fontSize,
          lineHeight: TEXT_LINE_HEIGHT,
          textAlign: props.align ?? "left",
          color: paint(props.color),
        }}
      >
        {lines.map((line, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 行は折り返した順の並びで、並べ替えない
          <div key={i} style={{ height: fontSize * TEXT_LINE_HEIGHT }}>
            <RichText line={line} />
          </div>
        ))}
      </div>
    </div>
  )
}

// 文字枠の箱・吹き出しの本体の外形（slide.ts の textBoxOutline）。枠は太さの半分だけ内に寄せる。
// tail（枠に対する割合）があれば、本体の外へ尾を描く: 塗りは本体と尾を合わせ、本体の枠は尾の付け根で、尾の枠は本体の中で消す
export function TextBoxShape({
  look,
  size,
  tail,
}: {
  look: TextLook & { box: TextBox }
  size: { w: number; h: number }
  tail?: Point
}) {
  const id = useId()
  const { inset, ...paints } = figurePaint(look.box)
  const inner = { w: Math.max(size.w - inset * 2, 0), h: Math.max(size.h - inset * 2, 0) }
  const body = <OutlineShape outline={textBoxOutline(look, inner)} />
  const pad = textBoxPad(look)
  const tailPoints = !tail
    ? []
    : calloutTail(
        size,
        { x: tail.x * size.w, y: tail.y * size.h },
        look.fontSize ?? DEFAULT_FONT_SIZE,
        pad,
        Math.max(pad, paints.strokeWidth * 2 + 1),
      )
  if (tailPoints.length === 0)
    return (
      <svg width={size.w} height={size.h} style={BACKDROP} aria-hidden="true">
        <g transform={`translate(${inset} ${inset})`} {...paints}>
          {body}
        </g>
      </svg>
    )
  const polygon = tailPoints.map(p => `${p.x},${p.y}`).join(" ")
  const region = tailMaskRegion(size, tailPoints, paints.strokeWidth)
  return (
    <svg width={size.w} height={size.h} style={{ ...BACKDROP, overflow: "visible" }} aria-hidden="true">
      <defs>
        <mask id={`${id}-body`} maskUnits="userSpaceOnUse" {...region}>
          <rect {...region} fill="white" />
          <polygon points={polygon} fill="black" />
        </mask>
        <mask id={`${id}-tail`} maskUnits="userSpaceOnUse" {...region}>
          <rect {...region} fill="white" />
          <g transform={`translate(${inset} ${inset})`} fill="black">
            {body}
          </g>
        </mask>
      </defs>
      <g fill={paints.fill} stroke="none">
        <polygon points={polygon} />
        <g transform={`translate(${inset} ${inset})`}>{body}</g>
      </g>
      <g fill="none" stroke={paints.stroke} strokeWidth={paints.strokeWidth} strokeLinejoin="round">
        <g mask={`url(#${id}-body)`}>
          <g transform={`translate(${inset} ${inset})`}>{body}</g>
        </g>
        <polygon points={polygon} mask={`url(#${id}-tail)`} />
      </g>
    </svg>
  )
}

const BACKDROP = { position: "absolute", inset: 0, display: "block" } as const

function Strokes({
  size,
  points,
  color,
  width,
  dash,
  head,
}: {
  size: { w: number; h: number }
  points: readonly { x: number; y: number }[]
  color: string | undefined
  width: number | undefined
  dash: string | undefined
  head?: boolean
}) {
  const at = points.map(p => `${p.x * size.w},${p.y * size.h}`).join(" ")
  const [a, b] = [points.at(-2), points.at(-1)]
  const arrow =
    head && a && b ? arrowHead(a.x * size.w, a.y * size.h, b.x * size.w, b.y * size.h, (width ?? WIDTH) * 4) : null
  return (
    <svg width={size.w} height={size.h} style={{ overflow: "visible", display: "block" }} aria-hidden="true">
      <polyline
        points={at}
        fill="none"
        stroke={paint(color)}
        strokeWidth={width ?? WIDTH}
        strokeDasharray={dash === "dashed" ? `${(width ?? WIDTH) * 4} ${(width ?? WIDTH) * 3}` : undefined}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {arrow && <polygon points={arrow} fill={paint(color)} />}
    </svg>
  )
}

// 終点 (x2, y2) に付ける三角（長さ len）の頂点
function arrowHead(x1: number, y1: number, x2: number, y2: number, len: number): string | null {
  const angle = Math.atan2(y2 - y1, x2 - x1)
  if (Number.isNaN(angle)) return null
  const side = (turn: number) => `${x2 - len * Math.cos(angle + turn)},${y2 - len * Math.sin(angle + turn)}`
  return `${x2},${y2} ${side(Math.PI / 7)} ${side(-Math.PI / 7)}`
}

export function FreeLineView({ props, size }: ItemViewProps<z.output<typeof FreeLineProps>>) {
  return <Strokes size={size} points={props.points} color={props.color} width={props.width} dash={props.dash} />
}

export function CurveView({ props, size }: ItemViewProps<z.output<typeof CurveProps>>) {
  const points = curvePointsOf(props)
  const join = curveJoinOf(props)
  const d = curvePath(points, join, size)
  const width = props.width ?? WIDTH
  const last = points.at(-1)
  const end = last ? { x: last.x * size.w, y: last.y * size.h } : null
  const before = curveEndFrom(points, size)
  const arrow =
    join === "open" && props.endHead === "arrow" && before && end
      ? arrowHead(before.x, before.y, end.x, end.y, width * 4)
      : null
  return (
    <svg width={size.w} height={size.h} style={{ overflow: "visible", display: "block" }} aria-hidden="true">
      <path d={d} fill={join === "closed" && props.fill !== undefined ? paint(props.fill) : "none"} stroke="none" />
      <path
        d={d}
        fill="none"
        stroke="transparent"
        strokeWidth={Math.max(width, 12)}
        strokeLinecap="round"
        strokeLinejoin="round"
        data-curve-line
      />
      <path
        d={d}
        fill="none"
        stroke={paint(props.color)}
        strokeWidth={width}
        strokeDasharray={props.dash === "dashed" ? `${width * 4} ${width * 3}` : undefined}
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ pointerEvents: "none" }}
      />
      {arrow && <polygon points={arrow} fill={paint(props.color)} />}
    </svg>
  )
}

export function StraightLineView({ props, size }: ItemViewProps<z.output<typeof StraightLineProps>>) {
  const points = STRAIGHT_LINE_POINTS.of(props)
  return (
    <Strokes
      size={size}
      points={points}
      color={props.color}
      width={props.width}
      dash={props.dash}
      head={props.endHead === "arrow"}
    />
  )
}

// 楕円と長方形の塗りと枠。枠は太さの半分だけ内に寄せ、枠いっぱいに収める（inset）
function figurePaint(props: FigurePaint) {
  const width = props.width ?? WIDTH
  return {
    inset: width / 2,
    fill: props.fill === undefined ? "none" : paint(props.fill),
    stroke: width > 0 && props.stroke !== NO_OUTLINE ? paint(props.stroke) : "none",
    strokeWidth: width,
  }
}

function FigureSvg({ size, children }: { size: { w: number; h: number }; children: ReactNode }) {
  return (
    <svg width={size.w} height={size.h} style={{ overflow: "visible", display: "block" }} aria-hidden="true">
      {children}
    </svg>
  )
}

export function EllipseView({ props, size }: ItemViewProps<z.output<typeof FigureProps>>) {
  const { inset, ...look } = figurePaint(props)
  return (
    <FigureSvg size={size}>
      <ellipse
        cx={size.w / 2}
        cy={size.h / 2}
        rx={Math.max(size.w / 2 - inset, 0)}
        ry={Math.max(size.h / 2 - inset, 0)}
        {...look}
      />
    </FigureSvg>
  )
}

export function RectangleView({ props, size }: ItemViewProps<z.output<typeof FigureProps>>) {
  const { inset, ...look } = figurePaint(props)
  return (
    <FigureSvg size={size}>
      <rect
        x={Math.min(inset, size.w / 2)}
        y={Math.min(inset, size.h / 2)}
        width={Math.max(size.w - inset * 2, 0)}
        height={Math.max(size.h - inset * 2, 0)}
        {...look}
      />
    </FigureSvg>
  )
}

// 矢印: 外形を塗りと枠で描き、字は胴の中に 1 行（入らない所は …）
export function BlockArrowView({ props, size }: ItemViewProps<z.output<typeof BlockArrowProps>>) {
  const { inset, ...look } = figurePaint(props)
  const area = arrowTextArea(size, props.heads)
  const fontSize = arrowFontSize(size.h)
  return (
    <>
      <FigureSvg size={size}>
        <g {...look}>
          <OutlineShape outline={arrowOutline(size, props.heads, Math.min(inset, size.h / 4))} />
        </g>
      </FigureSvg>
      <OneLineText
        as="div"
        marks="rich"
        text={props.text}
        className={face.face}
        style={{
          position: "absolute",
          left: area.x,
          top: area.y,
          width: area.w,
          height: area.h,
          lineHeight: `${area.h}px`,
          fontSize,
          textAlign: "center",
          color: paint(props.color),
        }}
      />
    </>
  )
}
