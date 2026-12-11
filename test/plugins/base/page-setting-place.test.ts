// ページの設定の項目を並べるダイアログの振り分け（pageSettingDefsIn。plugins/base/book-settings/index.ts）と、印刷の項目の印 print の確かめ（E216）
import { expect, test } from "bun:test"
import { z } from "zod"
import { BUILTIN } from "../../../web/src/plugins"
import { pageSettingDefsIn } from "../../../web/src/plugins/base/book-settings"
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
