// 描く軸: 表に無い列・型の合わない列を名指した軸とセルのビジュアルと、表に無い選んだ行・カードに出す行を外し、グラフの見た目で軸が無ければ既定の列を選ぶ（描くときに毎回。データには残さない）。
// 既定は、x が 1 列目、系列が x でない最初の数の列（散布図は、x が最初の数の列、系列が次の数の列）。
// 画面の描く所・ダイアログの初めの軸・AI に見せる描いた軸が、これ 1 つを使う

import type { Column, Table } from "../dataset/table"
import type { ChartProps, Series } from "./chart"

const isNumber = (c: Column | undefined): boolean => c?.type === "number"

export function drawnAxes(props: ChartProps, table: Table): ChartProps {
  const byId = new Map(table.columns.map(c => [c.id, c]))
  const scatter = props.view === "scatter"
  let x = props.x !== undefined && byId.has(props.x) ? props.x : undefined
  if (scatter && x !== undefined && !isNumber(byId.get(x))) x = undefined
  const seen = new Set<string>()
  let series: Series[] = props.series.filter(s => {
    const ok = isNumber(byId.get(s.column)) && !seen.has(s.column)
    seen.add(s.column)
    return ok
  })
  if (props.view !== "table" && x === undefined && series.length === 0) {
    const numbers = table.columns.filter(c => c.type === "number")
    x = scatter ? numbers[0]?.id : table.columns[0]?.id
    const value = numbers.find(c => c.id !== x)
    series = value ? [{ column: value.id }] : []
  }
  const label = props.label !== undefined && byId.has(props.label) ? props.label : undefined
  const sortBy = props.sortBy !== undefined && series.some(s => s.column === props.sortBy) ? props.sortBy : undefined
  // 選んだ行は、表にある行だけ（無くなれば消す）
  const rows = new Set(table.rows.map(r => r.id))
  const picked = props.picked?.filter(id => rows.has(id))
  const cardRow = props.cardRow !== undefined && rows.has(props.cardRow) ? props.cardRow : undefined
  // セルのビジュアルは、表にある列だけ（星は数の列だけ）
  const visuals = Object.entries(props.cellVisuals ?? {}).filter(
    ([id, visual]) => byId.has(id) && (visual.visual !== "stars" || isNumber(byId.get(id))),
  )
  const {
    x: _x,
    label: _label,
    sortBy: _sortBy,
    picked: _picked,
    cardRow: _cardRow,
    cellVisuals: _cellVisuals,
    ...rest
  } = props
  return {
    ...rest,
    series,
    ...(x !== undefined ? { x } : {}),
    ...(label !== undefined ? { label } : {}),
    ...(sortBy !== undefined ? { sortBy } : {}),
    ...(picked && picked.length > 0 ? { picked } : {}),
    ...(cardRow !== undefined ? { cardRow } : {}),
    ...(visuals.length > 0 ? { cellVisuals: Object.fromEntries(visuals) } : {}),
  }
}

// 描く軸の項目（drawnAxes が外す・選ぶ項目）
const AXIS_PROPS = ["x", "series", "label", "sortBy", "picked", "cardRow", "cellVisuals"] as const

// 表 table で描く軸のうち、チャートの props と違う物（外した軸は null。違わなければ undefined）。AI に見せる描いた項目
export function drawnAxesDiff(props: ChartProps, table: Table): Record<string, unknown> | undefined {
  const drawn = drawnAxes(props, table)
  const diff = Object.fromEntries(
    AXIS_PROPS.flatMap(key =>
      JSON.stringify(drawn[key]) === JSON.stringify(props[key]) ? [] : [[key, drawn[key] ?? null]],
    ),
  )
  return Object.keys(diff).length === 0 ? undefined : diff
}
