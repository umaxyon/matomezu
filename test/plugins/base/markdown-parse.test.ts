// Markdown の原文を読む（base の markdown/parse.ts）
import { expect, test } from "bun:test"
import { type MarkdownBlock, type MarkdownInline, parseMarkdown } from "../../../web/src/plugins/base"

const blocks = (text: string) => parseMarkdown(text).blocks
const only = (text: string) => blocks(text)[0]!
const inlines = (b: MarkdownBlock): MarkdownInline[] => ("children" in b ? (b.children as MarkdownInline[]) : [])
// 位置から原文を引く
const at = (text: string, r: { start: number; end: number }) => text.slice(r.start, r.end)

test("ブロックは原文の順で、見出しの深さと段落の文中の要素を持つ", () => {
  const text = "# Title\n\nsome **bold** and *it* and ~~gone~~ and `code`\n"
  const [h, p] = blocks(text)
  expect(h).toMatchObject({ kind: "heading", depth: 1, children: [{ kind: "text", value: "Title" }] })
  expect(p!.kind).toBe("paragraph")
  expect(inlines(p!).map(i => i.kind)).toEqual([
    "text",
    "strong",
    "text",
    "emphasis",
    "text",
    "delete",
    "text",
    "inlineCode",
  ])
  expect(at(text, inlines(p!)[1]!.range)).toBe("**bold**")
})

// 段落の文中の要素の種類
const kinds = (text: string) => inlines(only(text)).map(i => i.kind)

test("日本語の句読点の後で閉じる太字・斜体・打ち消し線も、閉じとみなす", () => {
  const text = "「**書庫か、**対象の…」"
  expect(kinds(text)).toEqual(["text", "strong", "text"])
  expect(at(text, inlines(only(text))[1]!.range)).toBe("**書庫か、**")
  expect(kinds("**太字。**次")).toEqual(["strong", "text"])
  expect(kinds("これは*斜体、*です")).toEqual(["text", "emphasis", "text"])
  expect(kinds("*「かぎ」*の後")).toEqual(["emphasis", "text"])
  expect(kinds("~~消す、~~次")).toEqual(["delete", "text"])
})

test("英語の太字・斜体・打ち消し線は CommonMark のまま（句読点の後で閉じて文字が続くと閉じない）", () => {
  expect(kinds("a **b** c")).toEqual(["text", "strong", "text"])
  expect(kinds("a**b**c")).toEqual(["text", "strong", "text"])
  expect(kinds("foo*bar*")).toEqual(["text", "emphasis"])
  expect(kinds("a ~~b~~ c")).toEqual(["text", "delete", "text"])
  expect(kinds("**foo,**bar")).toEqual(["text"])
  expect(kinds("*foo.*bar")).toEqual(["text"])
  expect(kinds("~~foo,~~bar")).toEqual(["text"])
})

test("文中の要素の位置は、文字列の添え字で数える（サロゲートペアは 2、CRLF は 2）", () => {
  const text = "😀 a\r\n\r\n**b**"
  const [p1, p2] = blocks(text)
  expect(inlines(p1!)[0]!.range).toEqual({ start: 0, end: 4 })
  expect(inlines(p2!)[0]!.range).toEqual({ start: 8, end: 13 })
  expect(at(text, inlines(p2!)[0]!.range)).toBe("**b**")
})

test("タブを挟んでも、位置は原文どおり", () => {
  const text = ">\tq *e*"
  const quote = only(text)
  if (quote.kind !== "blockquote") throw new Error(quote.kind)
  expect(at(text, inlines(quote.children[0]!)[1]!.range)).toBe("*e*")
})

test("リストは番号付きかと、項目のチェックと、項目の間を空けるかを持つ", () => {
  expect(only("- [ ] a\n- [x] b\n- c\n")).toMatchObject({
    kind: "list",
    spread: false,
    items: [{ check: "unchecked" }, { check: "checked" }, { check: "none" }],
  })
  expect(only("- a\n- b\n")).toMatchObject({ kind: "list", ordered: false })
  expect(only("- a\n- b\n")).not.toHaveProperty("start")
  expect(only("3. a\n\n4. b\n")).toMatchObject({ kind: "list", ordered: true, start: 3, spread: true })
})

test("表は見出しの行と本文の行と、列の寄せを持つ", () => {
  const table = only("| a | b | c |\n|:-|:-:|-|\n| x | y | z |\n")
  expect(table).toMatchObject({
    kind: "table",
    align: ["left", "center", "none"],
    head: [{ children: [{ value: "a" }] }, { children: [{ value: "b" }] }, { children: [{ value: "c" }] }],
    body: [[{ children: [{ value: "x" }] }, { children: [{ value: "y" }] }, { children: [{ value: "z" }] }]],
  })
})

test("コードは言語だけを持ち、言語の後ろの書き足しは落とす", () => {
  expect(only("```ts title=a\nlet a\n```\n")).toEqual({
    kind: "code",
    lang: "ts",
    value: "let a",
    runs: [{ at: 0, length: 5, range: { start: 14, end: 19 } }],
    range: { start: 0, end: 23 },
  })
  expect(only("```\nx\n```\n")).not.toHaveProperty("lang")
})

test("参照の形のリンクと画像は定義を引き、定義は返さない。定義の無い参照は文字のまま", () => {
  const text = '[r][R] ![i][R] [u]\n\n[R]: http://x.test "t"\n'
  const all = blocks(text)
  expect(all).toHaveLength(1)
  const [link, , image, rest] = inlines(all[0]!)
  expect(link).toMatchObject({ kind: "link", url: "http://x.test", title: "t", children: [{ value: "r" }] })
  expect(image).toMatchObject({ kind: "image", url: "http://x.test", alt: "i" })
  expect(rest).toMatchObject({ kind: "text", value: " [u]" })
})

test("URL だけの文もリンクになる", () => {
  expect(inlines(only("see https://x.test now"))[1]).toMatchObject({ kind: "link", url: "https://x.test" })
})

test("生の HTML は、ブロックは html で中身は文字のまま、文中は文字", () => {
  expect(only("<div>\na\n</div>\n")).toMatchObject({ kind: "html", value: "<div>\na\n</div>" })
  expect(inlines(only("a <b>c</b>"))[1]).toMatchObject({ kind: "text", value: "<b>" })
})

test("脚注は最初に参照した順に番号を振り、同じ脚注は同じ番号、参照の無い定義は落とす", () => {
  const doc = parseMarkdown("x[^b] y[^a] z[^b]\n\n[^a]: A\n[^b]: B\n[^c]: C\n")
  expect(
    inlines(doc.blocks[0]!)
      .filter(i => i.kind === "footnoteReference")
      .map(i => ("number" in i ? i.number : 0)),
  ).toEqual([1, 2, 1])
  expect(doc.footnotes.map(f => [f.number, f.children[0]!.kind === "paragraph" && inlines(f.children[0]!)[0]])).toEqual(
    [
      [1, expect.objectContaining({ value: "B" })],
      [2, expect.objectContaining({ value: "A" })],
    ],
  )
})

test("定義の無い脚注の参照は文字のまま", () => {
  const doc = parseMarkdown("x[^none]\n")
  expect(inlines(doc.blocks[0]!)).toMatchObject([{ kind: "text", value: "x[^none]" }])
  expect(doc.footnotes).toEqual([])
})

test("脚注の中の参照にも、続けて番号を振る", () => {
  const doc = parseMarkdown("x[^a]\n\n[^a]: A[^b]\n[^b]: B\n")
  expect(doc.footnotes.map(f => f.number)).toEqual([1, 2])
})

test("見出しのフラグメントは GitHub と同じ作り方で、同じフラグメントの 2 つ目からは番号を付ける", () => {
  const names = blocks("# Hello, World!\n\n## Hello, World!\n\n## 日本語 の 見出し\n").map(b =>
    b.kind === "heading" ? b.fragment : "",
  )
  expect(names).toEqual(["hello-world", "hello-world-1", "日本語-の-見出し"])
})

// 字を持つ物（文中の字・コード・コードの塊・生の HTML）の、見える字と原文の対応: [見える字, 原文] の並び
const runsIn = (text: string): [string, string][][] => {
  const out: [string, string][][] = []
  const pairs = (
    value: string,
    runs: readonly { at: number; length: number; range: { start: number; end: number } }[],
  ) => out.push(runs.map(r => [value.slice(r.at, r.at + r.length), at(text, r.range)]))
  const inline = (i: MarkdownInline) => {
    if (i.kind === "text" || i.kind === "inlineCode") pairs(i.value, i.runs)
    else if ("children" in i) i.children.forEach(inline)
  }
  const block = (b: MarkdownBlock) => {
    if (b.kind === "code" || b.kind === "html") pairs(b.value, b.runs)
    else if (b.kind === "blockquote") b.children.forEach(block)
    else if (b.kind === "list") for (const item of b.items) item.children.forEach(block)
    else if (b.kind === "table") for (const c of [...b.head, ...b.body.flat()]) c.children.forEach(inline)
    else inlines(b).forEach(inline)
  }
  blocks(text).forEach(block)
  return out
}

test("字を持つ物は、見える字と原文の対応を持つ（同じ字の続きと、エスケープ・文字参照の置き換え。間の行の頭の記号や空白は入らない）", () => {
  expect(runsIn("a\\*b &amp; &#x1F600;\n")).toEqual([
    [
      ["a", "a"],
      ["*", "\\*"],
      ["b ", "b "],
      ["&", "&amp;"],
      [" ", " "],
      ["😀", "&#x1F600;"],
    ],
  ])
  expect(runsIn("> one \n>   two\n")).toEqual([
    [
      ["one", "one"],
      ["\n", "\n"],
      ["two", "two"],
    ],
  ])
  expect(runsIn("`` ` a ``\n")).toEqual([[["` a", "` a"]]])
  expect(runsIn("`a\nb`\n")).toEqual([[["a\nb", "a\nb"]]])
  expect(runsIn("| x |\n| - |\n| `a\\|b` |\n")).toEqual([
    [["x", "x"]],
    [
      ["a", "a"],
      ["|", "\\|"],
      ["b", "b"],
    ],
  ])
  expect(runsIn("- ```\n  x\n  y\n  ```\n")).toEqual([
    [
      ["x\n", "x\n"],
      ["y", "y"],
    ],
  ])
  expect(runsIn("<div>\n> x\n</div>\n")).toEqual([[["<div>\n> x\n</div>", "<div>\n> x\n</div>"]]])
})
