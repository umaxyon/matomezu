// チャート（@matomezu/data の shape-data）: 図面に置くとデータセットを指さないまま置かれ、props.dataset でデータセットのページを指す。
// 描く表は指すデータセットのページから読み（tableIn）、ダイアログの軸は表の位置で選んで、確定で列と行の id に直す（axesByIds）

import { expect, test } from "bun:test"
import { NO_PAGE, pagesOf } from "../../../../web/src/core/book"
import { shapesOf } from "../../../../web/src/core/placed"
import type { Book } from "../../../../web/src/core/schema/book"
import type { Page } from "../../../../web/src/core/schema/page"
import { shapesText } from "../../../../web/src/plugins/base/search/shape-text"
import { toolboxOf } from "../../../../web/src/plugins/base/toolbox/toolbox"
import { axesByIds } from "../../../../web/src/plugins/page-types/data/chart/axes-draft"
import { CHART, CHART_SIZE } from "../../../../web/src/plugins/page-types/data/chart/chart"
import { NO_TABLE, tableIn } from "../../../../web/src/plugins/page-types/data/chart/table-in"
import { DATASET } from "../../../../web/src/plugins/page-types/data/dataset"
import { type Draft, draftArgs } from "../../../../web/src/plugins/page-types/data/dataset/draft"
import type { Table } from "../../../../web/src/plugins/page-types/data/dataset/table"
import { CORE_CATALOG, sizedStore, CORE_CATALOG as TEXT_CATALOG } from "../../../support"
import { addRowForTest, setCellForTest } from "./draft-helpers"

const ready = () => sizedStore()
type Store = ReturnType<typeof ready>
const book = (store: Store) => store.state.getState().books.b1 as Book
const at = (store: Store, id: string) =>
  shapesOf(pagesOf(book(store))[0]!).find(i => i.id === id) as unknown as Record<string, unknown>
const place = (store: Store, props: Record<string, unknown> = {}) =>
  store.actions.perform("@matomezu/paper:item-place", { item: CHART.id, at: { x: 100, y: 100 }, props }, { page: "p1" })

const TABLE: Table = {
  columns: [
    { id: "m", name: "月", type: "text" },
    { id: "s", name: "売上", type: "number" },
  ],
  rows: [
    { id: "r1", cells: ["1月", 12] },
    { id: "r2", cells: ["2月", 30] },
  ],
}
// ページ id から引く読み口（drawsFrom の先だけを答える形の代わり）
const pages = (map: Record<string, unknown>) => ({
  page: (id: string) => (map[id] as Page | undefined) ?? NO_PAGE,
})

test("図面のツールボックスに、リストの次にデータのボタンが出る", () => {
  expect(toolboxOf(CORE_CATALOG, "@matomezu/drawing:drawing", "items")).toEqual([
    "@matomezu/box:shape-nest-box",
    "@matomezu/list:shape-list",
    CHART.id,
    "@matomezu/box:shape-notice",
    "@matomezu/box:shape-heading",
  ])
})

test("置いたチャートはデータセットを指さず、見た目は表で、置いたときの大きさ", () => {
  const store = ready()
  expect(place(store).ok).toBe(true)
  const data = at(store, "n1")
  expect(data).toMatchObject({ item: CHART.id, w: CHART_SIZE.w, h: CHART_SIZE.h, props: { view: "table" } })
  expect((data.props as { dataset?: string }).dataset).toBeUndefined()
  expect(data.table).toBeUndefined()
})

test("props.dataset で指したデータセットは、描くのに読むページ（drawsFrom）になる", () => {
  const store = ready()
  expect(place(store, { dataset: "b2-p1" }).ok).toBe(true)
  const data = at(store, "n1") as { props: { dataset: string } }
  expect(data.props.dataset).toBe("b2-p1")
  expect(CHART.drawsFrom?.(data as never)).toEqual(["b2-p1"])
})

test("描く表は、指すデータセットのページの表。指していない・無い・データセットでない・列が無いなら表は無い", () => {
  const dataset = { id: "d1", type: DATASET.id, title: "売上", table: TABLE }
  const used = pages({
    d1: dataset,
    d2: { id: "d2", type: "@matomezu/drawing:drawing", title: "図" },
    d3: { id: "d3", type: DATASET.id, title: "空", table: { columns: [], rows: [] } },
  })
  expect(tableIn(used, "d1")).toEqual(TABLE)
  expect(tableIn(used, undefined)).toBe(NO_TABLE)
  expect(tableIn(used, "gone")).toBe(NO_TABLE)
  expect(tableIn(used, "d2")).toBe(NO_TABLE)
  expect(tableIn(used, "d3")).toBe(NO_TABLE)
})

test("AI に見せる描いた項目は、表に合わせて選んだ・外した軸だけ（表が無ければ答えない）", () => {
  const used = pages({ d1: { id: "d1", type: DATASET.id, title: "売上", table: TABLE } })
  const chart = (props: Record<string, unknown>) =>
    ({ id: "n1", item: CHART.id, x: 0, y: 0, props: { view: "bar", series: [], ...props } }) as never
  expect(CHART.aiDrawnProps?.(chart({ dataset: "d1" }), used)).toEqual({ x: "m", series: [{ column: "s" }] })
  expect(CHART.aiDrawnProps?.(chart({ dataset: "d1", x: "gone", series: [{ column: "s" }] }), used)).toEqual({
    x: null,
  })
  expect(CHART.aiDrawnProps?.(chart({ dataset: "d1", x: "m", series: [{ column: "s" }] }), used)).toBeUndefined()
  expect(CHART.aiDrawnProps?.(chart({ dataset: "gone" }), used)).toBeUndefined()
})

test("ダイアログの確定: 表の位置で選んだ軸を列と行の id に直し、無い位置は外す。表が無ければ軸を消す", () => {
  const props = {
    view: "bar" as const,
    x: 0,
    series: [{ column: 1 }, { column: 5, chart: "line" as const }],
    label: null,
    bar: "vertical" as const,
    sort: "desc" as const,
    sortBy: 1,
    crowd: "skip" as const,
    skip: "picked" as const,
    picked: [1, 9],
    cardRow: 1,
    cellVisuals: {
      0: { visual: "badge" as const, colors: { a: "success" } },
      9: { visual: "badge" as const, colors: { b: "error" } },
    },
  }
  expect(axesByIds(props, TABLE)).toMatchObject({
    x: "m",
    series: [{ column: "s" }],
    sortBy: "s",
    picked: ["r2"],
    cardRow: "r2",
    cellVisuals: { m: { visual: "badge", colors: { a: "success" } } },
  })
  expect(axesByIds(props, undefined)).toMatchObject({
    x: null,
    series: [],
    sortBy: null,
    picked: [],
    cardRow: null,
    cellVisuals: null,
  })
})

test("下書き: 足した行の数の列のセルは 0、数でない文字のセルがあれば確定できない", () => {
  let d: Draft = {
    columns: [
      { name: "月", type: "text" },
      { name: "売上", type: "number" },
    ],
    rows: [],
  }
  d = addRowForTest(d)
  expect(d.rows[0]!.cells).toEqual(["", "0"])
  expect(draftArgs(d)).toEqual({
    columns: [
      { name: "月", type: "text" },
      { name: "売上", type: "number" },
    ],
    rows: [{ cells: ["", 0] }],
  })
  d = setCellForTest(d, 0, 1, "12円")
  expect(draftArgs(d)).toBeNull()
  d = setCellForTest(d, 0, 1, " 12.5 ")
  expect(draftArgs(d)!.rows[0]!.cells).toEqual(["", 12.5])
})

test("チャートの文字は、キャプションと本文（表の中身はデータセットのページで当たる）", () => {
  const data = { id: "t", item: CHART.id, x: 0, y: 0, props: { caption: "件数", body: "", dataset: "d1" } }
  expect(shapesText(TEXT_CATALOG, [data])).toBe("件数")
})
