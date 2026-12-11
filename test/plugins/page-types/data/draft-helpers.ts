import { blank, type Draft } from "../../../../web/src/plugins/page-types/data/dataset/draft"
import { MAX_ROWS } from "../../../../web/src/plugins/page-types/data/dataset/table"

export function addRowForTest(d: Draft): Draft {
  return insertRowForTest(d, d.rows.length)
}

// 行の位置 at に、空の行を挿す（後ろの行は 1 つずつ下がる。MAX_ROWS を超えるなら挿さない）
export function insertRowForTest(d: Draft, at: number): Draft {
  if (d.rows.length >= MAX_ROWS) return d
  const row = { cells: d.columns.map(blank) }
  return { ...d, rows: [...d.rows.slice(0, at), row, ...d.rows.slice(at)] }
}

export function setCellForTest(d: Draft, row: number, col: number, text: string): Draft {
  return {
    ...d,
    rows: d.rows.map((r, i) => (i === row ? { ...r, cells: r.cells.map((c, j) => (j === col ? text : c)) } : r)),
  }
}
