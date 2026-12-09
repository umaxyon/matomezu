// データの編集の下書き（page-types/data/draft.ts）のうち、表計算のように打つ所: 数の読み方（3 桁の区切り）・空を 0 にする列・行の挿し込み・列の設定の当てはめ・
// タブ区切りの読み取り（表の文字 tableText と往復する）と貼り付け

import { expect, test } from "bun:test"
import { type AxesDraft, applyColumns, axesWithRow } from "../../../../web/src/plugins/page-types/data/chart/axes-draft"
import { tableText } from "../../../../web/src/plugins/page-types/data/chart/data"
import {
  cellOk,
  type Draft,
  draftArgs,
  insertRow,
  parseNumber,
  parseTsv,
  pasteCells,
  pasteInCell,
} from "../../../../web/src/plugins/page-types/data/dataset/draft"
import { MAX_CELL_CHARS, MAX_ROWS } from "../../../../web/src/plugins/page-types/data/dataset/table"

const axes = (over: Partial<AxesDraft> = {}): AxesDraft => ({
  view: "bar",
  x: 0,
  values: [1],
  charts: [undefined],
  label: null,
  bar: "vertical",
  sort: "none",
  sortBy: null,
  crowd: "skip",
  skip: "even",
  picked: [],
  ...over,
})

const draft = (): Draft => ({
  columns: [
    { id: "c0", name: "name", type: "text" },
    { id: "c1", name: "n", type: "number" },
    { id: "c2", name: "m", type: "number", required: true },
  ],
  rows: [
    { id: "r0", cells: ["a", "1", "2"] },
    { id: "r1", cells: ["b", "3", "4"] },
  ],
})

test("3 桁ごとのカンマだけを区切りと読み、ほかのカンマ・% ・通貨の印は数でない", () => {
  expect(parseNumber("1,234")).toBe(1234)
  expect(parseNumber("-12,345.5")).toBe(-12345.5)
  expect(parseNumber("1,234,567")).toBe(1234567)
  expect(parseNumber("12,34")).toBeNull()
  expect(parseNumber("1,2345")).toBeNull()
  expect(parseNumber("12%")).toBeNull()
  expect(parseNumber("¥100")).toBeNull()
})

test("空のセルは、空を 0 にする数の列では決められて 0 になり、しない列では決められない", () => {
  const d = draft()
  expect(cellOk(d.columns[1], "")).toBe(true)
  expect(cellOk(d.columns[2], " ")).toBe(false)
  expect(cellOk(d.columns[0], "")).toBe(true)
  const zero: Draft = { ...d, rows: [{ cells: ["a", "", "1"] }] }
  expect(draftArgs(zero)?.rows[0]?.cells).toEqual(["a", 0, 1])
  expect(draftArgs({ ...d, rows: [{ cells: ["a", "1", ""] }] })).toBeNull()
  expect(draftArgs(d)?.columns[2]).toEqual({ id: "c2", name: "m", type: "number", required: true })
})

test("行を挿すと、空を 0 にする列は 0、しない列は空で始まり、後ろの行の印が 1 つ下がる", () => {
  expect(insertRow(draft(), 1).rows.map(r => r.cells)).toEqual([
    ["a", "1", "2"],
    ["", "0", ""],
    ["b", "3", "4"],
  ])
  expect(axesWithRow(axes({ picked: [0, 1, 3] }), 1).picked).toEqual([0, 2, 4])
  const full: Draft = { ...draft(), rows: Array.from({ length: MAX_ROWS }, () => ({ cells: ["", "0", "0"] })) }
  expect(insertRow(full, 0).rows.length).toBe(MAX_ROWS)
})

test("列の設定を当てはめると、並べ替えた列にセルと id と軸が付いていき、消した列の軸は外れる", () => {
  const done = applyColumns(draft(), axes({ x: 0, values: [1, 2], charts: [undefined, "line"], sortBy: 2 }), [
    { from: 2, name: "M", type: "number" },
    { from: null, name: "new", type: "number" },
    { from: 0, name: "name", type: "text" },
  ])
  if ("why" in done) throw new Error("refused")
  expect(done.draft.columns).toEqual([
    { id: "c2", name: "M", type: "number" },
    { name: "new", type: "number" },
    { id: "c0", name: "name", type: "text" },
  ])
  expect(done.draft.rows.map(r => [r.id, r.cells])).toEqual([
    ["r0", ["2", "0", "a"]],
    ["r1", ["4", "0", "b"]],
  ])
  expect(done.axes).toMatchObject({ x: 2, values: [0], charts: ["line"], sortBy: 0 })
})

test("列の設定で、数として読めないセルのある文字の列を数の列にはできない（その列の位置を返す）", () => {
  const plan = [
    { from: 1, name: "n", type: "number" as const },
    { from: 0, name: "name", type: "number" as const },
  ]
  expect(applyColumns(draft(), axes(), plan)).toEqual({ at: 1, why: "not-numbers" })
  const numbers: Draft = { ...draft(), rows: [{ cells: ["1,000", "1", "2"] }] }
  expect("why" in applyColumns(numbers, axes(), plan)).toBe(false)
})

test("行があるうちは、空を許さない列を足せない（行が無ければ足せる）", () => {
  const plan = [
    { from: 0, name: "name", type: "text" as const },
    { from: null, name: "n", type: "number" as const, required: true as const },
  ]
  expect(applyColumns(draft(), axes(), plan)).toEqual({ at: 1, why: "needs-cells" })
  expect("why" in applyColumns({ ...draft(), rows: [] }, axes(), plan)).toBe(false)
})

test("数の列を文字の列にすると、値の列から外れる。列を全部消すと行も消える", () => {
  const done = applyColumns(draft(), axes({ values: [1] }), [
    { from: 0, name: "name", type: "text" },
    { from: 1, name: "n", type: "text" },
  ])
  if ("why" in done) throw new Error("refused")
  expect(done.axes.values).toEqual([])
  const none = applyColumns(draft(), axes(), [])
  if ("why" in none) throw new Error("refused")
  expect(none.draft).toEqual({ columns: [], rows: [] })
})

test('タブ区切りを読む: 末尾の改行、CRLF、囲んだセルの中の改行・タブ・""、区切りの無い 1 つの値', () => {
  expect(parseTsv("a\tb\n1\t2\n")).toEqual([
    ["a", "b"],
    ["1", "2"],
  ])
  expect(parseTsv("a\tb\r\n1\t2")).toEqual([
    ["a", "b"],
    ["1", "2"],
  ])
  expect(parseTsv('"x\ny"\t"say ""hi"""\t"a\tb"\n')).toEqual([["x\ny", 'say "hi"', "a\tb"]])
  expect(parseTsv('5" tall\tz')).toEqual([['5" tall', "z"]])
  expect(parseTsv("42")).toEqual([["42"]])
  expect(parseTsv("")).toEqual([])
  expect(parseTsv("a\t\n\tb")).toEqual([
    ["a", ""],
    ["", "b"],
  ])
})

test("表の文字（tableText）を読むと、列の名前の行とセルの並びに戻る", () => {
  const table = {
    columns: [
      { id: "c0", name: "name", type: "text" as const },
      { id: "c1", name: "n", type: "number" as const },
    ],
    rows: [
      { id: "r0", cells: ["a b", 1.5] },
      { id: "r1", cells: ["", -2] },
    ],
  }
  expect(parseTsv(tableText(table))).toEqual([
    ["name", "n"],
    ["a b", "1.5"],
    ["", "-2"],
  ])
})

test("貼り付けは選んだセルから右下へ: 列より右は捨て、下は行を足し、MAX_ROWS を超える分は捨てる", () => {
  const done = pasteCells(draft(), { row: 1, col: 1 }, [
    ["10", "20", "x"],
    ["30", "40"],
  ])
  expect(done.draft.rows.map(r => r.cells)).toEqual([
    ["a", "1", "2"],
    ["b", "10", "20"],
    ["", "30", "40"],
  ])
  expect(done.draft.rows[1]?.id).toBe("r1")
  expect([done.rows, done.cols]).toEqual([2, 2])
  const one = pasteCells(draft(), { row: 0, col: 0 }, [["z"]])
  expect(one.draft.rows[0]?.cells).toEqual(["z", "1", "2"])
  const many = pasteCells(
    draft(),
    { row: 1, col: 0 },
    Array.from({ length: MAX_ROWS + 5 }, () => ["q"]),
  )
  expect(many.draft.rows.length).toBe(MAX_ROWS)
  expect(many.rows).toBe(MAX_ROWS - 1)
})

test("入っているセルに貼ると、選んだ所を替え、タブと改行は空白になる", () => {
  expect(pasteInCell("abcd", 1, 3, "x\ty\r\nz")).toEqual({ text: "ax y zd", caret: 6 })
  expect(pasteInCell("ab", 2, 2, "c")).toEqual({ text: "abc", caret: 3 })
  const long = pasteInCell("ab", 1, 1, "x".repeat(MAX_CELL_CHARS))
  expect([long.text.length, long.caret]).toEqual([MAX_CELL_CHARS, MAX_CELL_CHARS])
})
