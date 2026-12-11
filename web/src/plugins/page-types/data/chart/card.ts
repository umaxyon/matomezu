// 数字のカード: 値の列（系列）ごとに 1 枚。題は列の名前、値は出す行（cardRow。無ければ最後の行）のセル、
// 差は前の行のセルとの差（系列の delta が none でなく、前の行があり、どちらのセルも数のときだけ）
import type { Table } from "../dataset/table"
import type { ChartProps } from "./chart"
import { formatNumber } from "./scale"

// 差の向きと、良い向きか（同じなら flat）
type CardTrend = "up" | "down" | "flat"
interface CardDeltaShown {
  trend: CardTrend
  good: boolean | null // 上がると良い・下がると良いに合うか（flat は null）
  text: string // 差の大きさ（符号なし。3 桁ごとの区切り）
}
export interface Card {
  column: string
  title: string
  value: string // 値の文字（数でなければ空）
  unit?: string
  delta?: CardDeltaShown
}

// 小数の桁の数（1.25 なら 2）
const decimalsOf = (v: number): number => {
  const [, frac = ""] = String(v).split(".")
  return frac.length
}

// 出す行の位置（cardRow の行。無ければ最後の行。行が無ければ -1）
function cardRowIndex(table: Table, props: Pick<ChartProps, "cardRow">): number {
  const at = props.cardRow === undefined ? -1 : table.rows.findIndex(r => r.id === props.cardRow)
  return at >= 0 ? at : table.rows.length - 1
}

// 表 table の、系列ごとのカード（表に無い列の系列は出さない）
export function cardsOf(table: Table, props: Pick<ChartProps, "series" | "cardRow">): Card[] {
  const at = cardRowIndex(table, props)
  const row = table.rows[at]
  const before = at > 0 ? table.rows[at - 1] : undefined
  return props.series.flatMap(s => {
    const col = table.columns.findIndex(c => c.id === s.column)
    const column = table.columns[col]
    if (!column) return []
    const v = row?.cells[col]
    const p = before?.cells[col]
    const card: Card = {
      column: column.id,
      title: column.name,
      value: typeof v === "number" ? formatNumber(v) : "",
      ...(s.unit ? { unit: s.unit } : {}),
    }
    if (!s.delta || s.delta === "none" || typeof v !== "number" || typeof p !== "number") return [card]
    // 差は、2 つのセルの小数の桁の多い方で丸める（足し引きで出る細かな誤差を出さない）
    const digits = Math.max(decimalsOf(v), decimalsOf(p))
    const diff = Number((v - p).toFixed(digits))
    const trend: CardTrend = diff > 0 ? "up" : diff < 0 ? "down" : "flat"
    const good = trend === "flat" ? null : (trend === "up") === (s.delta === "up-good")
    return [{ ...card, delta: { trend, good, text: formatNumber(Math.abs(diff), digits) } }]
  })
}
