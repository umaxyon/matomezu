import { blank, type Draft } from "../../../../web/src/plugins/page-types/data/dataset/draft"

export function addRowForTest(d: Draft): Draft {
  const row = { cells: d.columns.map(blank) }
  return { ...d, rows: [...d.rows, row] }
}

export function setCellForTest(d: Draft, row: number, col: number, text: string): Draft {
  return {
    ...d,
    rows: d.rows.map((r, i) => (i === row ? { ...r, cells: r.cells.map((c, j) => (j === col ? text : c)) } : r)),
  }
}
