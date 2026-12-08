// 編集のダイアログで書き換えている軸（下書き）: 列は下書きの表の列の位置で持つ。列の設定で、表と一緒に付け直す
import { type ColumnPlan, columnsApplied, type Draft } from "../dataset/draft"
import type { Table } from "../dataset/table"
import { type DataProps, type DataViewKind, MAX_SERIES, type Series } from "./data"

// 下書きの軸: 列は下書きの列の位置で持つ（足したばかりの列は id を持たないため）。確定のときに、data-set が返した列の id に直す
export interface AxesDraft {
  view: DataViewKind
  x: number | null
  values: number[] // 値の列（系列の順）
  charts: (Series["chart"] | undefined)[] // 系列ごとの描き方（values と同じ順。ダイアログでは変えず、そのまま保つ）
  label: number | null // 散布図の点のラベル
  bar: DataProps["bar"]
  sort: DataProps["sort"]
  sortBy: number | null
  crowd: DataProps["crowd"]
  skip: DataProps["skip"]
  picked: number[] // 項目の文字を出す行（skip が picked のとき。下書きの行の位置）
}

// 項目の軸の下書き（表に無い列を名指す軸と、表に無い行は外す）
export function toAxesDraft(props: DataProps, table: Table | undefined): AxesDraft {
  const rows = new Set(props.picked ?? [])
  const index = (id: string | undefined) => {
    const i = table?.columns.findIndex(c => c.id === id) ?? -1
    return i >= 0 ? i : null
  }
  const kept = props.series.filter(s => index(s.column) !== null)
  return {
    view: props.view,
    x: index(props.x),
    values: kept.map(s => index(s.column) as number),
    charts: kept.map(s => s.chart),
    label: index(props.label),
    bar: props.bar,
    sort: props.sort,
    sortBy: index(props.sortBy),
    crowd: props.crowd,
    skip: props.skip,
    picked: (table?.rows ?? []).flatMap((r, i) => (rows.has(r.id) ? [i] : [])),
  }
}

// 行の位置 at に行を挿したときの軸（後ろの行の印を 1 つずつ下げる）
export const axesWithRow = (a: AxesDraft, at: number): AxesDraft => ({
  ...a,
  picked: a.picked.map(i => (i >= at ? i + 1 : i)),
})

// 行を消したときの軸（消した行の印を外し、後ろの行の位置を詰める）
export const axesWithoutRow = (a: AxesDraft, row: number): AxesDraft => ({
  ...a,
  picked: a.picked.flatMap(i => (i === row ? [] : [i > row ? i - 1 : i])),
})

// 行 row の項目の文字を出すかを入れ替える
export const togglePicked = (a: AxesDraft, row: number): AxesDraft => ({
  ...a,
  picked: a.picked.includes(row) ? a.picked.filter(i => i !== row) : [...a.picked, row].sort((x, y) => x - y),
})

// 軸が見た目に足りているか（表なら軸は要らない。散布図の X と値は数の列）
export function axesOk(a: AxesDraft, d: Draft): boolean {
  if (a.view === "table") return true
  const isNumber = (i: number | null) => i !== null && d.columns[i]?.type === "number"
  if (a.x === null || a.values.length === 0 || !a.values.every(isNumber)) return false
  return a.view !== "scatter" || isNumber(a.x)
}

// 確定のときに data-set の props に渡す軸（列と行は、data-set に渡す列と行の位置のまま）。外した軸は null で消す。
// 円と散布図の値は 1 つ目だけ
export function axesProps(a: AxesDraft) {
  const one = a.view === "pie" || a.view === "scatter"
  const values = one ? a.values.slice(0, 1) : a.values
  const series = values.map((column, j) => {
    const chart = a.charts[j]
    return { column, ...(chart ? { chart } : {}) }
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
  }
}

// 値の列 col を足す・外す（足せば系列の最後に。系列は MAX_SERIES まで）
export function toggleValue(a: AxesDraft, col: number): AxesDraft {
  const at = a.values.indexOf(col)
  if (at >= 0)
    return {
      ...a,
      values: a.values.filter((_, j) => j !== at),
      charts: a.charts.filter((_, j) => j !== at),
      sortBy: a.sortBy === col ? null : a.sortBy,
    }
  if (a.values.length >= MAX_SERIES) return a
  return { ...a, values: [...a.values, col], charts: [...a.charts, undefined] }
}

// 見た目を view にした軸。グラフで、軸が無いか見た目に合わない（散布図の X が文字の列）なら、既定の列を選び直す
// （x は 1 列目、散布図なら値でない最初の数の列。値は x でない最初の数の列。x も値も無いときは、axes.ts の settleAxes と同じ既定）
export function withView(a: AxesDraft, d: Draft, view: DataViewKind): AxesDraft {
  const next = { ...a, view }
  if (view === "table") return next
  const numbers = d.columns.flatMap((c, i) => (c.type === "number" ? [i] : []))
  let x = a.x
  if (view === "scatter" && (x === null || !numbers.includes(x)))
    x = numbers.find(i => i !== a.values[0]) ?? numbers[0] ?? null
  if (x === null) x = d.columns.length > 0 ? 0 : null
  if (a.values.length > 0) return { ...next, x }
  const value = numbers.find(i => i !== x)
  return { ...next, x, values: value === undefined ? [] : [value], charts: value === undefined ? [] : [undefined] }
}

// 列の設定で並べた列: from は下書きの列の位置（足した列は null）
// 下書きの列を、列の設定の並び plan にする（並べ替え・足す・消す・名前・型・空を 0 にするか）。軸は列の位置を付け直し、消した列の軸と文字の列にした値の列を外す。
// 文字の列を数の列にするのは、そのどのセルも数として読めるときだけ（読めない列があれば、その列の plan の位置を返す）
export function applyColumns(
  d: Draft,
  a: AxesDraft,
  plan: readonly ColumnPlan[],
): { draft: Draft; axes: AxesDraft } | number {
  const applied = columnsApplied(d, plan)
  if (typeof applied === "number") return applied
  const { columns } = applied
  // 軸: 前の列の位置 → 新しい列の位置（消した列と、数でなくなった列の値は外す）
  const at = (i: number | null) => {
    if (i === null) return null
    const j = plan.findIndex(p => p.from === i)
    return j >= 0 ? j : null
  }
  const kept = a.values.flatMap((v, k) => {
    const j = at(v)
    return j !== null && columns[j]?.type === "number" ? [{ j, chart: a.charts[k] }] : []
  })
  const values = kept.map(k => k.j)
  const sortBy = at(a.sortBy)
  return {
    draft: applied,
    axes: {
      ...a,
      x: at(a.x),
      values,
      charts: kept.map(k => k.chart),
      label: at(a.label),
      sortBy: sortBy !== null && values.includes(sortBy) ? sortBy : null,
      picked: columns.length === 0 ? [] : a.picked,
    },
  }
}

// 取り込んだあとの軸: 同じ位置に同じ列（id が同じ）が残る軸だけ保ち（値は数の列のまま残る物だけ）、ほかは外して、見た目に合う既定の列を選び直す。行の印は外す
export function importedAxes(a: AxesDraft, before: Draft, after: Draft): AxesDraft {
  const at = (i: number | null) => {
    if (i === null) return null
    const id = after.columns[i]?.id
    return id !== undefined && id === before.columns[i]?.id ? i : null
  }
  const kept = a.values.flatMap((v, k) =>
    at(v) !== null && after.columns[v]?.type === "number" ? [{ v, chart: a.charts[k] }] : [],
  )
  const values = kept.map(k => k.v)
  const base: AxesDraft = {
    ...a,
    x: at(a.x),
    values,
    charts: kept.map(k => k.chart),
    label: at(a.label),
    sortBy: a.sortBy !== null && values.includes(a.sortBy) ? a.sortBy : null,
    picked: [],
  }
  return withView(base, after, a.view)
}
