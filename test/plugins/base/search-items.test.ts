// 置いたアイテムで描くページ（紙・スライド）の検索と置換: 読む順・検索単位の名前・形ごとの替え方
import { expect, test } from "bun:test"
import { USER } from "../../../web/src/core/actor"
import { NO_CONTROL_CENTER } from "../../../web/src/core/def/action"
import { performById } from "../../../web/src/core/perform"
import type { Page } from "../../../web/src/core/schema/book"
import { piecesText, SEARCH_REPLACE_CHECK } from "../../../web/src/plugins/base/search/items"
import { hitsIn, type PageHits, replaceChanges } from "../../../web/src/plugins/base/search/search"
import { shapesText } from "../../../web/src/plugins/base/text/shape-text"
import { blocksOf, NEST_BOX } from "../../boxes"
import { drawingPage, FLOWCHART, SLIDE, testBinder, testBook, testPage } from "../../lineup"
import { CORE_CATALOG, sequence } from "../../support"

const q = (text: string) => ({ text, caseSensitive: false, regex: false })
const LIST = "@matomezu/list:shape-list"
const LINE = "@matomezu/line:connector-line"

const rowProps = (caption: string, body: string) => ({ caption, body, captionAlign: "left", bodyAlign: "left" })
const drawing = drawingPage("d1", {
  items: [
    // 右上の箱より、左下の内包ボックス（子の箱が親のあと）があとに来る
    { id: "b2", item: NEST_BOX, x: 400, y: 10, props: {}, blocks: blocksOf("b2", "猫の**箱**") },
    {
      id: "n1",
      item: NEST_BOX,
      x: 10,
      y: 300,
      props: {},
      blocks: blocksOf("n1", "外の猫"),
      shapes: [{ id: "c1", item: NEST_BOX, x: 10, y: 60, props: {}, blocks: blocksOf("c1", "中の猫") }],
    },
    {
      id: "l1",
      item: LIST,
      x: 10,
      y: 10,
      props: { caption: "猫の一覧", captionAlign: "center", checklist: false },
      children: [{ id: "r1", item: "list.row", props: rowProps("黒猫", "よく寝る猫") }],
    },
    { id: "k1", item: LINE, from: "l1", to: "b2", props: { caption: "**猫**へ" } },
  ],
} as never)
const flow = testPage(FLOWCHART, "f1", {
  items: [{ id: "s1", item: "@matomezu/shape:shape-rounded", x: 10, y: 10, props: { caption: "猫" } }],
} as never)
const slide = testPage(SLIDE, "s1", {
  slide: [{ id: "t1", item: "@matomezu/slide:slide-text", x: 0, y: 0, w: 200, h: 60, props: { text: "猫と**犬**" } }],
} as never)

const piecesOf = (page: Page) => {
  const [found] = hitsIn(CORE_CATALOG, [page], q("猫"), "page", page.id) as PageHits[]
  return found?.pieces
}

test("探す文字を、形は読む順（子は親のあと）に、そのあとに線を並べ、検索単位の名前は「アイテムの id/物の中の名前」", () => {
  expect(piecesOf(drawing)).toEqual([
    "l1/caption",
    "l1/r1/caption",
    "l1/r1/body",
    "b2/b2-b0",
    "n1/n1-b0",
    "c1/c1-b0",
    "k1/caption",
  ])
  expect(piecesOf(flow)).toEqual(["s1/caption"])
  expect(piecesOf(slide)).toEqual(["t1/text"])
})

test("形の文字（textOf）は探す文字から作る。装飾を含む文字は装飾を外し、ただの文字はそのまま", () => {
  expect(
    piecesText([
      { piece: "a", text: "**太**字", marks: "rich" },
      { piece: "b", text: "", marks: "rich" },
      { piece: "c", text: "**そのまま**", marks: "none" },
    ]),
  ).toBe("太字\n**そのまま**")
  expect(shapesText(CORE_CATALOG, (slide as unknown as { slide: never[] }).slide)).toBe("猫と**犬**")
})

test("形ごとに持ち主のアクションで替える。定義に search の無い形は、プレゼンテーションの項目の替え方でキャプションを替える", () => {
  expect(replaceChanges(CORE_CATALOG, drawing, q("猫"), "犬").map(c => [c.action, c.args])).toEqual([
    ["@matomezu/paper:item-update", { item: "l1", props: { caption: "犬の一覧" } }],
    ["@matomezu/list:row-update", { list: "l1", row: "r1", props: { caption: "黒犬" } }],
    ["@matomezu/list:row-update", { list: "l1", row: "r1", props: { body: "よく寝る犬" } }],
    ["@matomezu/box:block-update", { box: "b2", block: "b2-b0", props: { text: "犬の**箱**" } }],
    ["@matomezu/box:block-update", { box: "n1", block: "n1-b0", props: { text: "外の犬" } }],
    ["@matomezu/box:block-update", { box: "c1", block: "c1-b0", props: { text: "中の犬" } }],
    // 線のキャプションは装飾を読まないので、記号もただの字
    ["@matomezu/line:line-update", { line: "k1", props: { caption: "**犬**へ" } }],
  ])
  expect(replaceChanges(CORE_CATALOG, flow, q("猫"), "犬").map(c => [c.action, c.args])).toEqual([
    ["@matomezu/paper:item-update", { item: "s1", props: { caption: "犬" } }],
  ])
  expect(replaceChanges(CORE_CATALOG, slide, q("猫"), "犬").map(c => [c.action, c.args])).toEqual([
    ["@matomezu/slide:slide-update", { item: "t1", props: { text: "犬と**犬**" } }],
  ])
})

test("背景の文字枠は探さない（紙のページの背景に置いた slide の文字枠は検索単位にならない）", () => {
  const backed = drawingPage("d2", {
    items: [{ id: "b1", item: NEST_BOX, x: 10, y: 10, props: {}, blocks: blocksOf("b1", "前の猫") }],
    slide: [{ id: "t9", item: "@matomezu/slide:slide-text", x: 0, y: 0, w: 200, h: 60, props: { text: "背景の猫" } }],
  } as never)
  expect(piecesOf(backed)).toEqual(["b1/b1-b0"])
})

test("データの表は探すだけで替えない", () => {
  const data = drawingPage("d2", {
    items: [
      {
        id: "g1",
        item: "@matomezu/data:shape-data",
        x: 10,
        y: 10,
        props: { caption: "猫の数", body: "" },
        table: { columns: [{ id: "c", name: "猫", kind: "number" }], rows: [{ id: "r", cells: [3] }] },
      },
    ],
  } as never)
  expect(piecesOf(data)).toEqual(["g1/caption", "g1/body", "g1/column/c", "g1/cell/r/c"])
  expect(replaceChanges(CORE_CATALOG, data, q("猫"), "犬").map(c => c.args)).toEqual([
    { item: "g1", props: { caption: "犬の数" } },
  ])
})

test("ページの文字を置換するアクションで、紙とスライドの形と線を替える", () => {
  const ctx = {
    catalog: CORE_CATALOG,
    controlCenter: NO_CONTROL_CENTER,
    lang: "en" as const,
    newId: sequence(),
    now: "2026-01-01T00:00:00.000Z",
    today: "2026-01-01",
    actor: USER,
  }
  const book = testBook("b", "b", [drawing, testBinder("f", "スライド", SLIDE, slide)])
  const run = (page: string) =>
    performById({ book, page }, "@matomezu/base:text-replace", { find: "猫", replacement: "犬" }, ctx as never)
  const done = run("d1")
  if (!done.ok) throw new Error(done.reason)
  expect(done.result).toEqual({ replaced: 7 })
  const slid = run("s1")
  if (!slid.ok) throw new Error(slid.reason)
  expect(slid.result).toEqual({ replaced: 1 })
})

test("ページのタイプが外したアクションの searchReplace では替えない（その検索単位は置き換えない）", () => {
  const type = CORE_CATALOG.pageTypes.get(drawing.type)!
  const catalog = {
    ...CORE_CATALOG,
    pageTypes: new Map([
      ...CORE_CATALOG.pageTypes,
      [drawing.type, { ...type, actions: { ...type.actions, without: ["@matomezu/list:row-update"] } }],
    ]),
  } as typeof CORE_CATALOG
  expect(replaceChanges(catalog, drawing, q("黒猫"), "黒犬")).toEqual([])
  // 項目の値（リストのキャプション）は、プレゼンテーションのアクションで替える
  expect(replaceChanges(catalog, drawing, q("猫の一覧"), "犬").map(c => c.action)).toEqual([
    "@matomezu/paper:item-update",
  ])
})

test("searchReplace は 1 つのアイテムに 1 つのアクションまでで、付く先 attach の items が要る（台帳アセンブルのときの確かめ）", () => {
  expect(SEARCH_REPLACE_CHECK(CORE_CATALOG)).toEqual([])
  const update = CORE_CATALOG.actions.get("@matomezu/line:line-update")!
  const catalog = {
    ...CORE_CATALOG,
    actions: new Map([
      ...CORE_CATALOG.actions,
      ["@ex/a:twice", { ...update, id: "@ex/a:twice" }],
      ["@ex/a:nowhere", { ...update, id: "@ex/a:nowhere", attach: { pages: true } }],
    ]),
  } as typeof CORE_CATALOG
  expect(SEARCH_REPLACE_CHECK(catalog).map(p => [p.code, p.params.id])).toEqual([
    ["E095", "@ex/a:nowhere"],
    ["E096", "@ex/a:twice"],
  ])
})
