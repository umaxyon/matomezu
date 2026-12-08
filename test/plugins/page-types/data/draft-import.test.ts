// 表のインポート（page-types/data/importing.ts）: 取り込む表の上限と埋め、型の推し量り、列の初め（1 行目を列の名前にするか）、取り込んだ下書きと軸、CSV の読み

import { expect, test } from "bun:test"
import type { AxesDraft } from "../../../../web/src/plugins/page-types/data/chart/axes-draft"
import { importedAxes } from "../../../../web/src/plugins/page-types/data/chart/axes-draft"
import { type Draft, parseSeparated } from "../../../../web/src/plugins/page-types/data/dataset/draft"
import {
  decodeTableFile,
  fileSeparator,
  guessType,
  importColumns,
  importedDraft,
  importSource,
} from "../../../../web/src/plugins/page-types/data/dataset/importing"
import { MAX_CELL_CHARS, MAX_COLUMNS, MAX_ROWS } from "../../../../web/src/plugins/page-types/data/dataset/table"

const untitled = (n: number) => `列 ${n}`
const axes = (over: Partial<AxesDraft> = {}): AxesDraft => ({
  view: "bar",
  x: 0,
  values: [1],
  charts: ["line"],
  label: null,
  bar: "vertical",
  sort: "desc",
  sortBy: 1,
  crowd: "skip",
  skip: "picked",
  picked: [0, 2],
  ...over,
})
const before: Draft = {
  columns: [
    { id: "m", name: "月", type: "text" },
    { id: "s", name: "売上", type: "number", required: true },
  ],
  rows: [{ id: "r1", cells: ["4月", "10"] }],
}

test("1 行目を列の名前にすると、1 行目は名前になり行に入らない。短い行は空のセルで埋める", () => {
  const src = importSource(
    [
      [" 月 ", "売上", "件数"],
      ["4月", "1,200"],
      ["5月", "980", "3"],
    ],
    true,
  )
  expect(src.names).toEqual(["月", "売上", "件数"])
  expect(src.rows).toEqual([
    ["4月", "1,200", ""],
    ["5月", "980", "3"],
  ])
  expect(src.width).toBe(3)
  expect(src.dropped).toEqual({ rows: 0, columns: 0, cells: 0 })
  expect(importSource([["a", "b"]], false)).toMatchObject({ names: null, rows: [["a", "b"]] })
})

test("上限を超える行・列と、上限より後ろの字は捨て、その数を返す", () => {
  const wide = Array.from({ length: MAX_COLUMNS + 2 }, (_, i) => String(i))
  const long = "x".repeat(MAX_CELL_CHARS + 1)
  const grid = [wide, ...Array.from({ length: MAX_ROWS + 3 }, () => [long, "1"])]
  const src = importSource(grid, true)
  expect(src.width).toBe(MAX_COLUMNS)
  expect(src.rows.length).toBe(MAX_ROWS)
  expect(src.rows[0]?.[0]?.length).toBe(MAX_CELL_CHARS)
  expect(src.dropped).toEqual({ rows: 3, columns: 2, cells: MAX_ROWS })
})

test("型の推し量り: 空でないセルがどれも数なら数。混ざった列と、全部が空の列は文字", () => {
  const rows = [
    ["1,200", "a", "", "1"],
    ["", "2", "", "x"],
  ]
  expect(guessType(rows, 0)).toBe("number")
  expect(guessType(rows, 1)).toBe("text")
  expect(guessType(rows, 2)).toBe("text")
  expect(guessType(rows, 3)).toBe("text")
})

test("1 行目を列の名前にすると、列は全部データから作る（名前が空なら「列 N」、型は推し量り、id は持たない）", () => {
  const src = importSource(
    [
      ["名", "", "c"],
      ["x", "1", "2"],
    ],
    true,
  )
  expect(importColumns(before, src, untitled)).toEqual([
    { name: "名", type: "text" },
    { name: "列 2", type: "number" },
    { name: "c", type: "number" },
  ])
})

test("1 行目を列の名前にしないと、今ある列の位置は今の列のまま。足りない列は「列 N」で足し、余る列は無くなる", () => {
  expect(importColumns(before, importSource([["x", "y", "3"]], false), untitled)).toEqual([
    { id: "m", name: "月", type: "text" },
    { id: "s", name: "売上", type: "number", required: true },
    { name: "列 3", type: "number" },
  ])
  expect(importColumns(before, importSource([["x"]], false), untitled)).toEqual([{ id: "m", name: "月", type: "text" }])
})

test("取り込んだ下書きは、行を全部入れ替え（行の id は持たない）、文字の列は空を 0 にするかを持たない", () => {
  const src = importSource([["a", ""]], false)
  const d = importedDraft(src, [
    { id: "m", name: "月", type: "text", required: true },
    { name: "n", type: "number", required: true },
  ])
  expect(d).toEqual({
    columns: [
      { id: "m", name: "月", type: "text" },
      { name: "n", type: "number", required: true },
    ],
    rows: [{ cells: ["a", ""] }],
  })
})

test("取り込んだあとの軸: 同じ位置に同じ列が残れば保ち、行の印は外す", () => {
  const after = importedDraft(importSource([["6月", "5"]], false), before.columns)
  const a = importedAxes(axes(), before, after)
  expect(a).toMatchObject({ x: 0, values: [1], charts: ["line"], sortBy: 1, picked: [], sort: "desc", skip: "picked" })
})

test("取り込んだあとの軸: 列を作り直したら、古い位置を指さず、見た目に合う既定の列を選び直す", () => {
  const src = importSource(
    [
      ["n", "a", "b"],
      ["1", "x", "2"],
    ],
    true,
  )
  const after = importedDraft(src, importColumns(before, src, untitled))
  const a = importedAxes(axes({ x: 1, values: [0] }), before, after)
  expect(a).toMatchObject({ view: "bar", x: 0, values: [2], charts: [undefined], sortBy: null, picked: [] })
  // 散布図は X も数の列
  const s = importedAxes(axes({ view: "scatter" }), before, after)
  expect(after.columns[s.x as number]?.type).toBe("number")
  // 数の列のまま残らない値は外す
  const typed = importedDraft(importSource([["a", "b"]], false), [
    before.columns[0] as Draft["columns"][number],
    { id: "s", name: "売上", type: "text" },
  ])
  expect(importedAxes(axes(), before, typed).values).not.toContain(1)
})

test("CSV は区切りがカンマで、囲んだセルの中のカンマと改行を読む", () => {
  expect(parseSeparated('a,"b,c"\n"x\ny",2\n', ",")).toEqual([
    ["a", "b,c"],
    ["x\ny", "2"],
  ])
  expect(fileSeparator("data.CSV")).toBe(",")
  expect(fileSeparator("data.tsv")).toBe("\t")
  expect(fileSeparator("data.txt")).toBe("\t")
})

test("ファイルの文字は UTF-8（BOM は除く）、読めなければ Shift_JIS として読む", () => {
  const utf8 = new TextEncoder().encode("\uFEFF月,売上")
  expect(decodeTableFile(utf8.buffer as ArrayBuffer)).toBe("月,売上")
  // 「月」の Shift_JIS は 0x8C 0x8E
  const sjis = new Uint8Array([0x8c, 0x8e, 0x2c, 0x31])
  expect(decodeTableFile(sjis.buffer)).toBe("月,1")
})
