// 模様のビュー: 枠いっぱい（size）を、選んだ模様で埋める（描き方は pattern.ts の値の data）。枠の外は描かない。
// 色は代表色の名前か #rrggbb で、無ければ淡いテーマの色（SLIDE_PATTERN_INK）。機能台帳に無い模様は、枠だけを点線で描く
import { useId } from "react"
import type { z } from "zod"
import type { ItemViewProps } from "../../../plugin-api/ui"
import { useCoreCatalog } from "../../../plugin-api/ui"
import { colorPaint, themeVar } from "../../base"
import styles from "./PatternView.module.css"
import { ARC_STEP, type Corner, type PatternData, patternDataOf, type Tile, type TileMark } from "./pattern"
import {
  cornerOf,
  type FractionPoint,
  GRADIENT_FROM,
  GRADIENT_TO,
  gradientEndsOf,
  type PatternProps,
  spacingOf,
} from "./props"
import { SLIDE_PATTERN_INK } from "./slide"

type Size = { w: number; h: number }

// 線の太さの既定（px）
const MARK_WIDTH = 2

// 起点の隅の、枠の中の点
const cornerPoint = (corner: Corner, size: Size) => ({
  x: corner.endsWith("right") ? size.w : 0,
  y: corner.startsWith("bottom") ? size.h : 0,
})

export function PatternView({ props, size }: ItemViewProps<z.output<typeof PatternProps>>) {
  const catalog = useCoreCatalog()
  const data = patternDataOf(catalog, props.pattern)
  if (data === undefined) return <div className={styles.unknown} style={{ width: size.w, height: size.h }} />
  return (
    <PatternSvg
      data={data}
      size={size}
      color={props.color === undefined ? themeVar(SLIDE_PATTERN_INK.id) : colorPaint(props.color).fill}
      corner={cornerOf(props)}
      scale={spacingOf(props)}
      ends={gradientEndsOf(props)}
    />
  )
}

// 描き方 data で大きさ size を埋めた SVG（模様のビューと、バーで選ぶ一覧の見本）。scale は間隔の倍率（項目 spacing）、
// ends はグラデーションの始まり（色）と終わり（透けきる所。どちらも枠の中の割合。始まりの手前は色のまま、終わりの先は透けたまま）
export function PatternSvg({
  data,
  size,
  color,
  corner,
  scale,
  ends: [from, to] = [GRADIENT_FROM, GRADIENT_TO],
}: {
  data: PatternData
  size: Size
  color: string
  corner: Corner
  scale: number
  ends?: readonly [FractionPoint, FractionPoint]
}) {
  const id = useId()
  const at = cornerPoint(corner, size)
  return (
    <svg width={size.w} height={size.h} style={{ display: "block", overflow: "hidden" }} aria-hidden="true">
      {data.draw === "solid" ? (
        <rect width={size.w} height={size.h} fill={color} />
      ) : data.draw === "gradient" ? (
        <>
          <defs>
            <linearGradient
              id={id}
              gradientUnits="userSpaceOnUse"
              x1={from.x * size.w}
              y1={from.y * size.h}
              x2={to.x * size.w}
              y2={to.y * size.h}
            >
              <stop offset={0} stopColor={color} />
              <stop offset={1} stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <rect width={size.w} height={size.h} fill={`url(#${id})`} />
        </>
      ) : data.draw === "arcs" ? (
        <Arcs center={at} size={size} step={ARC_STEP * scale} color={color} />
      ) : data.tile ? (
        <>
          <defs>
            <TilePattern id={id} tile={data.tile} scale={scale} origin={at} color={color} />
          </defs>
          <rect width={size.w} height={size.h} fill={`url(#${id})`} />
        </>
      ) : null}
    </svg>
  )
}

// 起点の隅を中心にした同心の円弧（枠を覆うまで）
function Arcs({
  center,
  size,
  step,
  color,
}: {
  center: { x: number; y: number }
  size: Size
  step: number
  color: string
}) {
  const count = Math.ceil(Math.hypot(size.w, size.h) / step)
  return (
    <g fill="none" stroke={color} strokeWidth={MARK_WIDTH}>
      {Array.from({ length: count }, (_, i) => step * (i + 1)).map(r => (
        <circle key={r} cx={center.x} cy={center.y} r={r} />
      ))}
    </g>
  )
}

// 敷き詰めるタイル: 大きさを間隔の倍率で変え、起点の隅から敷く。線の太さは倍率によらない
function TilePattern({
  id,
  tile,
  scale,
  origin,
  color,
}: {
  id: string
  tile: Tile
  scale: number
  origin: { x: number; y: number }
  color: string
}) {
  return (
    <pattern
      id={id}
      patternUnits="userSpaceOnUse"
      x={origin.x}
      y={origin.y}
      width={tile.w * scale}
      height={tile.h * scale}
      patternTransform={tile.angle === undefined ? undefined : `rotate(${tile.angle} ${origin.x} ${origin.y})`}
    >
      <g transform={`scale(${scale})`}>
        {tile.marks.map((m, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: タイルの中身は並びが変わらない
          <Mark key={i} mark={m} scale={scale} color={color} />
        ))}
      </g>
    </pattern>
  )
}

function Mark({ mark, scale, color }: { mark: TileMark; scale: number; color: string }) {
  const k = scale * (mark.at?.scale ?? 1)
  const look =
    mark.paint === "fill"
      ? { fill: color, stroke: "none", fillRule: mark.evenOdd ? ("evenodd" as const) : undefined }
      : { fill: "none", stroke: color, strokeWidth: (mark.width ?? MARK_WIDTH) / k }
  return (
    <path
      d={mark.d}
      transform={mark.at ? `translate(${mark.at.x} ${mark.at.y}) scale(${mark.at.scale})` : undefined}
      {...look}
    />
  )
}
