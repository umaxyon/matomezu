// 編集のダイアログで書き換えている表（下書き）: セルは書いたままの文字で持ち、確定するときに列の型の値にする。
// 数の列のセルは、数として読める文字（空を 0 にする列なら空も）でなければ確定できない。列と行は、今の表から来た物だけが id を持つ（data-set がその id を保つ）
import { type DataProps, type DataViewKind, MAX_SERIES, type Series } from "./data"
import { cellText } from "./size"
import { type ColumnType, MAX_CELL_CHARS, MAX_ROWS, type Table } from "./table"

export interface DraftColumn {
  id?: string
  name: string
  type: ColumnType
  emptyAsZero?: false // 数の列で、空のセルを 0 にしない（無ければ 0 にする）
}
interface DraftRow {
  id?: string
  cells: string[]
}
export interface Draft {
  columns: DraftColumn[]
  rows: DraftRow[]
}

// 3 桁ごとのカンマで区切った数（1,234・-12,345.6）
const GROUPED = /^[+-]?\d{1,3}(,\d{3})+(\.\d*)?$/

// 数として読める文字の値（前後の空白は除き、3 桁ごとの区切りのカンマは読み飛ばす。空や数でなければ null）
export function parseNumber(text: string): number | null {
  const t = text.trim()
  if (t === "") return null
  const n = Number(GROUPED.test(t) ? t.replaceAll(",", "") : t)
  return Number.isFinite(n) ? n : null
}

// 表の下書き（表が無ければ、列も行も無い）
export function toDraft(table: Table | undefined): Draft {
  if (!table) return { columns: [], rows: [] }
  return {
    columns: table.columns.map(c => ({ ...c })),
    rows: table.rows.map(r => ({ id: r.id, cells: r.cells.map(cellText) })),
  }
}

// 足した列・行のセルの初め: 空を 0 にする数の列は 0、ほかは空の文字
const blank = (c: DraftColumn | undefined): string => (c?.type === "number" && c.emptyAsZero !== false ? "0" : "")

// 空のセルを 0 として決める列か（空を 0 にしない数の列でなければ）
const zeroWhenEmpty = (c: DraftColumn | undefined): boolean => c?.emptyAsZero !== false

// 列 c のセルとして確定できる文字か（文字の列はどれも。数の列は数として読める文字か、空を 0 にする列の空）
export const cellOk = (c: DraftColumn | undefined, text: string): boolean =>
  c?.type !== "number" || parseNumber(text) !== null || (text.trim() === "" && zeroWhenEmpty(c))

// どのセルも、列の型で確定できるか
const draftOk = (d: Draft): boolean => d.rows.every(r => r.cells.every((text, i) => cellOk(d.columns[i], text)))

export function addColumn(d: Draft, name: string): Draft {
  const column: DraftColumn = { name, type: "number" }
  return {
    columns: [...d.columns, column],
    rows: d.rows.map(r => ({ ...r, cells: [...r.cells, blank(column)] })),
  }
}

export function removeColumn(d: Draft, col: number): Draft {
  const columns = d.columns.filter((_, i) => i !== col)
  // 列が無くなれば、行も無くす（列の無い表は持たない）
  if (columns.length === 0) return { columns, rows: [] }
  return { columns, rows: d.rows.map(r => ({ ...r, cells: r.cells.filter((_, i) => i !== col) })) }
}

// 列の型を変える。文字の列を数の列にできるのは、どのセルも数として読めるときだけ（できなければ null）
export function retypeColumn(d: Draft, col: number, type: ColumnType): Draft | null {
  if (type === "number" && !d.rows.every(r => parseNumber(r.cells[col] ?? "") !== null)) return null
  return { ...d, columns: d.columns.map((c, i) => (i === col ? { ...c, type } : c)) }
}

export function addRow(d: Draft): Draft {
  return insertRow(d, d.rows.length)
}

// 行の位置 at に、空の行を挿す（後ろの行は 1 つずつ下がる。MAX_ROWS を超えるなら挿さない）
export function insertRow(d: Draft, at: number): Draft {
  if (d.rows.length >= MAX_ROWS) return d
  const row = { cells: d.columns.map(blank) }
  return { ...d, rows: [...d.rows.slice(0, at), row, ...d.rows.slice(at)] }
}

export function removeRow(d: Draft, row: number): Draft {
  return { ...d, rows: d.rows.filter((_, i) => i !== row) }
}

export function setCell(d: Draft, row: number, col: number, text: string): Draft {
  return {
    ...d,
    rows: d.rows.map((r, i) => (i === row ? { ...r, cells: r.cells.map((c, j) => (j === col ? text : c)) } : r)),
  }
}

// data-set に渡す列と行（確定できない下書きなら null）
export function draftArgs(
  d: Draft,
): { columns: DraftColumn[]; rows: { id?: string; cells: (string | number)[] }[] } | null {
  if (!draftOk(d)) return null
  return {
    columns: d.columns,
    rows: d.rows.map(r => ({
      ...(r.id ? { id: r.id } : {}),
      cells: r.cells.map((text, i) => (d.columns[i]?.type === "number" ? (parseNumber(text) ?? 0) : text)), // 空は 0
    })),
  }
}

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

// 列を消したときの軸（消した列を名指す軸を外し、後ろの列の位置を詰める）
export function axesWithout(a: AxesDraft, col: number): AxesDraft {
  const shift = (i: number | null) => (i === null || i === col ? null : i > col ? i - 1 : i)
  return {
    ...a,
    x: shift(a.x),
    values: a.values.flatMap(i => (i === col ? [] : [shift(i) as number])),
    charts: a.charts.filter((_, j) => a.values[j] !== col),
    label: shift(a.label),
    sortBy: shift(a.sortBy),
  }
}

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

// 列 col を文字の列にしたときの軸（値の列から外す）
export const axesForText = (a: AxesDraft, col: number): AxesDraft => (a.values.includes(col) ? toggleValue(a, col) : a)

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
export interface ColumnPlan {
  from: number | null
  name: string
  type: ColumnType
  emptyAsZero?: false
}

// 下書きの列を、列の設定の並び plan にする（並べ替え・足す・消す・名前・型・空を 0 にするか）。軸は列の位置を付け直し、消した列の軸と文字の列にした値の列を外す。
// 文字の列を数の列にするのは、そのどのセルも数として読めるときだけ（読めない列があれば、その列の plan の位置を返す）
export function applyColumns(
  d: Draft,
  a: AxesDraft,
  plan: readonly ColumnPlan[],
): { draft: Draft; axes: AxesDraft } | number {
  const bad = plan.findIndex(
    p =>
      p.from !== null &&
      p.type === "number" &&
      d.columns[p.from]?.type !== "number" &&
      !d.rows.every(r => parseNumber(r.cells[p.from as number] ?? "") !== null),
  )
  if (bad >= 0) return bad
  const columns: DraftColumn[] = plan.map(p => {
    const id = p.from === null ? undefined : d.columns[p.from]?.id
    return {
      ...(id ? { id } : {}),
      name: p.name,
      type: p.type,
      ...(p.type === "number" && p.emptyAsZero === false ? { emptyAsZero: false as const } : {}),
    }
  })
  // 列が無くなれば、行も無くす（列の無い表は持たない）
  const rows =
    columns.length === 0
      ? []
      : d.rows.map(r => ({
          ...r,
          cells: plan.map((p, i) => (p.from === null ? blank(columns[i]) : (r.cells[p.from] ?? ""))),
        }))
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
    draft: { columns, rows },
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

// タブ区切りの文字（表計算からコピーした物）を、行ごとのセルの並びに読む。ダブルクオートで囲んだセルは、中の改行・タブと "" （" 1 つ）をそのまま読む。
// 末尾の改行 1 つは行の終わりとして読み、空の文字は行も無い
export function parseTsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ""
  let i = 0
  const src = text.replace(/\r\n?/g, "\n")
  while (i < src.length) {
    const ch = src[i] as string
    if (ch === '"' && cell === "") {
      // 囲んだセル: 次の " 1 つまで（"" は " 1 つ）
      let j = i + 1
      let quoted = ""
      for (; j < src.length; j++) {
        if (src[j] === '"') {
          if (src[j + 1] === '"') {
            quoted += '"'
            j++
          } else break
        } else quoted += src[j]
      }
      // 閉じた " のすぐ後がセルの終わりでなければ、囲みでなく、" から始まるただの文字として読む
      const next = src[j + 1]
      if (j < src.length && (next === undefined || next === "\t" || next === "\n")) {
        cell = quoted
        i = j + 1
        if (i >= src.length) break
        continue
      }
    }
    if (ch === "\t") {
      row.push(cell)
      cell = ""
    } else if (ch === "\n") {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ""
    } else cell += ch
    i++
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

// 下書きの行 row・列 col を左上に、セルの並び grid を右下へ貼る（列の定義は変えず、列より右にはみ出すセルは捨てる。
// 下にはみ出す行は行を足して入れ、MAX_ROWS を超える分は捨てる。セルは MAX_CELL_CHARS 字まで）。貼った範囲の行と列の数も返す
export function pasteCells(
  d: Draft,
  at: { row: number; col: number },
  grid: readonly (readonly string[])[],
): { draft: Draft; rows: number; cols: number } {
  const height = Math.min(grid.length, MAX_ROWS - at.row)
  const widest = grid.slice(0, Math.max(0, height)).reduce((w, r) => Math.max(w, r.length), 0)
  const width = Math.min(widest, d.columns.length - at.col)
  if (width <= 0 || height <= 0) return { draft: d, rows: 0, cols: 0 }
  const rows = [...d.rows]
  while (rows.length < at.row + height) rows.push({ cells: d.columns.map(blank) })
  for (let r = 0; r < height; r++) {
    const target = rows[at.row + r] as DraftRow
    const cells = [...target.cells]
    for (let c = 0; c < width; c++) {
      const text = grid[r]?.[c]
      if (text !== undefined) cells[at.col + c] = text.slice(0, MAX_CELL_CHARS)
    }
    rows[at.row + r] = { ...target, cells }
  }
  return { draft: { ...d, rows }, rows: height, cols: width }
}
