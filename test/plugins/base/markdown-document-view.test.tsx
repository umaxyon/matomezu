// 描いた文書（base の MarkdownDocumentView）と、リンク・画像の行き先・いちばん外のブロックの名前（base/markdown）
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"
import { parseMarkdown, type SoftBreak, softBreakOf, wordLinksOf } from "../../../web/src/plugins/base"
import { blockKeys } from "../../../web/src/plugins/base/markdown/block-keys"
import { MarkdownDocumentView } from "../../../web/src/plugins/base/ui"

afterEach(cleanup)

const draw = (text: string, softBreak: SoftBreak = "line-break") =>
  render(<MarkdownDocumentView document={parseMarkdown(text)} softBreak={softBreak} />).container

test("見出し・リスト・表・脚注を描く", () => {
  const c = draw("# T\n\n- [x] done\n- b\n\n| h |\n|-|\n| v |\n\nn[^a]\n\n[^a]: note\n")
  expect(c.querySelector("h1")?.textContent).toBe("T")
  expect(c.querySelectorAll("ul > li")).toHaveLength(2)
  expect(c.querySelector<HTMLInputElement>("li input[type=checkbox]")?.checked).toBe(true)
  expect(c.querySelector("th")?.textContent).toBe("h")
  expect(c.querySelector("sup a")?.textContent).toBe("1")
  expect(c.querySelector('[data-markdown-fragment="fn:1"]')?.textContent).toContain("note")
})

test("http・https・mailto のリンクは新しいタブで開き、ほかの行き先は開かない", () => {
  const c = draw("[a](https://x.test) [m](mailto:a@x.test) [j](javascript:alert(1)) [r](./page)")
  const links = [...c.querySelectorAll("a")]
  expect(links.map(a => a.getAttribute("href"))).toEqual(["https://x.test", "mailto:a@x.test"])
  expect(links.every(a => a.target === "_blank" && a.rel === "noopener noreferrer")).toBe(true)
  expect(c.textContent).toContain("j")
  expect(c.textContent).toContain("r")
})

test("画像は原文に埋め込んだ物だけを描き、外の画像は説明の文にする", () => {
  const c = draw("![in](data:image/png;base64,AA==) ![out](https://x.test/a.png)")
  const images = [...c.querySelectorAll("img")]
  expect(images.map(i => i.getAttribute("alt"))).toEqual(["in"])
  expect(c.textContent).toContain("out")
})

test("# のリンクは、location を変えずに、文書の中の見出しへスクロールする", () => {
  const c = draw("[go](#second-part)\n\n# First\n\n# Second Part\n")
  const scrolled: string[] = []
  for (const h of c.querySelectorAll<HTMLElement>("[data-markdown-fragment]"))
    h.scrollIntoView = () => void scrolled.push(h.getAttribute("data-markdown-fragment")!)
  const before = location.hash
  fireEvent.click(c.querySelector("a")!)
  expect(scrolled).toEqual(["second-part"])
  expect(location.hash).toBe(before)
})

test("見出し「fn 1」があっても、脚注の参照は脚注へ飛ぶ", () => {
  const c = draw("# fn 1\n\nn[^a]\n\n[^a]: note\n")
  const scrolled: string[] = []
  for (const el of c.querySelectorAll<HTMLElement>("[data-markdown-fragment]"))
    el.scrollIntoView = () => void scrolled.push(el.tagName)
  fireEvent.click(c.querySelector("sup a")!)
  expect(scrolled).toEqual(["LI"])
})

test("生の HTML は、描かずに改行を保った文字で見せる", () => {
  const c = draw("<div>\n<b>a</b>\n</div>\n")
  expect(c.querySelector("b")).toBeNull()
  expect(c.querySelector("pre")?.textContent).toBe("<div>\n<b>a</b>\n</div>")
})

test("いちばん外のブロックの名前は、原文の中の位置によらず中身と、同じ中身の何番目か", () => {
  const a = blockKeys(parseMarkdown("x\n\ny\n\nx\n").blocks)
  const b = blockKeys(parseMarkdown("new\n\nx\n\ny\n\nx\n").blocks)
  expect(new Set(a).size).toBe(3)
  expect(b.slice(1)).toEqual(a)
})

test("上にブロックを足しても、中身の同じブロックは描き直さず、同じ要素のまま", () => {
  const view = render(<MarkdownDocumentView document={parseMarkdown("# A\n\nbody\n")} softBreak="line-break" />)
  const before = view.container.querySelector("p")
  view.rerender(<MarkdownDocumentView document={parseMarkdown("new\n\n# A\n\nbody\n")} softBreak="line-break" />)
  const ps = view.container.querySelectorAll("p")
  expect(ps).toHaveLength(2)
  expect(ps[1]).toBe(before!)
})

test("段落の中の改行 1 つの見せ方は、文書の外の要素の印で分ける（改行にするときは CSS で改行を残す）。原文の文字はそのままで、行末の空白 2 つの改行はいつも <br>", () => {
  for (const softBreak of ["line-break", "space"] as const) {
    const c = draw("一行目\n二行目  \n三行目\n", softBreak)
    expect(c.querySelector("[data-markdown-document]")?.getAttribute("data-soft-break")).toBe(softBreak)
    expect(c.querySelector("p")?.textContent).toBe("一行目\n二行目三行目")
    expect(c.querySelectorAll("p br")).toHaveLength(1)
  }
})

test("段落の中の改行 1 つの設定の値は、形に合わない値なら「改行にする」", () => {
  expect(softBreakOf("space")).toBe("space")
  expect(softBreakOf("line-break")).toBe("line-break")
  expect(softBreakOf(true)).toBe("line-break")
})

test("エスケープを含む字の中の言葉もリンクにし、目印（data-markdown-at）は字の切れ端ごとに 1 度だけ付ける", () => {
  const source = "x M\\-1 y"
  const document = parseMarkdown(source)
  const links = wordLinksOf(document, text =>
    [...text.matchAll(/M-\d+/g)].map(m => ({ at: m.index, length: m[0].length, target: m[0] })),
  )
  const pressed: string[] = []
  const { container } = render(
    <MarkdownDocumentView document={document} softBreak="space" wordLinks={links} onWordLink={t => pressed.push(t)} />,
  )
  const link = container.querySelector("[data-markdown-word-link]")
  expect(link?.textContent).toBe("M-1")
  expect(link?.hasAttribute("data-markdown-at")).toBe(false)
  // 目印の付いた要素の字を並べると、見える字がちょうど 1 度ずつ出る
  const marked = [...container.querySelectorAll<HTMLElement>("[data-markdown-at]")]
  expect(marked.map(e => e.textContent).join("")).toBe("x M-1 y")
  expect(marked.map(e => [e.dataset.markdownAt, e.dataset.markdownEnd])).toEqual([
    ["0", undefined],
    ["2", undefined],
    ["3", "5"],
    ["5", undefined],
    ["6", undefined],
  ])
  fireEvent.click(link as Element)
  expect(pressed).toEqual(["M-1"])
})
