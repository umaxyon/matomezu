// データ（@matomezu/data）: 図面に置くと表の無いまま置かれ、data-set で表を丸ごと入れ替える。列は数か文字の型を持ち、セルは列の型に合わなければ断る

import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import { shapesOf } from "../../../../web/src/core/placed"
import type { Book } from "../../../../web/src/core/schema/book"
import { paperSize } from "../../../../web/src/plugins/base"
import { shapesText } from "../../../../web/src/plugins/base/text/shape-text"
import { toolboxOf } from "../../../../web/src/plugins/base/toolbox/toolbox"
import { DATA, DATA_MIN, DATA_SIZE } from "../../../../web/src/plugins/page-types/data/chart/data"
import { ROW_HEIGHT, TABLE_LOOK, tableSize } from "../../../../web/src/plugins/page-types/data/chart/size"
import { addRow, type Draft, draftArgs, setCell } from "../../../../web/src/plugins/page-types/data/dataset/draft"
import type { Table } from "../../../../web/src/plugins/page-types/data/dataset/table"
import { CORE_CATALOG, sizedStore, CORE_CATALOG as TEXT_CATALOG } from "../../../support"

const ready = () => sizedStore()
type Store = ReturnType<typeof ready>
const book = (store: Store) => store.state.getState().books.b1 as Book
const at = (store: Store, id: string) =>
  shapesOf(pagesOf(book(store))[0]!).find(i => i.id === id) as unknown as Record<string, unknown>
const place = (store: Store) =>
  store.actions.perform(
    "@matomezu/paper:item-place",
    { item: DATA.id, at: { x: 100, y: 100 }, props: {} },
    { page: "p1" },
  )
// 断る形も渡すので、引数の型は見ない
const set = (store: Store, args: { columns: unknown[]; rows: unknown[] }) =>
  store.actions.perform("@matomezu/data:data-set", { item: "n1", ...args } as never, { page: "p1" })

const MONTHS = {
  columns: [
    { name: "月", type: "text" },
    { name: "売上", type: "number" },
  ],
  rows: [{ cells: ["1月", 12] }, { cells: ["2月", 30] }],
}

test("図面のツールボックスに、リストの次にデータのボタンが出る", () => {
  expect(toolboxOf(CORE_CATALOG, "@matomezu/drawing:drawing", "items")).toEqual([
    "@matomezu/box:shape-nest-box",
    "@matomezu/list:shape-list",
    DATA.id,
  ])
})

test("置いたデータは表を持たず、見た目は表で、置いたときの大きさ", () => {
  const store = ready()
  expect(place(store).ok).toBe(true)
  const data = at(store, "n1")
  expect(data).toMatchObject({ item: DATA.id, w: DATA_SIZE.w, h: DATA_SIZE.h, props: { view: "table" } })
  expect(data.table).toBeUndefined()
})

test("data-set: 空を許さない（required）は数の列で残り、文字の列や true でない値は断る", () => {
  const store = ready()
  place(store)
  const required = { name: "売上", type: "number", required: true }
  expect(set(store, { ...MONTHS, columns: [MONTHS.columns[0], required] }).ok).toBe(true)
  expect((at(store, "n1").table as { columns: unknown[] }).columns[1]).toMatchObject(required)
  expect(set(store, { ...MONTHS, columns: [{ ...MONTHS.columns[0], required: true }, required] }).ok).toBe(false)
  expect(set(store, { ...MONTHS, columns: [MONTHS.columns[0], { ...required, required: false }] }).ok).toBe(false)
})

test("data-set は表を丸ごと入れ替え、列と行に id を振って返す。id を書いた列と行は、その id を保つ", () => {
  const store = ready()
  place(store)
  const first = set(store, MONTHS)
  expect(first.ok).toBe(true)
  const ids = (first as unknown as { result: { columns: string[]; rows: string[] } }).result
  expect(ids.columns).toHaveLength(2)
  expect(ids.rows).toHaveLength(2)
  expect(at(store, "n1").table).toEqual({
    columns: [
      { id: ids.columns[0], name: "月", type: "text" },
      { id: ids.columns[1], name: "売上", type: "number" },
    ],
    rows: [
      { id: ids.rows[0], cells: ["1月", 12] },
      { id: ids.rows[1], cells: ["2月", 30] },
    ],
  })
  // 売上の列の名前を変え、1 行目を消して 1 行足す
  const second = set(store, {
    columns: [
      { id: ids.columns[0], name: "月", type: "text" },
      { id: ids.columns[1], name: "売上（万円）", type: "number" },
    ],
    rows: [{ id: ids.rows[1], cells: ["2月", 31] }, { cells: ["3月", 0] }],
  })
  expect(second.ok).toBe(true)
  const table = at(store, "n1").table as { columns: { id: string; name: string }[]; rows: { id: string }[] }
  expect(table.columns.map(c => c.id)).toEqual(ids.columns)
  expect(table.columns[1]!.name).toBe("売上（万円）")
  expect(table.rows[0]!.id).toBe(ids.rows[1]!)
  expect(new Set([...ids.columns, ...ids.rows, table.rows[1]!.id, "n1"]).size).toBe(6)
})

test("data-set は、セルが列の数と型に合わない・今の表に無い id を書いた・同じ id を 2 度書いたなら断る", () => {
  const store = ready()
  place(store)
  const cols = MONTHS.columns
  expect(set(store, { columns: cols, rows: [{ cells: ["1月", "12"] }] }).ok).toBe(false) // 数の列に文字
  expect(set(store, { columns: cols, rows: [{ cells: [1, 12] }] }).ok).toBe(false) // 文字の列に数
  expect(set(store, { columns: cols, rows: [{ cells: ["1月"] }] }).ok).toBe(false) // セルが足りない
  expect(set(store, { columns: cols, rows: [{ cells: ["1月", 12, 3] }] }).ok).toBe(false) // セルが多い
  expect(set(store, { columns: cols, rows: [{ cells: ["1月", null] }] }).ok).toBe(false) // 空のセル
  expect(set(store, { columns: [{ id: "x9", name: "月", type: "text" }], rows: [] }).ok).toBe(false) // 無い id
  expect(at(store, "n1").table).toBeUndefined()
  const ok = set(store, MONTHS) as unknown as { result: { columns: string[] } }
  const c = ok.result.columns[0]
  expect(
    set(store, {
      columns: [
        { id: c, name: "a", type: "text" },
        { id: c, name: "b", type: "text" },
      ],
      rows: [],
    }).ok,
  ).toBe(false)
})

test("data-set は、列 30・行 1000・文字のセル 200 字を超える表を断り、ちょうどなら通す", () => {
  const store = ready()
  place(store)
  const column = (i: number) => ({ name: `c${i}`, type: "number" })
  const wide = (n: number) => ({ columns: Array.from({ length: n }, (_, i) => column(i)), rows: [] })
  expect(set(store, wide(31)).ok).toBe(false)
  expect(set(store, wide(30)).ok).toBe(true)
  const tall = (n: number) => ({ columns: [column(0)], rows: Array.from({ length: n }, (_, i) => ({ cells: [i] })) })
  expect(set(store, tall(1001)).ok).toBe(false)
  expect(set(store, tall(1000)).ok).toBe(true)
  const text = (n: number) => ({ columns: [{ name: "t", type: "text" }], rows: [{ cells: ["あ".repeat(n)] }] })
  expect(set(store, text(201)).ok).toBe(false)
  expect(set(store, text(200)).ok).toBe(true)
})

test("列の無い data-set は表を消して No Data に戻す（行だけ書けば断る）", () => {
  const store = ready()
  place(store)
  set(store, MONTHS)
  expect(set(store, { columns: [], rows: [{ cells: [] }] }).ok).toBe(false)
  expect(set(store, { columns: [], rows: [] }).ok).toBe(true)
  expect(at(store, "n1").table).toBeUndefined()
})

test("data-set はデータでない形には断る", () => {
  const store = ready()
  store.actions.perform(
    "@matomezu/paper:item-place",
    { item: "@matomezu/list:shape-list", at: { x: 100, y: 100 }, props: {} },
    { page: "p1" },
  )
  expect(set(store, MONTHS).ok).toBe(false)
})

test("表の見た目なら、data-set は表が全部見える大きさに合わせ、紙の端で止める。グラフの見た目なら大きさを変えない", () => {
  const store = ready()
  place(store)
  set(store, MONTHS)
  const table = at(store, "n1").table as Table
  expect(at(store, "n1")).toMatchObject(tableSize(table))
  // 行が増えると縦に伸びる（3 行なら 4 行ぶんの高さと罫線 3 本）
  const many = { columns: MONTHS.columns, rows: Array.from({ length: 3 }, (_, i) => ({ cells: [`${i + 1}月`, i] })) }
  set(store, many)
  expect(at(store, "n1").h).toBe(Math.max(4 * ROW_HEIGHT + 3 * TABLE_LOOK.rule + 2 * TABLE_LOOK.border, DATA_MIN.h))
  // 紙からはみ出すほどの行は、紙の端で止める
  const tall = { columns: MONTHS.columns, rows: Array.from({ length: 200 }, (_, i) => ({ cells: [`${i}`, i] })) }
  expect(set(store, tall).ok).toBe(true)
  const placed = at(store, "n1") as { y: number; h: number }
  const paper = paperSize(CORE_CATALOG, pagesOf(book(store))[0]!)!
  expect(placed.h).toBeLessThan(tableSize(at(store, "n1").table as Table).h)
  expect(placed.y + placed.h).toBe(paper.h)
  // グラフの見た目では、表を入れ替えても大きさはそのまま
  store.actions.perform("@matomezu/paper:item-update", { item: "n1", props: { view: "bar" } }, { page: "p1" })
  const before = at(store, "n1") as { w: number; h: number }
  set(store, MONTHS)
  expect(at(store, "n1")).toMatchObject({ w: before.w, h: before.h })
})

// 表と一緒に、見た目・文字・軸を書く（軸の列と選んだ行は、columns・rows の位置）
const SALES = {
  columns: [...MONTHS.columns, { name: "利益", type: "number" }],
  rows: [{ cells: ["1月", 12, 3] }, { cells: ["2月", 30, 8] }],
}

test("data-set の props は、見た目・文字・軸を表と一緒に変え、位置で書いた列と行を振った id に直す", () => {
  const store = ready()
  place(store)
  const done = set(store, {
    ...SALES,
    props: {
      view: "bar",
      caption: "売上",
      textAt: "bottom",
      x: 0,
      series: [{ column: 1 }, { column: 2, chart: "line" }],
      sortBy: 2,
      skip: "picked",
      picked: [1],
    },
  } as never)
  expect(done.ok).toBe(true)
  const { columns, rows } = (done as unknown as { result: { columns: string[]; rows: string[] } }).result
  expect(at(store, "n1").props).toMatchObject({
    view: "bar",
    caption: "売上",
    textAt: "bottom",
    x: columns[0],
    series: [{ column: columns[1] }, { column: columns[2], chart: "line" }],
    sortBy: columns[2],
    skip: "picked",
    picked: [rows[1]],
  })
  // null は消す（書かなかった項目はそのまま）
  expect(set(store, { ...SALES, props: { sortBy: null, picked: null } } as never).ok).toBe(true)
  const props = at(store, "n1").props as Record<string, unknown>
  expect(props.sortBy).toBeUndefined()
  expect(props.picked).toBeUndefined()
  expect(props).toMatchObject({ view: "bar", caption: "売上" })
})

test("data-set の props が無い位置を書いたか、項目の形に合わなければ断り、表も項目も変えない", () => {
  const store = ready()
  place(store)
  set(store, MONTHS)
  const before = at(store, "n1")
  expect(set(store, { ...MONTHS, props: { view: "bar", x: 2 } } as never).ok).toBe(false)
  expect(set(store, { ...MONTHS, props: { series: [{ column: 5 }] } } as never).ok).toBe(false)
  expect(set(store, { ...MONTHS, props: { skip: "picked", picked: [2] } } as never).ok).toBe(false)
  expect(set(store, { ...MONTHS, props: { view: "map" } } as never).ok).toBe(false)
  // 列の無い表（No Data に戻す）では、どの位置も無い
  expect(set(store, { columns: [], rows: [], props: { x: 0 } } as never).ok).toBe(false)
  expect(at(store, "n1")).toEqual(before)
})

test("編集のダイアログの確定（表と見た目と軸の data-set 1 回）は、元に戻す 1 回で、表を入れる前に戻る", async () => {
  const store = ready()
  place(store)
  await Promise.resolve()
  const before = at(store, "n1")
  expect(
    set(store, { ...SALES, props: { view: "line", caption: "売上", x: 0, series: [{ column: 1 }] } } as never).ok,
  ).toBe(true)
  await Promise.resolve()
  expect(store.actions.command("s1", "@matomezu/base:undo")).toBe(true)
  expect(at(store, "n1")).toEqual(before)
})

test("下書き: 足した行の数の列のセルは 0、数でない文字のセルがあれば確定できない", () => {
  let d: Draft = {
    columns: [
      { name: "月", type: "text" },
      { name: "売上", type: "number" },
    ],
    rows: [],
  }
  d = addRow(d)
  expect(d.rows[0]!.cells).toEqual(["", "0"])
  expect(draftArgs(d)).toEqual({
    columns: [
      { name: "月", type: "text" },
      { name: "売上", type: "number" },
    ],
    rows: [{ cells: ["", 0] }],
  })
  d = setCell(d, 0, 1, "12円")
  expect(draftArgs(d)).toBeNull()
  d = setCell(d, 0, 1, " 12.5 ")
  expect(draftArgs(d)!.rows[0]!.cells).toEqual(["", 12.5])
})

test("データの文字は、キャプションと本文と、列の名前の行と行ごとのセルをタブで区切った表", () => {
  const data = {
    id: "t",
    item: DATA.id,
    x: 0,
    y: 0,
    props: { caption: "件数", body: "" },
    table: {
      columns: [
        { id: "c1", name: "月", type: "text" },
        { id: "c2", name: "件", type: "number" },
      ],
      rows: [{ id: "r1", cells: ["12月", 5] }],
    },
  }
  expect(shapesText(TEXT_CATALOG, [data])).toBe("件数\n月\t件\n12月\t5")
})
