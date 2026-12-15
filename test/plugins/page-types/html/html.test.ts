// HTML のページ: ページを足すメニューに出ない（AI 書きのタイプ）・検索が探すのは見える字・枠に組んだ字と原文の位置を行き来する（view/frame.tsx）
import { expect, test } from "bun:test"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { parseHtml } from "../../../../web/src/plugins/base/html/parse"
import { HTML, HTML_PRESENTATION } from "../../../../web/src/plugins/page-types/html/html"
import {
  drawInto,
  rangesOfSource,
  rangesOfVisible,
  sourceOfRange,
} from "../../../../web/src/plugins/page-types/html/view/frame"
import { isShown } from "../../../../web/src/store/commands"
import { createMatomezu } from "../../../../web/src/store/create"
import { testPage } from "../../../lineup"
import { SAMPLE_BOOKS } from "../../../sample-books"

const PAGE_FAMILY = '"Noto Sans JP", sans-serif'

import { CORE_CATALOG, showFirstBook } from "../../../support"

test("ページを足すメニュー・ここにページを足すに、HTML のページは出ない（マークダウンは出る）", () => {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    books: SAMPLE_BOOKS,
    lang: "ja",
    partial: true,
    plugins: BUILTIN,
  })
  showFirstBook(store)
  store.actions.openBook("s1", SAMPLE_BOOKS[0]!.id)
  const shown = (id: string, type: string) =>
    isShown(store, store.state.getState(), "s1", id as never, { type } as never)
  expect(shown("@matomezu/base:page-new", HTML.id)).toBe(false)
  expect(shown("@matomezu/base:page-new", "@matomezu/markdown:markdown")).toBe(true)
  expect(shown("@matomezu/base:page-new-in-folder", HTML.id)).toBe(false)
})

test("検索が探すのは見える字（base の visibleTextOf）", () => {
  const page = testPage(HTML.id, "h1", { html: "<title>T</title><p>a &amp; b</p>" })
  expect(HTML_PRESENTATION.search?.piecesOf(page as never, CORE_CATALOG)).toEqual([
    { piece: "html", text: "a & b", marks: "none" },
  ])
})

test("枠に組んだ字と原文の位置を行き来する（実体参照の字は参照の全体。見えない字は選ばない）", () => {
  const src = "<style>p{}</style><p>a &amp; <b>bc</b></p>"
  // happy-dom の Range は、createHTMLDocument で作った文書では位置がずれるので、テストの窓の文書に組む（字のファイルは読まない）
  const doc = document
  const settings = (window as unknown as { happyDOM: { settings: { handleDisabledFileLoadingAsSuccess: boolean } } })
    .happyDOM.settings
  settings.handleDisabledFileLoadingAsSuccess = true
  const texts = drawInto(doc, parseHtml(src), "https://matomezu.test/fonts/page-fonts.css", PAGE_FAMILY)
  expect(doc.querySelector("b")?.textContent).toBe("bc")
  // 原文の「&amp; <b>b」の所 → 「& 」と「b」
  const ranges = rangesOfSource(doc, texts, src.indexOf("&amp;"), src.indexOf("c</b>"))
  const text = (r: Range) => (r.startContainer as Text).data.slice(r.startOffset, r.endOffset)
  expect(ranges.map(text)).toEqual(["& ", "b"])
  // 描いた「& b」の Range → 原文の「&amp; <b>b」
  const range = doc.createRange()
  const [first, second] = texts.filter(t => t.visible).map(t => t.node)
  range.setStart(first!, 2)
  range.setEnd(second!, 1)
  const at = sourceOfRange(texts, range)
  expect(at && src.slice(at.start, at.end)).toBe("&amp; <b>b")
  // 見える字の位置（検索の当たり）
  expect(rangesOfVisible(doc, texts, 2, 5).map(text)).toEqual(["& ", "b"])
  // テストの窓の文書を空に戻す（組んだ head の物は、何も無い木を組み直すと外れる）
  drawInto(doc, parseHtml(""), "https://matomezu.test/fonts/page-fonts.css", PAGE_FAMILY)
  for (const n of [...doc.head.childNodes]) n.remove()
  settings.handleDisabledFileLoadingAsSuccess = false
})

test("スパンの名前は見える字: タグ・実体参照を外し、head の title と style の中は入れない", () => {
  const html = "<title>題</title><style>p{}</style><p>A &amp; <b>B</b></p>"
  const page = testPage("@matomezu/html:html", "h1", { html })
  expect(HTML.spanLabelOf?.(page, { field: "html", start: 0, end: html.length })).toBe("A & B")
  expect(
    HTML.spanLabelOf?.(page, { field: "html", start: html.indexOf("&amp;"), end: html.indexOf("&amp;") + 1 }),
  ).toBe("&")
})
