// 物の名前（base/label/labels.ts の anchorLabel と、定義の labelOf）: id を持つ物（いちばん内側の形 → つなぐもの → ページ）の定義から引き、空なら種類の名前。装飾は外す

import { expect, test } from "bun:test"
import { pagesOf } from "../../../web/src/core/book"
import type { Book } from "../../../web/src/core/schema/book"
import { anchorLabel } from "../../../web/src/plugins/base/label/labels"
import { blocksOf } from "../../boxes"
import { DIR, drawingPage, TREE, testBook, testPage } from "../../lineup"
import { CORE_CATALOG } from "../../support"

const drawing = (items: readonly object[]): Book => testBook("b1", "見本", [drawingPage("p1", { title: "1", items })])
const label = (book: Book, id: string) => anchorLabel(CORE_CATALOG, pagesOf(book), id)

test("箱は最初の空白だけでないブロックの最初の空白だけでない行。無ければ種類の名前。装飾は外す", () => {
  const book = drawing([
    { id: "a", item: "@matomezu/box:shape-nest-box", x: 0, y: 0, props: {}, blocks: blocksOf("a", "**太い**見出し") },
    {
      id: "b",
      item: "@matomezu/box:shape-nest-box",
      x: 0,
      y: 0,
      props: {},
      blocks: blocksOf("b", " ", "\n本文の行\n次"),
    },
    { id: "c", item: "@matomezu/box:shape-nest-box", x: 0, y: 0, props: {} },
  ])
  expect(label(book, "a")).toEqual({ text: "太い見出し" })
  expect(label(book, "b")).toEqual({ text: "本文の行" })
  expect(label(book, "c")).toEqual({ title: "@matomezu/box:Box" })
  expect(label(book, "x")).toBeNull()
})

test("入れ子の形は、id を持ついちばん内側の形の名前", () => {
  const box = (id: string, caption: string, shapes: readonly unknown[] = []) => ({
    id,
    item: "@matomezu/box:shape-nest-box",
    x: 0,
    y: 0,
    props: {},
    blocks: blocksOf(id, caption),
    shapes,
  })
  const book = drawing([box("outer", "外", [box("inner", "内")])])
  expect(label(book, "outer")).toEqual({ text: "外" })
  expect(label(book, "inner")).toEqual({ text: "内" })
})

test("リストはキャプション、行は行のキャプションか本文。線はキャプション、無ければ種類の名前。キャプションの項目しか無い形はキャプション", () => {
  const row = (id: string, props: object) => ({ id, item: "list.row", props })
  const book = drawing([
    {
      id: "l",
      item: "@matomezu/list:shape-list",
      x: 0,
      y: 0,
      props: { caption: "買う物" },
      children: [
        row("r1", { caption: "牛乳", body: "" }),
        row("r2", { caption: "", body: "パン" }),
        row("r3", { caption: "", body: "" }),
      ],
    },
    { id: "d", item: "@matomezu/shape:shape-diamond", x: 0, y: 0, props: { caption: "分かれ道" } },
    { id: "n1", item: "@matomezu/line:connector-line", from: "l", to: "d", props: { caption: "行く" } },
    { id: "n2", item: "@matomezu/line:connector-line", from: "d", to: "l", props: {} },
  ])
  expect(label(book, "l")).toEqual({ text: "買う物" })
  expect(label(book, "r1")).toEqual({ text: "牛乳" })
  expect(label(book, "r2")).toEqual({ text: "パン" })
  expect(label(book, "r3")).toEqual({ title: "@matomezu/list:List" })
  expect(label(book, "d")).toEqual({ text: "分かれ道" })
  expect(label(book, "n1")).toEqual({ text: "行く" })
  expect(label(book, "n2")).toEqual({ title: "@matomezu/line:Line" })
})

test("ツリーの節と、ディレクトリの行は、ページのタイプの labelOf で引く", () => {
  const tree = testBook("t", "木", [
    testPage(TREE, "p1", {
      title: "1",
      root: { id: "root", caption: "根", children: [{ id: "k", caption: "{red:子}" }] },
    }),
  ])
  expect(label(tree, "root")).toEqual({ text: "根" })
  expect(label(tree, "k")).toEqual({ text: "子" })
  const dir = testBook("d", "構成", [
    testPage(DIR, "p1", {
      title: "1",
      orientation: "portrait",
      root: { id: "root", kind: "folder", name: "src", children: [{ id: "f", kind: "file", name: "main.ts" }] },
    }),
  ])
  expect(label(dir, "root")).toEqual({ text: "src" })
  expect(label(dir, "f")).toEqual({ text: "main.ts" })
})

test("スパンは、名指したページの字（続く空白は 1 つに）。ページを名指さないか、字に収まらなければ名前は無い", () => {
  const book = testBook("b1", "見本", [
    testPage("@matomezu/markdown:markdown", "m1", { text: "一枚目 ここ" }),
    testPage("@matomezu/markdown:markdown", "m2", { text: "二枚目\nそ  こ" }),
  ])
  const span = { field: "text", start: 4, end: 8 }
  expect(anchorLabel(CORE_CATALOG, pagesOf(book), span, "m2")).toEqual({ text: "そ こ" })
  expect(anchorLabel(CORE_CATALOG, pagesOf(book), span)).toBeNull()
  expect(anchorLabel(CORE_CATALOG, pagesOf(book), { field: "text", start: 4, end: 6 }, "m1")).toEqual({ text: "ここ" })
  expect(anchorLabel(CORE_CATALOG, pagesOf(book), { field: "text", start: 4, end: 40 }, "m1")).toBeNull()
})

test("スパンは、タイプの spanLabelOf が返す画面に見える字。空ならスパンの字。書かないタイプはスパンの字のまま（文字の装飾も外さない）", () => {
  const book = testBook("b1", "見本", [
    testPage("@matomezu/markdown:markdown", "m1", { text: "# 見出し\n\n**太字** と {a:b} と \\*\n\n次の  段落" }),
    testPage("@matomezu/html:html", "h1", { html: "<p>A &amp; <b>B</b></p>" }),
  ])
  const pages = pagesOf(book)
  const md = "# 見出し\n\n**太字** と {a:b} と \\*\n\n次の  段落"
  const at = (s: string) => ({ field: "text", start: md.indexOf(s), end: md.indexOf(s) + s.length })
  expect(anchorLabel(CORE_CATALOG, pages, at("# 見出し\n\n**太字** と {a:b} と \\*"), "m1")).toEqual({
    text: "見出し 太字 と {a:b} と *",
  })
  expect(anchorLabel(CORE_CATALOG, pages, at(" と {a:b} と \\*\n\n次の  段"), "m1")).toEqual({
    text: "と {a:b} と * 次の 段",
  })
  // エスケープを含む字に一部だけかかれば、その字は入れない
  expect(anchorLabel(CORE_CATALOG, pages, at("\\*\n\n次の"), "m1")).toEqual({ text: "* 次の" })
  expect(anchorLabel(CORE_CATALOG, pages, at("**"), "m1")).toEqual({ text: "**" })
  expect(anchorLabel(CORE_CATALOG, pages, { field: "html", start: 3, end: 18 }, "h1")).toEqual({ text: "A & B" })
  const custom = { ...CORE_CATALOG, pageTypes: new Map(CORE_CATALOG.pageTypes) }
  const markdown = custom.pageTypes.get("@matomezu/markdown:markdown")
  if (!markdown) throw new Error("no markdown")
  custom.pageTypes.set("@matomezu/markdown:markdown", { ...markdown, spanLabelOf: undefined })
  expect(anchorLabel(custom, pages, at("**太字** と {a:b}"), "m1")).toEqual({ text: "**太字** と {a:b}" })
})
