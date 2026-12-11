// レーダーチャートの寸法: x の列の行 1 つが軸 1 本で、12 時から右回りに表の行の順に並べる。系列 1 つが多角形 1 つ。
// 行が 3〜6 でなければ描かない。真ん中が一番下の目盛りで、目盛りは同心の多角形にし、その文字は 12 時の軸にだけ出す。
// 軸の名前は軸の先の外に置き、入る幅で切る。凡例は棒や折れ線と同じく、系列が 2 つ以上なら上に並べる
import type { Rect, Size } from "../../../../plugin-api"
import { textWidth } from "../../../base"
import type { Table } from "../dataset/table"
import { cellText } from "../dataset/table"
import { CHART_LOOK, fitText, type LegendItem, legendOf } from "./cartesian"
import type { ChartProps } from "./chart"
import { niceTicks, tickText } from "./scale"

const L = CHART_LOOK
// 軸の数の範囲
export const MIN_SPOKES = 3
export const MAX_SPOKES = 6
// 軸の名前の幅の上限（描く所の幅に対する割合）
const LABEL_MAX = 0.25

interface Point {
  x: number
  y: number
}
export interface RadarVertex extends Point {
  row: string
  value: number
}
interface Spoke {
  row: string
  label: string // 軸の名前（表の文字のまま）
  text: string // 入る幅で切った名前
  end: Point // 軸の先（一番上の目盛り）
  at: Point // 名前を置く所
  anchor: "start" | "middle" | "end"
}
interface RadarTick extends Point {
  text: string
}

export type RadarLayout =
  | {
      ok: true
      center: Point
      r: number
      spokes: Spoke[]
      rings: string[] // 目盛りの多角形（一番下の目盛りは真ん中なので無い）。SVG の points
      ticks: RadarTick[] // 12 時の軸の目盛りの文字
      areas: { series: number; shape: string; points: RadarVertex[] }[] // shape: 多角形の SVG の points
      legend: LegendItem[]
    }
  | { ok: false; problem: "rows" }

const points = (ps: readonly Point[]): string => ps.map(p => `${p.x},${p.y}`).join(" ")

// 大きさ size の枠に描くレーダーチャート（軸が足りなければ null）
export function radarLayout(table: Table, props: ChartProps, size: Size): RadarLayout | null {
  const xCol = table.columns.findIndex(c => c.id === props.x)
  const drawn = props.series.flatMap((s, index) => {
    const col = table.columns.findIndex(c => c.id === s.column)
    const column = table.columns[col]
    return column ? [{ index, col, name: column.name }] : []
  })
  if (xCol < 0 || drawn.length === 0) return null
  const rows = table.rows
  const n = rows.length
  if (n < MIN_SPOKES || n > MAX_SPOKES) return { ok: false, problem: "rows" }
  const values = rows.flatMap(r => drawn.map(d => r.cells[d.col] as number))
  const inner: Rect = { x: L.pad, y: L.pad, w: size.w - 2 * L.pad, h: size.h - 2 * L.pad }
  const legend = legendOf(drawn, inner.w, inner.y, inner.x)
  const top = inner.y + legend.h
  const h = inner.y + inner.h - top
  const labels = rows.map(r => cellText(r.cells[xCol] ?? ""))
  const texts = labels.map(t => fitText(t, inner.w * LABEL_MAX))
  const dir = (i: number) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / n
    return { cos: Math.cos(a), sin: Math.sin(a) }
  }
  // 半径: どの軸の名前も枠に入る長さ（横に向く軸は名前の幅を、縦に向く軸は 1 行を、軸の先の外に空ける）
  const r = Math.max(
    Math.min(
      ...rows.flatMap((_, i) => {
        const { cos, sin } = dir(i)
        const w = textWidth(texts[i] ?? "", L.font)
        return [
          Math.abs(cos) > 0.01 ? (inner.w / 2 - L.tickGap - w) / Math.abs(cos) : Infinity,
          Math.abs(sin) > 0.01 ? (h / 2 - L.tickGap - L.line) / Math.abs(sin) : Infinity,
        ]
      }),
    ),
    0,
  )
  const center = { x: inner.x + inner.w / 2, y: top + h / 2 }
  const ticks = niceTicks(Math.min(...values), Math.max(...values), true, Math.max(2, Math.min(5, Math.floor(r / 24))))
  const span = ticks.max - ticks.min
  const at = (i: number, v: number): Point => {
    const { cos, sin } = dir(i)
    const len = (r * (v - ticks.min)) / span
    return { x: center.x + cos * len, y: center.y + sin * len }
  }
  const spokes = rows.map((row, i) => {
    const { cos, sin } = dir(i)
    const far = r + L.tickGap
    const anchor: Spoke["anchor"] = Math.abs(cos) < 0.01 ? "middle" : cos > 0 ? "start" : "end"
    // 上の軸は文字の下端を、下の軸は文字の上端を軸の先に寄せる
    return {
      row: row.id,
      label: labels[i] ?? "",
      text: texts[i] ?? "",
      end: at(i, ticks.max),
      at: { x: center.x + cos * far, y: center.y + sin * far + 4 + sin * 7 },
      anchor,
    }
  })
  const rings = ticks.values.slice(1).map(v => points(rows.map((_, i) => at(i, v))))
  return {
    ok: true,
    center,
    r,
    spokes,
    rings,
    ticks: ticks.values.map(v => ({ ...at(0, v), text: tickText(v, ticks) })),
    areas: drawn.map(d => {
      const vertices = rows.map((row, i) => {
        const value = row.cells[d.col] as number
        return { ...at(i, value), row: row.id, value }
      })
      return { series: d.index, shape: points(vertices), points: vertices }
    }),
    legend: legend.items,
  }
}
