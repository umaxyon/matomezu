// 作例（base/examples）: ページのタイプが名乗る作例は、どの言語でもそのタイプのページとして読め、写せるタイプの物で、
// 名乗ったタイプのプラグインの id を持ち、そのタイプは page-add を使わせる。アクションが名指す作例は在る。台帳アセンブルの確かめ（EXAMPLES_CHECK）が、外れた物を error にする
import { expect, test } from "bun:test"
import type { CoreCatalog } from "../../../web/src/core/core-catalog"
import { EXAMPLES_CHECK, type ExampleDef, examplePage, examplesOf } from "../../../web/src/plugins/base/examples"
import { CORE_CATALOG as BUILT } from "../../support"

// どのプラグインもビルトインと数えない機能台帳（確かめは、ビルトインだけで決まる組を台帳アセンブルでは飛ばすので、ここで全部の組を確かめる）
const CORE_CATALOG: CoreCatalog = { ...BUILT, builtinPlugins: new Set() }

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

test("ある言語でだけ、id を振り直すと壊れるアイテムを置く作例も error（E148）", () => {
  const def = branch()
  const item = "@matomezu/flowchart:unrenewable"
  const process = (def.content(t => t as string) as unknown as { items: { item: string }[] }).items[0]!
  const items = new Map(CORE_CATALOG.items)
  items.set(item as never, { ...items.get(process.item as never)!, id: item, survivesRenewedIds: false } as never)
  const type = CORE_CATALOG.pageTypes.get(FLOWCHART as never)!
  const broken: ExampleDef = {
    ...def,
    content: t => {
      const made = def.content(t) as unknown as { items: { item: string }[] }
      const placed = made.items.map((i, at) => (at === 0 && t(def.title) === "分岐" ? { ...i, item } : i))
      return { ...made, items: placed } as never
    },
  }
  const pageTypes = new Map(CORE_CATALOG.pageTypes)
  pageTypes.set(
    FLOWCHART as never,
    { ...type, items: { ...type.items, allowed: [...type.items.allowed, item] }, examples: [broken] } as never,
  )
  expect(codes({ ...CORE_CATALOG, items, pageTypes } as CoreCatalog)).toEqual([
    ["E148", { id: def.id, type: FLOWCHART }],
  ])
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

// 土台の言語（en）か在る言語（ko）に、追加プラグインの言語パック @test/pack が 1 つ足された機能台帳。パックの訳は、作例の題名を変える
const withPack = (lang: string, title: string): CoreCatalog => {
  const key = branch().title
  const languagePacks = new Map(BUILT.languagePacks)
  languagePacks.set(
    `@test/pack:${lang}` as never,
    { id: `@test/pack:${lang}`, lang, name: lang, messages: {} } as never,
  )
  const messages = new Map(BUILT.messages)
  messages.set(key, { ...messages.get(key)!, [lang]: title })
  return { ...BUILT, languagePacks, messages } as CoreCatalog
}

// 題名が bad の言語でだけ、置けないアイテムを置く作例
const brokenWhen = (def: ExampleDef, bad: (title: string) => boolean): ExampleDef => ({
  ...def,
  content: t => {
    const made = def.content(t)
    return bad(t(def.title))
      ? { ...made, items: [{ id: "x", item: "@matomezu/list:shape-list", x: 0, y: 0, props: {} }] }
      : made
  },
})

const withExample = (catalog: CoreCatalog, example: ExampleDef): CoreCatalog => {
  const pageTypes = new Map(catalog.pageTypes)
  pageTypes.set(FLOWCHART as never, { ...pageTypes.get(FLOWCHART as never)!, examples: [example] } as never)
  return { ...catalog, pageTypes } as CoreCatalog
}

test("台帳アセンブルでは、ビルトインの作例は、追加プラグインの言語パックがある言語だけを読んで確かめる（E149）。英語のパックなら全部の言語", () => {
  const def = brokenWhen(branch(), title => title === "壊す")
  expect(codes(withExample(BUILT, def))).toEqual([])
  expect(codes(withExample(withPack("ko", "壊す"), def))).toEqual([
    ["E149", { id: def.id, type: FLOWCHART, lang: "ko" }],
  ])
  // 英語のパックが足されると、英語を出す言語もあるので、日本語だけで壊れる作例も見つける
  const ja = brokenWhen(branch(), title => title === "分岐")
  expect(codes(withExample(BUILT, ja))).toEqual([])
  expect(codes(withExample(withPack("ko", "가"), ja))).toEqual([])
  expect(codes(withExample(withPack("en", "Fork"), ja))).toEqual([["E149", { id: ja.id, type: FLOWCHART, lang: "ja" }]])
})

test("台帳アセンブルでは、追加プラグインの作例は、ビルトインの言語も全部読んで確かめる（E149）", () => {
  const TYPE = "@test/chart:chart"
  const def = { ...brokenWhen(branch(), title => title === "分岐"), id: "@test/chart:branch" }
  const pageTypes = new Map(BUILT.pageTypes)
  pageTypes.set(TYPE as never, { ...pageTypes.get(FLOWCHART as never)!, id: TYPE, examples: [def] } as never)
  const pageSchemas = new Map(BUILT.pageSchemas)
  pageSchemas.set(TYPE as never, pageSchemas.get(FLOWCHART as never)!)
  expect(codes({ ...BUILT, pageTypes, pageSchemas } as CoreCatalog)).toEqual([
    ["E149", { id: def.id, type: TYPE, lang: expect.any(String) }],
  ])
})
