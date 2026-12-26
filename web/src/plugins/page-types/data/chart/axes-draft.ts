// 編集のダイアログで選んでいる軸（下書き）: 列と行は、開いたときのデータセットの表の位置で持つ
import type { Draft } from "../dataset/draft"
import type { Table } from "../dataset/table"
import type { CellVisuals } from "./cell-visuals"
import {
  type CellVisual,
  type ChartProps,
  type ChartViewKind,
  defaultChart,
  MAX_SERIES,
  type Series,
  type SeriesChart,
  sortsRows,
} from "./chart"

// 系列の、列のほかの項目（描き方・数字のカードの単位と差）
type SeriesLook = Omit<Series, "column">

// 下書きの軸: 列と行は表の位置で持つ（選ぶ所が位置で並ぶため）。確定のときに、表の列と行の id に直す（axesByIds）
export interface AxesDraft {
  view: ChartViewKind
  x: number | null
  values: number[] // 値の列（系列の順）
  looks: Record<number, SeriesLook> // 値の列ごとの、列のほかの項目（列の位置ごと。値から外しても、開いている間は残す）
  label: number | null // 散布図の点のラベル
  bar: ChartProps["bar"]
  sort: ChartProps["sort"]
  sortBy: number | null
  crowd: ChartProps["crowd"]
  skip: ChartProps["skip"]
  picked: number[] // 項目の文字を出す行（skip が picked のとき。下書きの行の位置）
  cardRow: number | null // 数字のカードに出す行（null なら最後の行）
  cellVisuals: Record<number, CellVisual> // 表のセルのビジュアル（列の位置ごと）
}

// 項目の軸の下書き（表に無い列を名指す軸と、表に無い行は外す）
export function toAxesDraft(props: ChartProps, table: Table | undefined): AxesDraft {
  const rows = new Set(props.picked ?? [])
  const index = (id: string | undefined) => {
    const i = table?.columns.findIndex(c => c.id === id) ?? -1
    return i >= 0 ? i : null
  }
  const kept = props.series.filter(s => index(s.column) !== null)
  const cardRow = table?.rows.findIndex(r => r.id === props.cardRow) ?? -1
  return {
    view: props.view,
    x: index(props.x),
    values: kept.map(s => index(s.column) as number),
    looks: Object.fromEntries(kept.map(({ column, ...look }) => [index(column) as number, look])),
    label: index(props.label),
    bar: props.bar,
    sort: props.sort,
    sortBy: index(props.sortBy),
    crowd: props.crowd,
    skip: props.skip,
    picked: (table?.rows ?? []).flatMap((r, i) => (rows.has(r.id) ? [i] : [])),
    cardRow: cardRow >= 0 ? cardRow : null,
    cellVisuals: Object.fromEntries(
      Object.entries(props.cellVisuals ?? {}).flatMap(([id, visual]) => {
        const i = index(id)
        return i === null ? [] : [[i, visual]]
      }),
    ),
  }
}

// 行 row の項目の文字を出すかを入れ替える
export const togglePicked = (a: AxesDraft, row: number): AxesDraft => ({
  ...a,
  picked: a.picked.includes(row) ? a.picked.filter(i => i !== row) : [...a.picked, row].sort((x, y) => x - y),
})

// 軸が見た目に足りているか（表なら軸は要らない。数字のカードは値だけ。散布図の X と値は数の列）
export function axesOk(a: AxesDraft, d: Draft): boolean {
  if (a.view === "table") return true
  const isNumber = (i: number | null) => i !== null && d.columns[i]?.type === "number"
  // 数字のカードは、項目の列が無くてよい
  if (a.view === "card") return a.values.length > 0 && a.values.every(isNumber)
  if (a.x === null || a.values.length === 0 || !a.values.every(isNumber)) return false
  return a.view !== "scatter" || isNumber(a.x)
}

// 並べ方を選べるか（描く側と同じ決まり）
export const canSort = (a: AxesDraft): boolean =>
  sortsRows(
    a.view,
    a.bar,
    a.values.map(col => a.looks[col]?.chart),
  )

// 並べる値を選べるか: 棒・折れ線のグラフで値が 2 つ以上あり、項目を並べるか、出す文字を多い順に選ぶとき
export const canSortBy = (a: AxesDraft): boolean =>
  (a.view === "bar" || a.view === "line") &&
  a.values.length > 1 &&
  (a.skip === "top" || (a.sort !== "none" && canSort(a)))

// 確定のときの軸（列と行は表の位置のまま）。外した軸は null で消す。
// 円と散布図の値は 1 つ目だけ
export function axesProps(a: AxesDraft) {
  const one = a.view === "pie" || a.view === "scatter"
  const values = one ? a.values.slice(0, 1) : a.values
  const series = values.map(column => {
    const { chart, unit, delta } = a.looks[column] ?? {}
    return {
      column,
      ...(chart ? { chart } : {}),
      ...(unit ? { unit } : {}),
      ...(delta && delta !== "none" ? { delta } : {}),
    }
  })
  return {
    view: a.view,
    x: a.x,
    series,
    label: a.view === "scatter" ? a.label : null,
    bar: a.bar,
    sort: a.sort,
    sortBy: a.sortBy !== null && values.includes(a.sortBy) ? a.sortBy : null,
    crowd: a.crowd,
    skip: a.skip,
    picked: a.skip === "picked" ? a.picked : null,
    cardRow: a.cardRow,
    cellVisuals: Object.keys(a.cellVisuals).length > 0 ? a.cellVisuals : null,
  }
}

// 位置で書いた軸（axesProps）を、表 table の列と行の id に直す（無い位置は外す。表が無ければ軸を消す）
export function axesByIds(p: ReturnType<typeof axesProps>, table: Table | undefined) {
  const column = (i: number | null) => (i === null ? null : (table?.columns[i]?.id ?? null))
  return {
    view: p.view,
    x: column(p.x),
    series: p.series.flatMap(s => {
      const id = column(s.column)
      return id === null ? [] : [{ ...s, column: id }]
    }),
    label: column(p.label),
    bar: p.bar,
    sort: p.sort,
    sortBy: column(p.sortBy),
    crowd: p.crowd,
    skip: p.skip,
    picked: p.picked === null ? null : p.picked.flatMap(i => table?.rows[i]?.id ?? []),
    cardRow: p.cardRow === null ? null : (table?.rows[p.cardRow]?.id ?? null),
    cellVisuals: cellVisualsByIds(p.cellVisuals, table),
  }
}

// 列の位置ごとのセルのビジュアルを、表 table の列の id ごとにする（無い列は外す。1 つも無ければ null で消す）
function cellVisualsByIds(visuals: AxesDraft["cellVisuals"] | null, table: Table | undefined): CellVisuals | null {
  const byIds = Object.entries(visuals ?? {}).flatMap(([i, visual]) => {
    const id = table?.columns[Number(i)]?.id
    return id === undefined ? [] : [[id, visual] as const]
  })
  return byIds.length > 0 ? Object.fromEntries(byIds) : null
}

// 値の列 col を足す・外す（足せば系列の最後に。系列は MAX_SERIES まで）
export function toggleValue(a: AxesDraft, col: number): AxesDraft {
  const at = a.values.indexOf(col)
  if (at >= 0)
    return {
      ...a,
      values: a.values.filter((_, j) => j !== at),
      sortBy: a.sortBy === col ? null : a.sortBy,
    }
  if (a.values.length >= MAX_SERIES) return a
  return { ...a, values: [...a.values, col] }
}

// 値の列 col の描き方を chart にする。見た目の既定と同じなら描き方を持たず、見た目に従わせる（見た目を変えると付いて変わる）
export function chooseChart(a: AxesDraft, col: number, chart: SeriesChart): AxesDraft {
  const { chart: _, ...rest } = a.looks[col] ?? {}
  const look = chart === defaultChart(a.view) ? rest : { ...rest, chart }
  return { ...a, looks: { ...a.looks, [col]: look } }
}

// 見た目を view にした軸。グラフで、軸が無いか見た目に合わない（散布図の X が文字の列）なら、既定の列を選び直す
// （x は 1 列目、散布図なら値でない最初の数の列。値は x でない最初の数の列。x も値も無いときは、axes.ts の drawnAxes と同じ既定）
export function withView(a: AxesDraft, d: Draft, view: ChartViewKind): AxesDraft {
  const next = { ...a, view }
  if (view === "table") return next
  const numbers = d.columns.flatMap((c, i) => (c.type === "number" ? [i] : []))
  let x = a.x
  if (view === "scatter" && (x === null || !numbers.includes(x)))
    x = numbers.find(i => i !== a.values[0]) ?? numbers[0] ?? null
  if (x === null) x = d.columns.length > 0 ? 0 : null
  if (a.values.length > 0) return { ...next, x }
  const value = numbers.find(i => i !== x)
  return { ...next, x, values: value === undefined ? [] : [value] }
}

// 列や行の位置の select の値（選んでいなければ空）と、その値から位置
export const indexValue = (i: number | null) => (i === null ? "" : String(i))
export const indexOf = (v: string) => (v === "" ? null : Number(v))
