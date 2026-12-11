// ページの設定の項目を並べるダイアログの振り分け（pageSettingDefsIn。plugins/base/book-settings/index.ts）と、印刷の項目の印 print の確かめ（E216）
import { expect, test } from "bun:test"
import { z } from "zod"
import { BUILTIN } from "../../../web/src/plugins"
import { NO_LINE_LABEL, pageSettingDefsIn, typeSettingLinesOf } from "../../../web/src/plugins/base/book-settings"
import { createMatomezu } from "../../../web/src/store/create"
import { pluginKit } from "../../../web/src/store/kit"
import { definePlugin } from "../../../web/src/store/plugin"
import { newStore } from "../../support"

const catalog = newStore({ books: [] }).catalog.core
const ids = (type: string, place: "basic" | "type") => pageSettingDefsIn(catalog, type, place).map(d => d.id)

test("base が定義した項目は基本設定、タイプとアイテムのプラグインが定義した項目はタイプの設定に並ぶ", () => {
  expect(ids("@matomezu/drawing:drawing", "basic")).toEqual([
    "@matomezu/base:page-theme",
    "@matomezu/base:page-paper-color",
    "@matomezu/base:background-print",
  ])
  expect(ids("@matomezu/drawing:drawing", "type")).toEqual(["@matomezu/line:line-route"])
  expect(ids("@matomezu/tree:tree", "type")).toEqual([
    "@matomezu/tree:grow",
    "@matomezu/tree:node-size",
    "@matomezu/tree:node-shape",
    "@matomezu/tree:line-shape",
  ])
})

test("印刷の項目（print）は、ほかのプラグインの項目でも基本設定に並ぶ", () => {
  expect(ids("@matomezu/slide-page:slide", "basic")).toContain("@matomezu/slide-page:slide-print")
  expect(ids("@matomezu/slide-page:slide", "type")).toEqual([])
})

test("タイプの設定に並べる項目の無いタイプは、タイプの設定の項目が空", () => {
  expect(ids("@matomezu/html:html", "type")).toEqual([])
  expect(ids("@matomezu/markdown:markdown", "type")).toEqual([])
})

test("print はページが持つ項目だけが書け、printPreview と一緒には書けない（台帳アセンブルで E216）", () => {
  const ex = pluginKit("ex-print-place", { Margin: { en: "Margin" } })
  const OUTERMOST = ex.defineSetting({
    id: "margin",
    holder: "outermost",
    title: "Margin",
    schema: z.enum(["narrow", "wide"]),
    default: "narrow",
    print: true,
  })
  const broken = definePlugin(ex.plugin({ settings: [OUTERMOST] }))
  expect(() => createMatomezu({ plugins: BUILTIN, added: [broken], partial: true })).toThrow(/E216/)
})

test("タイプの設定のダイアログの行: typeSettingLines にまとめた項目は 1 行に並び、その中で settings に最初に出る項目の所に置く。書かない項目は 1 つで 1 行", () => {
  const lines = (type: string) =>
    typeSettingLinesOf(catalog, type).map(l => ({ label: l.label, items: l.items.map(i => [i.def.id, i.label]) }))
  expect(lines("@matomezu/tree:tree")).toEqual([
    { label: NO_LINE_LABEL, items: [["@matomezu/tree:grow", NO_LINE_LABEL]] },
    {
      label: "@matomezu/tree:Node row",
      items: [
        ["@matomezu/tree:node-shape", NO_LINE_LABEL],
        ["@matomezu/tree:node-size", "@matomezu/tree:Size part"],
      ],
    },
    { label: "@matomezu/tree:Lines row", items: [["@matomezu/tree:line-shape", NO_LINE_LABEL]] },
  ])
  expect(lines("@matomezu/flowchart:flowchart")).toEqual([
    {
      label: "@matomezu/flowchart:Flow row",
      items: [
        ["@matomezu/flowchart:flow-direction", NO_LINE_LABEL],
        ["@matomezu/line:line-route", "@matomezu/flowchart:Lines part"],
      ],
    },
  ])
})

test("typeSettingLines に、タイプの設定のダイアログに並ばない項目や、2 つの行に出る項目を書けば、台帳アセンブルで E217", () => {
  const ex = pluginKit("ex-type-lines", { Board: { en: "Board" }, Row: { en: "Row" } })
  const board = (lines: object[]) =>
    ex.definePageType({
      id: "board",
      version: 1,
      title: "Board",
      grouping: "none",
      paper: { allowed: ["@matomezu/base:a4"], default: "@matomezu/base:a4", orientation: "landscape" },
      items: { allowed: [] },
      actions: {},
      theme: "@matomezu/base:standard",
      themeTypes: ["@matomezu/base:diagram"],
      presentation: "@matomezu/paper:paper",
      tokens: [],
      settings: ["@matomezu/base:page-theme", "@matomezu/line:line-route"],
      typeSettingLines: lines as never,
    })
  const assemble = (lines: object[]) => () =>
    createMatomezu({ plugins: BUILTIN, added: [definePlugin(ex.plugin({ pageTypes: [board(lines)] }))], partial: true })
  expect(assemble([{ label: ex.message("Row"), settings: ["@matomezu/base:page-theme"] }])).toThrow(/E217/)
  expect(
    assemble([
      { label: ex.message("Row"), settings: ["@matomezu/line:line-route"] },
      { label: ex.message("Row"), settings: ["@matomezu/line:line-route"] },
    ]),
  ).toThrow(/E217/)
  expect(assemble([{ label: ex.message("Row"), settings: ["@matomezu/line:line-route"] }])).not.toThrow()
})
