// 描いた文書の上の Range から、原文の位置を引く（base/markdown/rendered-ranges.tsx の renderedSpan）: 字（data-markdown-at）の中ならその位置、
// 端が字の外（記号など）なら、頭は後ろの最初の字へ、終わりは前の最後の字へ寄せる。置き換え（data-markdown-end の付く字）はまるごと。原文の範囲から Range を作って逆に引くと元に戻る
import { afterEach, expect, test } from "bun:test"
import type { MarkdownBlock } from "../../../../web/src/plugins/base"
import { renderedRanges, renderedSpan } from "../../../../web/src/plugins/base/markdown/rendered-ranges"

// 原文 "# 見出し\n\n**太い**字の段落\n\na\\*b `cd`" を描いた物: 見出しのブロックと段落のブロック 2 つ。段落の「太い」と「字の段落」は文中の字、** は描かない。
// 3 つ目の段落の \* はエスケープの置き換えで、`cd` は文中のコード
// 描いた物は body に置くので、ほかのテストのファイルに残さない
afterEach(() => document.body.replaceChildren())

const SOURCE = "# 見出し\n\n**太い**字の段落\n\na\\*b `cd`"
function drawn() {
  const root = document.createElement("div")
  root.innerHTML =
    '<h1 data-markdown-block="0"><span data-markdown-at="2">見出し</span></h1>' +
    '<p data-markdown-block="7"><strong><span data-markdown-at="9">太い</span></strong><span data-markdown-at="13">字の段落</span></p>' +
    '<p data-markdown-block="19"><span data-markdown-at="19">a</span><span data-markdown-at="20" data-markdown-end="22">*</span>' +
    '<span data-markdown-at="22">b </span><code><span data-markdown-at="25">cd</span></code></p>'
  document.body.replaceChildren(root)
  return root
}
const blocks = [
  { range: { start: 0, end: 5 } },
  { range: { start: 7, end: 17 } },
  { range: { start: 19, end: 28 } },
] as unknown as MarkdownBlock[]
const text = (root: HTMLElement, at: number) => root.querySelectorAll("[data-markdown-at]")[at]?.firstChild as Text

test("文中の字の中の Range は、その原文の位置。装飾をまたいでも続けて引く", () => {
  const root = drawn()
  const r = document.createRange()
  r.setStart(text(root, 1), 1)
  r.setEnd(text(root, 2), 2)
  const span = renderedSpan(root, blocks, r)
  expect(span !== "none" && SOURCE.slice(span.start, span.end)).toBe("い**字の")
})

test("隣の文字列の端から選んでも、選んだ字の外の ** は含めない", () => {
  const root = drawn()
  const r = document.createRange()
  r.setStart(text(root, 1), 2)
  r.setEnd(text(root, 2), 1)
  expect(renderedSpan(root, blocks, r)).toEqual({ start: 13, end: 14 })
  r.setEnd(text(root, 2), 0)
  expect(renderedSpan(root, blocks, r)).toBe("none")
  r.setStart(text(root, 1), 0)
  expect(renderedSpan(root, blocks, r)).toEqual({ start: 9, end: 11 })
})

test("端が文中の字の外なら、内側の文中の字へ寄せる。文中の字に当たらなければ none", () => {
  const root = drawn()
  const r = document.createRange()
  r.setStart(root.querySelector("p") as Node, 0)
  r.setEnd(root.querySelector("p") as Node, 2)
  const span = renderedSpan(root, blocks, r)
  expect(span !== "none" && SOURCE.slice(span.start, span.end)).toBe("太い**字の段落")
  const none = document.createRange()
  none.setStart(root.querySelector("h1") as Node, 0)
  none.setEnd(root.querySelector("h1") as Node, 0)
  expect(renderedSpan(root, blocks, none)).toBe("none")
})

test("原文の範囲から作った Range を逆に引くと、元の範囲に戻る", () => {
  const root = drawn()
  for (const hit of [
    { start: 2, end: 5 },
    { start: 13, end: 17 },
    { start: 14, end: 16 },
    { start: 20, end: 22 },
    { start: 26, end: 27 },
  ]) {
    const [range] = renderedRanges(root, blocks, [hit])
    expect(range && renderedSpan(root, blocks, range)).toEqual(hit)
  }
  // 置き換えに少しでもかかる範囲は、置き換えをまるごと含む
  const parts = renderedRanges(root, blocks, [{ start: 21, end: 23 }])
  expect(parts.map(r => r.toString())).toEqual(["*", "b"])
  const whole = document.createRange()
  whole.setStart(parts[0]!.startContainer, parts[0]!.startOffset)
  whole.setEnd(parts[1]!.endContainer, parts[1]!.endOffset)
  expect(renderedSpan(root, blocks, whole)).toEqual({ start: 20, end: 23 })
})

test("前に字が足されて描いたときの位置からずれたブロックは、今のブロックの頭との差で直す。ブロックの外の字は直さない", () => {
  const root = drawn()
  const note = document.createElement("section")
  note.innerHTML = '<span data-markdown-at="60">脚注</span>'
  root.append(note)
  // 見出しのあとに 4 字足した。段落 2 つは描き直していない
  const moved = blocks.map((b, i) => ({
    range: i === 0 ? b.range : { start: b.range.start + 4, end: b.range.end + 4 },
  })) as unknown as MarkdownBlock[]
  for (const [hit, drawnText] of [
    [{ start: 2, end: 5 }, "見出し"],
    [{ start: 13, end: 15 }, "太い"],
    [{ start: 29, end: 31 }, "cd"],
    [{ start: 60, end: 62 }, "脚注"],
  ] as const) {
    const [range] = renderedRanges(root, moved, [hit])
    expect(range?.toString()).toBe(drawnText)
    expect(range && renderedSpan(root, moved, range)).toEqual(hit)
  }
})
