// データのダイアログの下書きの軸（page-types/data/draft.ts）のうち、data-chart.test が確かめていない所: 系列の上限、系列の描き方、確定できる軸か

import { expect, test } from "bun:test"
import {
  type AxesDraft,
  axesOk,
  axesProps,
  canSort,
  canSortBy,
  chooseChart,
  togglePicked,
  toggleValue,
  withView,
} from "../../../../web/src/plugins/page-types/data/chart/axes-draft"
import { MAX_SERIES } from "../../../../web/src/plugins/page-types/data/chart/chart"
import { type Draft, parseNumber } from "../../../../web/src/plugins/page-types/data/dataset/draft"

const axes = (over: Partial<AxesDraft> = {}): AxesDraft => ({
  view: "bar",
  x: 0,
  values: [1],
  looks: {},
  label: null,
  bar: "vertical",
  sort: "none",
  sortBy: null,
  crowd: "skip",
  skip: "even",
  picked: [],
  cardRow: null,
  cellVisuals: {},
  ...over,
})
const draft = (types: ("number" | "text")[]): Draft => ({
  columns: types.map((type, i) => ({ name: `c${i}`, type })),
  rows: [],
})

test("項目の文字を出す行の印は、入れ替えるたびに行の順に並ぶ", () => {
  expect(togglePicked(axes({ picked: [3] }), 1).picked).toEqual([1, 3])
  expect(togglePicked(axes({ picked: [1, 3] }), 1).picked).toEqual([3])
})

test("値の列は入れ替えられ、系列は 8 本まで。外すと並べ替えの基準だった列なら基準も外れ、列のほかの項目は開いている間は残る", () => {
  const on = toggleValue(axes({ values: [1], looks: { 1: { chart: "line" } } }), 2)
  expect(on).toMatchObject({ values: [1, 2], looks: { 1: { chart: "line" } } })
  const off = toggleValue(axes({ values: [1, 2], looks: { 1: { unit: "%" } }, sortBy: 1 }), 1)
  expect(off).toMatchObject({ values: [2], looks: { 1: { unit: "%" } }, sortBy: null })
  expect(axesProps(off).series).toEqual([{ column: 2 }])
  expect(axesProps(toggleValue(off, 1)).series).toEqual([{ column: 2 }, { column: 1, unit: "%" }])
  const full = axes({
    values: Array.from({ length: MAX_SERIES }, (_, i) => i + 1),
  })
  expect(toggleValue(full, 20)).toBe(full)
})

test("系列の描き方は、見た目の既定と違えば持ち、同じなら持たずに見た目に従う。ほかの項目は残る", () => {
  const line = chooseChart(axes({ values: [1, 2], looks: { 1: { unit: "%" } } }), 1, "line")
  expect(line.looks[1]).toEqual({ unit: "%", chart: "line" })
  expect(axesProps(line).series).toEqual([{ column: 1, chart: "line", unit: "%" }, { column: 2 }])
  expect(chooseChart(line, 1, "bar").looks[1]).toEqual({ unit: "%" })
  expect(chooseChart(axes({ view: "line", values: [1, 2] }), 2, "line").looks[2]).toEqual({})
})

test("ダイアログで見た目を変えても、選んだ描き方は残り、持たない系列は変えた先の見た目に従う", () => {
  const chosen = chooseChart(axes({ values: [1, 2] }), 2, "line")
  const asLine = withView(chosen, draft(["text", "number", "number"]), "line")
  expect(axesProps(asLine).series).toEqual([{ column: 1 }, { column: 2, chart: "line" }])
})

test("軸が足りているのは、表か、X と値があって値が数の列のとき。散布図は X も数の列", () => {
  const d = draft(["text", "number", "number"])
  expect(axesOk(axes({ view: "table", x: null, values: [] }), d)).toBe(true)
  expect(axesOk(axes({ x: 0, values: [1] }), d)).toBe(true)
  expect(axesOk(axes({ x: null, values: [1] }), d)).toBe(false)
  expect(axesOk(axes({ x: 0, values: [] }), d)).toBe(false)
  expect(axesOk(axes({ x: 0, values: [0] }), d)).toBe(false)
  expect(axesOk(axes({ view: "scatter", x: 0, values: [1] }), d)).toBe(false)
  expect(axesOk(axes({ view: "scatter", x: 1, values: [2] }), d)).toBe(true)
})

test("見た目をグラフにするとき、数の列が無ければ値は空のまま、列がまったく無ければ X も選ばない", () => {
  const none = axes({ view: "table", x: null, values: [] })
  expect(withView(none, draft(["text"]), "bar")).toMatchObject({ x: 0, values: [] })
  expect(withView(none, draft([]), "bar")).toMatchObject({ x: null, values: [] })
})

test("数として読める文字は前後の空白を除いて数にし、空や数でなければ null", () => {
  expect(parseNumber(" 12.5 ")).toBe(12.5)
  expect(parseNumber("")).toBeNull()
  expect(parseNumber("  ")).toBeNull()
  expect(parseNumber("abc")).toBeNull()
  expect(parseNumber("Infinity")).toBeNull()
})

test("棒の並べ方は折れ線に替えても残り、折れ線だけの間は選べない。棒を重ねるか棒に戻すと選べる", () => {
  const d = draft(["text", "number", "number"])
  const bar = axes({ view: "bar", x: 0, values: [1, 2], sort: "desc" })
  const line = withView(bar, d, "line")
  expect([canSort(bar), canSort(line)]).toEqual([true, false])
  expect(axesProps(line).sort).toBe("desc")
  expect(canSort(axes({ ...line, looks: { 2: { chart: "bar" } } }))).toBe(true)
  expect(canSort(withView(line, d, "bar"))).toBe(true)
  expect(canSort(axes({ view: "bar", values: [] }))).toBe(true)
})

test("並べる値は、値が 2 つ以上あり、項目を並べるか出す文字を多い順にしたときに選べる", () => {
  const line = axes({ view: "line", x: 0, values: [1, 2], sort: "desc" })
  expect(canSortBy(line)).toBe(false)
  expect(canSortBy({ ...line, skip: "top" })).toBe(true)
  expect(canSortBy({ ...line, skip: "top", values: [1] })).toBe(false)
  expect(canSortBy({ ...line, view: "bar" })).toBe(true)
  expect(canSortBy({ ...line, view: "bar", sort: "none" })).toBe(false)
  expect(canSortBy({ ...line, view: "pie", skip: "top" })).toBe(false)
})
