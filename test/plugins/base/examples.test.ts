// 作例（base/examples）: ページのタイプが名乗る作例は、どの言語でもそのタイプのページとして読め、写せるタイプの物で、
// 名乗ったタイプのプラグインの id を持ち、そのタイプは page-add を使わせる。アクションが名指す作例は在る。台帳アセンブルの確かめ（EXAMPLES_CHECK）が、外れた物を error にする
import { expect, test } from "bun:test"
import type { CoreCatalog } from "../../../web/src/core/core-catalog"
import { EXAMPLES_CHECK, type ExampleDef, examplePage, examplesOf } from "../../../web/src/plugins/base/examples"
import { CORE_CATALOG } from "../../support"

const FLOWCHART = "@matomezu/flowchart:flowchart"
const DRAWING = "@matomezu/drawing:drawing"
const PAGE_ADD = "@matomezu/base:page-add"

const codes = (catalog: CoreCatalog) => EXAMPLES_CHECK(catalog).map(p => [p.code, p.params])

// type のタイプの作例を examples に替え、action のアクションに作例の名指し named を書いた機能台帳
function withExamples(type: string, examples: readonly ExampleDef[], named?: readonly string[]): CoreCatalog {
  const pageTypes = new Map(CORE_CATALOG.pageTypes)
  pageTypes.set(type as never, { ...pageTypes.get(type as never)!, examples } as never)
  const actions = new Map(CORE_CATALOG.actions)
  if (named) actions.set(PAGE_ADD as never, { ...actions.get(PAGE_ADD as never)!, examples: named } as never)
  return { ...CORE_CATALOG, pageTypes, actions } as CoreCatalog
}

const branch = () => examplesOf(CORE_CATALOG).find(e => e.type === FLOWCHART)!.def

test("組み込みの作例は、どれも確かめを通り、言語ごとに文言を訳して組む（id は作例の id）", () => {
  expect(examplesOf(CORE_CATALOG).length).toBeGreaterThan(0)
  expect(codes(CORE_CATALOG)).toEqual([])
  const example = examplesOf(CORE_CATALOG).find(e => e.type === FLOWCHART)!
  const en = examplePage(CORE_CATALOG, example, "en")
  const ja = examplePage(CORE_CATALOG, example, "ja")
  expect(en.id).toBe(example.def.id)
  expect(en.type).toBe(FLOWCHART)
  expect([en.title, ja.title]).toEqual(["Branch", "分岐"])
  expect(JSON.stringify(ja)).toContain("申請を受け取る")
})

test("作例の id が同じ（E001）・タイプのプラグインの id で始まらない（E147）・ページとして読めない言語がある（E149）は error", () => {
  const def = branch()
  expect(codes(withExamples(FLOWCHART, [def, def]))).toEqual([["E001", { kind: "example", id: def.id }]])
  const foreign = { ...def, id: "@matomezu/drawing:branch" }
  expect(codes(withExamples(FLOWCHART, [foreign]))).toEqual([["E147", { id: foreign.id, type: FLOWCHART }]])
  // 日本語でだけ、タイプが置けないアイテムを置く
  const broken: ExampleDef = {
    ...def,
    content: t => {
      const made = def.content(t)
      const ja = t(def.title) !== "Branch"
      return ja ? { ...made, items: [{ id: "x", item: "@matomezu/list:shape-list", x: 0, y: 0, props: {} }] } : made
    },
  }
  expect(codes(withExamples(FLOWCHART, [broken]))).toEqual([["E149", { id: def.id, type: FLOWCHART, lang: "ja" }]])
})

test("page-add を外したタイプの作例は error（E151。そのタイプのページは持ち主のアクションだけが作る）", () => {
  const def = branch()
  const pageTypes = new Map(CORE_CATALOG.pageTypes)
  pageTypes.set(
    FLOWCHART as never,
    { ...pageTypes.get(FLOWCHART as never)!, actions: { without: [PAGE_ADD] }, examples: [def] } as never,
  )
  expect(codes({ ...CORE_CATALOG, pageTypes } as CoreCatalog)).toEqual([["E151", { id: def.id, type: FLOWCHART }]])
})

test("ページを写せないタイプの作例（E148）と、アクションが名指す無い作例（E150）は error", () => {
  const def = branch()
  const pageTypes = new Map(CORE_CATALOG.pageTypes)
  pageTypes.set(FLOWCHART as never, { ...pageTypes.get(FLOWCHART as never)!, duplicatesPages: undefined } as never)
  const flowchartExamples = examplesOf(CORE_CATALOG).filter(e => e.type === FLOWCHART).length
  expect(EXAMPLES_CHECK({ ...CORE_CATALOG, pageTypes } as CoreCatalog).map(p => p.code)).toEqual(
    Array(flowchartExamples).fill("E148"),
  )
  expect(codes(withExamples(DRAWING, [], [def.id]))).toEqual([])
  expect(codes(withExamples(DRAWING, [], ["@matomezu/flowchart:gone"]))).toEqual([
    ["E150", { id: PAGE_ADD, example: "@matomezu/flowchart:gone" }],
  ])
})

const example = (id: string) => examplesOf(CORE_CATALOG).find(e => e.def.id === id)!
type Chart = {
  item: string
  props: {
    dataset: string
    x?: string
    series: { column: string }[]
    cellVisuals?: Record<string, { visual: string; colors?: Record<string, string> }>
  }
}
type Table = { columns: { id: string }[]; rows: { cells: (string | number)[] }[] }

test("作例のグラフが指せるのは作例だけ。作例でない物を指すと error（E439）", () => {
  const def = example("@matomezu/drawing:compare-options").def
  const stray: ExampleDef = {
    ...def,
    content: t => {
      const made = def.content(t) as unknown as { items: Chart[] }
      return {
        ...made,
        items: made.items.map(i =>
          i.item === "@matomezu/data:shape-data" ? { ...i, props: { ...i.props, dataset: "elsewhere" } } : i,
        ),
      } as never
    },
  }
  expect(codes(withExamples(DRAWING, [stray]))).toEqual([["E439", { id: def.id, page: "elsewhere" }]])
})

test("図面の作例のグラフは、どの言語でも、指す表の作例にある列と、表にある文字（バッジ）を名指す", () => {
  for (const lang of ["en", "ja"] as const) {
    for (const id of ["@matomezu/drawing:compare-options", "@matomezu/drawing:talk-with-numbers"]) {
      const page = examplePage(CORE_CATALOG, example(id), lang) as unknown as { items: Chart[] }
      for (const chart of page.items.filter(i => i.item === "@matomezu/data:shape-data")) {
        const table = (examplePage(CORE_CATALOG, example(chart.props.dataset), lang) as unknown as { table: Table })
          .table
        const columns = table.columns.map(c => c.id)
        const named = [...(chart.props.x ? [chart.props.x] : []), ...chart.props.series.map(s => s.column)]
        expect(named.filter(c => !columns.includes(c))).toEqual([])
        for (const [column, visual] of Object.entries(chart.props.cellVisuals ?? {})) {
          const colors = visual.visual === "badge" ? (visual.colors ?? {}) : {}
          const at = columns.indexOf(column)
          const cells = new Set(table.rows.map(r => r.cells[at]))
          expect(Object.keys(colors).filter(text => !cells.has(text))).toEqual([])
        }
      }
    }
  }
})
