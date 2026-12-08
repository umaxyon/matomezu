// data-set の断りの文: 今の表に無い id・重ねて書いた id・props が名指す無い位置を、どの列・行・項目かで名指す

import { expect, test } from "bun:test"
import { DATA } from "../../../../web/src/plugins/page-types/data/chart/data"
import { sizedStore } from "../../../support"

type Store = ReturnType<typeof sizedStore>
// 断る形も渡すので、引数の型は見ない
const set = (store: Store, args: object) =>
  store.actions.perform("@matomezu/data:data-set", { item: "n1", ...args } as never, { page: "p1" })
const detail = (done: ReturnType<typeof set>) => (done.ok ? "" : (done as { detail?: string }).detail)

const MONTHS = {
  columns: [
    { name: "月", type: "text" },
    { name: "売上", type: "number" },
  ],
  rows: [{ cells: ["1月", 12] }, { cells: ["2月", 30] }],
}

// 表を入れたデータを置いたストアと、振った列と行の id
const withTable = () => {
  const store = sizedStore()
  store.actions.perform(
    "@matomezu/paper:item-place",
    { item: DATA.id, at: { x: 100, y: 100 }, props: {} },
    { page: "p1" },
  )
  const done = set(store, MONTHS) as unknown as { result: { columns: string[]; rows: string[] } }
  return { store, ...done.result }
}

test("今の表に無い列の id は、その列を名指して断る", () => {
  const { store } = withTable()
  expect(detail(set(store, { columns: [{ id: "x9", name: "月", type: "text" }], rows: [] }))).toBe(
    "column x9 is not in the table now",
  )
})

test("今の表に無い行の id は、その行を名指して断る", () => {
  const { store } = withTable()
  expect(detail(set(store, { ...MONTHS, rows: [{ id: "y9", cells: ["1月", 1] }] }))).toBe(
    "row y9 is not in the table now",
  )
})

test("重ねて書いた列の id は、その列を名指して断る", () => {
  const { store, columns } = withTable()
  const c = columns[0]
  const twice = [
    { id: c, name: "a", type: "text" },
    { id: c, name: "b", type: "text" },
  ]
  expect(detail(set(store, { columns: twice, rows: [] }))).toBe(`column ${c} is given twice`)
})

test("重ねて書いた行の id は、その行を名指して断る", () => {
  const { store, rows } = withTable()
  const r = rows[0]
  const twice = [
    { id: r, cells: ["1月", 1] },
    { id: r, cells: ["2月", 2] },
  ]
  expect(detail(set(store, { ...MONTHS, rows: twice }))).toBe(`row ${r} is given twice`)
})

test("props が無い列の位置を書けば、その項目と位置と列の数を名指して断る", () => {
  const { store } = withTable()
  expect(detail(set(store, { ...MONTHS, props: { view: "bar", x: 2 } }))).toBe(
    "props x names column 2 (from 0), but there are 2 columns",
  )
  expect(detail(set(store, { ...MONTHS, props: { series: [{ column: 5 }] } }))).toBe(
    "props series names column 5 (from 0), but there are 2 columns",
  )
  expect(detail(set(store, { columns: [], rows: [], props: { label: 0 } }))).toBe(
    "props label names column 0 (from 0), but there are 0 columns",
  )
})

test("props picked が無い行の位置を書けば、その位置と行の数を名指して断る", () => {
  const { store } = withTable()
  expect(detail(set(store, { ...MONTHS, props: { skip: "picked", picked: [0, 2] } }))).toBe(
    "props picked names row 2 (from 0), but there are 2 rows",
  )
})
