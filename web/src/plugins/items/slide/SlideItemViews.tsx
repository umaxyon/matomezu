// 描画シェイプのビュー: 文字枠・自由な線・直線・楕円・長方形。枠いっぱい（size）に描く。角度は見せ方が枠にかけるので、ここでは傾けない。
// 線の点は枠の中の割合なので、枠の大きさを掛けて描く。色は代表色の名前か #rrggbb（base の colorPaint）で、無ければ SLIDE_INK（テーマの文字の色。描く要素のテーマキーの範囲 useTokenScope が要る）

import type { ReactNode } from "react"
import type { z } from "zod"
import type { ItemViewProps } from "../../../plugin-api/ui"
import { colorPaint, themeVar } from "../../base"
import { OutlineShape, RichText } from "../../base/ui"
import {
  DEFAULT_FONT_SIZE,
  DEFAULT_STROKE_WIDTH,
  type FigurePaint,
  type FigureProps,
  type FreeLineProps,
  linePointsOf,
  NO_OUTLINE,
  SLIDE_INK,
  STRAIGHT_LINE,
  type StraightLineProps,
  TEXT_LINE_HEIGHT,
  type TextBox,
  type TextFrameProps,
  type TextLook,
  textBoxInset,
  textBoxOutline,
} from "./slide"
import face from "./TextFace.module.css"
import { textFrameLines } from "./text-fit"

const INK = themeVar(SLIDE_INK.id)
const paint = (color: string | undefined): string => (color === undefined ? INK : colorPaint(color).fill)
const WIDTH = DEFAULT_STROKE_WIDTH

// 文字は base が分けた行で描く（枠の大きさを決めたのと同じ行。ブラウザには折り返させない）。箱があれば、後ろに外形を描き、字は textBoxInset だけ内側に置く
export function TextFrameView({ props, size }: ItemViewProps<z.output<typeof TextFrameProps>>) {
  const fontSize = props.fontSize ?? DEFAULT_FONT_SIZE
  const inset = textBoxInset(props)
  return (
    <div style={{ position: "relative", width: size.w, height: size.h }}>
      {props.box && <TextBoxShape look={{ ...props, box: props.box }} size={size} />}
      <div
        className={face.face}
        style={{
          position: "absolute",
          inset,
          overflow: "hidden",
          whiteSpace: "pre",
          fontSize,
          lineHeight: TEXT_LINE_HEIGHT,
          textAlign: props.align ?? "left",
          color: paint(props.color),
        }}
      >
        {textFrameLines(props.text, props, size.w).map((line, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 行は折り返した順の並びで、並べ替えない
          <div key={i} style={{ height: fontSize * TEXT_LINE_HEIGHT }}>
            <RichText line={line} />
          </div>
        ))}
      </div>
    </div>
  )
}

// 文字枠の箱の外形（slide.ts の textBoxOutline）。枠は太さの半分だけ内に寄せる
export function TextBoxShape({ look, size }: { look: TextLook & { box: TextBox }; size: { w: number; h: number } }) {
  const { inset, ...paints } = figurePaint(look.box)
  const inner = { w: Math.max(size.w - inset * 2, 0), h: Math.max(size.h - inset * 2, 0) }
  return (
    <svg width={size.w} height={size.h} style={{ position: "absolute", inset: 0, display: "block" }} aria-hidden="true">
      <g transform={`translate(${inset} ${inset})`} {...paints}>
        <OutlineShape outline={textBoxOutline(look, inner)} />
      </g>
    </svg>
  )
}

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

export function StraightLineView({ props, size }: ItemViewProps<z.output<typeof StraightLineProps>>) {
  const points = linePointsOf(STRAIGHT_LINE.id, props)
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
