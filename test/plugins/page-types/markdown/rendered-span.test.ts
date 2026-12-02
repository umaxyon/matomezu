// 描いた文書の上の Range から、原文の位置を引く（markdown/view/search-ranges.tsx の renderedSpan）: 文中の字（data-markdown-at）の中ならその位置、
// 端が文中の字の外（記号・コードの塊など）なら、頭は後ろの最初の文中の字へ、終わりは前の最後の文中の字へ寄せる。原文の範囲から Range を作って逆に引くと元に戻る
import { expect, test } from "bun:test"
import type { MarkdownBlock } from "../../../../web/src/plugins/base"
import { renderedRanges, renderedSpan } from "../../../../web/src/plugins/page-types/markdown/view/search-ranges"

// 原文 "# 見出し\n\n**太い**字の段落" を描いた物: 見出しのブロックと段落のブロック。段落の「太い」と「字の段落」は文中の字、** は描かない
const SOURCE = "# 見出し\n\n**太い**字の段落"
function drawn() {
  const root = document.createElement("div")
  root.innerHTML =
    '<h1 data-markdown-block="0"><span data-markdown-at="2">見出し</span></h1>' +
    '<p data-markdown-block="7"><strong><span data-markdown-at="9">太い</span></strong><span data-markdown-at="13">字の段落</span></p>'
  document.body.replaceChildren(root)
  return root
}
const blocks = [{ range: { start: 0, end: 5 } }, { range: { start: 7, end: 17 } }] as unknown as MarkdownBlock[]
const text = (root: HTMLElement, at: number) => root.querySelectorAll("[data-markdown-at]")[at]?.firstChild as Text

test("文中の字の中の Range は、その原文の位置。装飾をまたいでも続けて引く", () => {
  const root = drawn()
  const r = document.createRange()
  r.setStart(text(root, 1), 1)
  r.setEnd(text(root, 2), 2)
  const span = renderedSpan(root, blocks, r)
  expect(span && SOURCE.slice(span.start, span.end)).toBe("い**字の")
})

test("端が文中の字の外なら、内側の文中の字へ寄せる。文中の字に当たらなければ null", () => {
  const root = drawn()
  const r = document.createRange()
  r.setStart(root.querySelector("p") as Node, 0)
  r.setEnd(root.querySelector("p") as Node, 2)
  const span = renderedSpan(root, blocks, r)
  expect(span && SOURCE.slice(span.start, span.end)).toBe("太い**字の段落")
  const none = document.createRange()
  none.setStart(root.querySelector("h1") as Node, 0)
  none.setEnd(root.querySelector("h1") as Node, 0)
  expect(renderedSpan(root, blocks, none)).toBeNull()
})

test("原文の範囲から作った Range を逆に引くと、元の範囲に戻る", () => {
  const root = drawn()
  for (const hit of [
    { start: 2, end: 5 },
    { start: 13, end: 17 },
    { start: 14, end: 16 },
  ]) {
    const [range] = renderedRanges(root, blocks, [hit])
    expect(range && renderedSpan(root, blocks, range)).toEqual(hit)
  }
})
