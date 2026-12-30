// HTML の原文を読む（base/html/parse.ts）: 字ごとの原文の位置・描かない物を落とす・名前空間
import { expect, test } from "bun:test"
import { type HtmlElement, type HtmlNode, parseHtml, visibleTextOf } from "../../../web/src/plugins/base/html/parse"

const names = (nodes: readonly HtmlNode[]): string[] =>
  nodes.flatMap(n => (n.kind === "element" ? [n.name, ...names(n.children)] : []))

test("字ごとの原文の位置: 実体参照の字は参照の頭、ほかは原文の同じ字", () => {
  const src = "<p>a &amp; b&lt;c</p>"
  const { text, at } = visibleTextOf(parseHtml(src))
  expect(text).toBe("a & b<c")
  expect(at.map(i => src[i])).toEqual(["a", " ", "&", " ", "b", "&", "c"])
  expect(at[2]).toBe(src.indexOf("&amp;"))
})

test("数の参照と、; の無い古い参照も、続く字の位置がずれない", () => {
  const src = "<p>&#x41;&#66;&ampx</p>"
  const { text, at } = visibleTextOf(parseHtml(src))
  expect(text).toBe("AB&x")
  expect(at).toEqual([3, 9, 14, 18])
})

test("表の外へ追い出される字も、原文の位置を持つ", () => {
  const src = "<table><tr>out<td>x</td></tr></table>"
  const { text, at } = visibleTextOf(parseHtml(src))
  expect(text).toBe("outx")
  expect(at.map(i => src[i]).join("")).toBe("outx")
})

test("スクリプト・読み込む要素・イベントと javascript: の行き先は落とし、style と SVG は残す", () => {
  const doc = parseHtml(
    `<head><meta http-equiv="refresh" content="0"><style>p{}</style><script>x()</script></head>` +
      `<body onload="x()"><a href="javascript:x()" onclick="x()">a</a><a href="https://e.example/">b</a>` +
      `<iframe src="/"></iframe><img src="data:image/png;base64,AA" srcset="x 2x"><svg><script>x()</script><text>t</text></svg></body>`,
  )
  expect(names(doc.head)).toEqual(["style"])
  expect(doc.bodyAttributes).toEqual([])
  expect(names(doc.body)).toEqual(["a", "a", "img", "svg", "text"])
  const [js, web, img, svg] = doc.body as HtmlElement[]
  expect(js?.attributes).toEqual([])
  expect(web?.attributes).toEqual([{ name: "href", value: "https://e.example/" }])
  expect(img?.attributes).toEqual([{ name: "src", value: "data:image/png;base64,AA" }])
  expect(svg?.namespace).toBe("svg")
})

test("途中や頭にタブ・改行を挟んだスクリプトの行き先も落とし、ふつうの行き先は書いたまま残す", () => {
  const hrefs = (value: string) =>
    (parseHtml(`<a href="${value}">a</a>`).body as HtmlElement[]).flatMap(a => a.attributes.map(at => at.value))
  for (const value of ["java&#9;script:x()", "java&#10;script:x()", "j&#13;avascript:x()", " &#1;java\tscript:x()"])
    expect([value, hrefs(value)]).toEqual([value, []])
  expect(hrefs("data:text/&#10;html,x")).toEqual([])
  expect(hrefs("https://e.example/a&#9;b")).toEqual(["https://e.example/a\tb"])
})

test("見える字に head と style の中は入らない", () => {
  expect(visibleTextOf(parseHtml("<title>T</title><style>p{}</style><p>本文</p>")).text).toBe("本文")
})
