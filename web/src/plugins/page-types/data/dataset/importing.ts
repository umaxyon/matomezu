// 表のインポート: 貼った表やファイルの表（区切りの文字で読んだセルの並び）から、データの編集の下書きの列と行を作る。
// 1 行目を列の名前にするなら、列の定義は全部捨ててデータから作る。しないなら、今ある列の位置には今の列（id・名前・型・空を 0 にするか）を残し、
// 足りない列は足し、余る列は消す。行は全部入れ替える

import { type AxesDraft, withView } from "../chart/axes-draft"
import { type Draft, type DraftColumn, parseNumber } from "./draft"
import { type ColumnType, MAX_CELL_CHARS, MAX_COLUMNS, MAX_ROWS } from "./table"

// 取り込む表: 列の名前（1 行目を列の名前にしないときは null）と行のセル（どの行も width 個に揃える）。上限を超えて捨てた物の数
export interface ImportSource {
  names: string[] | null
  rows: string[][]
  width: number
  dropped: {
    rows: number // MAX_ROWS より下の行
    columns: number // MAX_COLUMNS より右の列
    cells: number // MAX_CELL_CHARS より後ろの字を捨てたセル
  }
}

// セルの並び grid を、取り込む表にする（header なら 1 行目は列の名前。短い行は空のセルで埋める）
export function importSource(grid: readonly (readonly string[])[], header: boolean): ImportSource {
  const body = header ? grid.slice(1) : grid
  const widest = grid.reduce((w, r) => Math.max(w, r.length), 0)
  const width = Math.min(widest, MAX_COLUMNS)
  let cut = 0
  const fit = (r: readonly string[]) =>
    Array.from({ length: width }, (_, i) => {
      const text = r[i] ?? ""
      if (text.length <= MAX_CELL_CHARS) return text
      cut++
      return text.slice(0, MAX_CELL_CHARS)
    })
  const names = header ? fit(grid[0] ?? []).map(n => n.trim()) : null
  const rows = body.slice(0, MAX_ROWS).map(fit)
  return {
    names,
    rows,
    width,
    dropped: { rows: Math.max(0, body.length - MAX_ROWS), columns: widest - width, cells: cut },
  }
}

// 列 col の型の推し量り: 空でないセルがあり、どれも数として読めれば数。ほかは文字（全部が空の列も、空を 0 にしない設定で列ごと誤りにならないよう文字）
export function guessType(rows: readonly (readonly string[])[], col: number): ColumnType {
  const filled = rows.map(r => r[col] ?? "").filter(text => text.trim() !== "")
  return filled.length > 0 && filled.every(text => parseNumber(text) !== null) ? "number" : "text"
}

// 取り込む表の列の初め（プレビューで型と空を 0 にするかを選ぶ前）。untitled(n) は名前の無い n 列目の名前。
// 1 行目を列の名前にするなら、名前は 1 行目（空なら untitled）で、型は推し量る。しないなら、今ある列の位置は今の列のまま、足りない列は untitled で型は推し量る
export function importColumns(before: Draft, src: ImportSource, untitled: (n: number) => string): DraftColumn[] {
  return Array.from({ length: src.width }, (_, i) => {
    const kept = src.names === null ? before.columns[i] : undefined
    if (kept) return { ...kept }
    const name = src.names?.[i] || untitled(i + 1)
    return { name, type: guessType(src.rows, i) }
  })
}

// 取り込んだ下書き: 列は columns（プレビューで選んだ型と空を 0 にするか。空を 0 にするかは数の列だけ持つ）、行は取り込む表の行
export const importedDraft = (src: ImportSource, columns: readonly DraftColumn[]): Draft => ({
  columns: columns.map(({ required, ...c }) => (c.type === "number" && required === true ? { ...c, required } : c)),
  rows: src.rows.map(cells => ({ cells })),
})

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

// ファイルの文字: UTF-8 として読めなければ Shift_JIS（日本語の Excel が書く CSV）として読む。頭の BOM は除く
export function decodeTableFile(bytes: ArrayBuffer): string {
  let text: string
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    text = new TextDecoder("shift_jis").decode(bytes)
  }
  return text.startsWith("\uFEFF") ? text.slice(1) : text
}

// ファイルの区切りの文字: 名前が .tsv か .txt ならタブ、ほかはカンマ
export const fileSeparator = (name: string): "\t" | "," => (/\.(tsv|txt)$/i.test(name) ? "\t" : ",")
