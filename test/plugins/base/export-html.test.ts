// HTML の書き出し: 字の範囲の読み方と当たり、刷る物の紙の写し方（画像・枠・明暗の @media・字）、組んだ文書（タブ・CSP）、ページタブと紙の分け方
import { afterEach, expect, test } from "bun:test"
import { exportDocumentHtml, viewerScript } from "../../../web/src/plugins/base/print-preview/export-html"
import { captureOutput } from "../../../web/src/plugins/base/print-preview/export-html-capture"
import {
  codePointsOf,
  facesToCopy,
  familyOrder,
  parseUnicodeRange,
  rangesHit,
} from "../../../web/src/plugins/base/print-preview/export-html-fonts"
import { exportViewer } from "../../../web/src/plugins/base/print-preview/export-html-viewer"
import { exportTabsOf, sheetsByTab } from "../../../web/src/plugins/base/print-preview/export-tabs"

afterEach(() => {
  document.body.innerHTML = ""
  for (const s of Array.from(document.head.querySelectorAll("style"))) s.remove()
})

test("unicode-range は範囲・1 字・? の範囲を読み、無ければ全部の字（null）", () => {
  expect(parseUnicodeRange("U+0-FF, U+4E00-4FFF, U+30??, U+3042")).toEqual([
    { from: 0, to: 0xff },
    { from: 0x4e00, to: 0x4fff },
    { from: 0x3000, to: 0x30ff },
    { from: 0x3042, to: 0x3042 },
  ])
  expect(parseUnicodeRange("")).toBeNull()
})

test("字の範囲は、使う字のどれかが入るときだけ当たる", () => {
  const used = codePointsOf("あA")
  expect(rangesHit([{ from: 0x3040, to: 0x309f }], used)).toBe(true)
  expect(rangesHit([{ from: 0x4e00, to: 0x4fff }], used)).toBe(false)
  expect(rangesHit(null, used)).toBe(true)
  expect(rangesHit(null, new Set())).toBe(false)
})

// 刷る物の形の要素を置く（紙 2 枚。1 枚目に画像と style の url()、2 枚目に枠）
function drawOutput(): HTMLElement {
  const output = document.createElement("div")
  output.dataset.printOutput = "2"
  output.setAttribute("style", "--theme-paper: #fff")
  output.innerHTML = [
    '<div data-print-sheet="sheet-794x1123" data-sheet-page="p1" style="width: 794px">',
    '<img src="http://localhost/api/assets/a1" srcset="http://localhost/api/assets/a1 2x"><svg><image href="http://localhost/api/assets/a2"></image></svg>',
    '<div style="background: url(&quot;http://localhost/api/assets/a3&quot;)">あ</div><script>alert(1)</script></div>',
    '<div data-print-sheet="sheet-794x1123" data-sheet-page="p2"><iframe sandbox="allow-same-origin"></iframe></div>',
  ].join("")
  document.body.append(output)
  // 枠の中の文書（happy-dom の枠は中の文書を組まないので、組んだ文書を見せる）
  const inner = document.implementation.createHTMLDocument("")
  inner.head.innerHTML =
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><meta charset="utf-8">'
  inner.body.innerHTML = "<p>中</p>"
  const frame = output.querySelector("iframe")
  if (frame) Object.defineProperty(frame, "contentDocument", { value: inner })
  return output
}

const reader = (asked: string[]) => async (url: string) => {
  asked.push(new URL(url).pathname)
  return new Blob(["x"], { type: "image/png" })
}

test("分けて書いた字は、合成した字の範囲にも当たる", () => {
  const used = codePointsOf("한 Việt".normalize("NFD"))
  expect(rangesHit([{ from: 0xac00, to: 0xd7a3 }], used)).toBe(true)
  expect(rangesHit([{ from: 0x1ec7, to: 0x1ec7 }], used)).toBe(true)
  expect(rangesHit([{ from: 0x323, to: 0x323 }], used)).toBe(true)
})

test("紙を写すと、画像は data: に、スクリプトは外し、枠は中の文書を CSP 無しで srcdoc に入れる", async () => {
  const asked: string[] = []
  const captured = await captureOutput(drawOutput(), reader(asked), "", "")
  expect(captured.sheets.map(s => s.page)).toEqual(["p1", "p2"])
  const [first, second] = captured.sheets.map(s => s.html)
  expect(first).toContain('src="data:image/png;base64,eA=="')
  expect(first).not.toContain("srcset")
  expect(first).toContain('href="data:image/png;base64,eA=="')
  expect(first).toContain("url(&quot;data:image/png;base64,eA==&quot;)")
  expect(first).not.toContain("<script")
  expect(second).toContain("srcdoc=")
  expect(second).toContain("中")
  expect(second).not.toContain("Content-Security-Policy")
  expect(asked.sort()).toEqual(["/api/assets/a1", "/api/assets/a2", "/api/assets/a3"])
  expect(captured.worldStyle).toBe("--theme-paper: #fff")
})

test("CSP を持つ枠の中は、字のファイルのほかを読まず空にする。枠の外で読んだ物も入れない。CSP の無い枠は枠の外と同じに読む", async () => {
  const image = "http://localhost/api/assets/a1"
  const output = document.createElement("div")
  output.innerHTML = `<div data-print-sheet="s" data-sheet-page="p1"><img src="${image}"><iframe></iframe><iframe></iframe></div>`
  document.body.append(output)
  const frames = Array.from(output.querySelectorAll("iframe"))
  for (const [i, frame] of frames.entries()) {
    const inner = document.implementation.createHTMLDocument("")
    if (i === 0) inner.head.innerHTML = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'">'
    inner.body.innerHTML = [
      `<img src="${image}"><p style="background: url(${image})">中</p>`,
      '<i style="background: url(http://localhost/fonts/a.woff2)"></i><b style="background: url(data:image/png;base64,QUJD)"></b>',
    ].join("")
    Object.defineProperty(frame, "contentDocument", { value: inner })
  }
  const asked: string[] = []
  const captured = await captureOutput(output, reader(asked), "http://localhost/fonts/page-fonts.css", "")
  const copy = document.createElement("div")
  copy.innerHTML = captured.sheets[0]?.html ?? ""
  const read = "data:image/png;base64,eA=="
  expect(copy.querySelector("img")?.getAttribute("src")).toBe(read)
  const [closed = "", open = ""] = Array.from(copy.querySelectorAll("iframe")).map(f => f.getAttribute("srcdoc") ?? "")
  const count = (html: string) => html.split(read).length - 1
  expect(closed).toContain('<img src="">')
  expect(count(closed)).toBe(1) // 字のファイルだけ
  expect(count(open)).toBe(3)
  for (const html of [closed, open]) expect(html).toContain("data:image/png;base64,QUJD")
  expect(asked.sort()).toEqual(["/api/assets/a1", "/fonts/a.woff2"])
})

test("見た目の明暗の @media は今当たる物だけ中身を残し、印刷の @media は残す。字は使う字の範囲の物だけ入れる", async () => {
  const style = document.createElement("style")
  style.textContent = [
    ".a { color: blue }",
    "@media (prefers-color-scheme: dark) { .a { color: white } }",
    "@media (prefers-color-scheme: light) { .a { color: black } }",
    "@media print { .a { color: gray } }",
    "@font-face { font-family: X; src: url(http://localhost/kana.woff2) format('woff2'); unicode-range: U+3040-309F }",
    "@font-face { font-family: X; src: url(http://localhost/kanji.woff2) format('woff2'); unicode-range: U+4E00-4FFF }",
  ].join("\n")
  document.head.append(style)
  const asked: string[] = []
  const output = document.createElement("div")
  output.innerHTML = '<div data-print-sheet="s" data-sheet-page="p1">あ</div>'
  document.body.append(output)
  const captured = await captureOutput(output, reader(asked), "", "")
  const dark = window.matchMedia("(prefers-color-scheme: dark)").matches
  expect(captured.css).toContain(dark ? "color: white" : "color: black")
  expect(captured.css).not.toContain(dark ? "color: black" : "color: white")
  expect(captured.css).not.toContain("prefers-color-scheme")
  expect(captured.css).toContain("@media print")
  expect(captured.fonts).toContain("data:image/png;base64,eA==")
  expect(captured.fonts).toMatch(/u\+3040-309f/i)
  expect(captured.fonts).not.toMatch(/u\+4e00/i)
  expect(asked).toEqual(["/kana.woff2"])
})

test("字体の並びに入る字体は、字ごとに並びの最初の受け持つ字体の @font-face だけを入れ、並びに無い字体は字に当たる物を入れる", () => {
  const face = (family: string, from: number, to: number, weight = "400") => ({
    family,
    weight,
    style: "normal",
    ranges: [{ from, to }],
  })
  const faces = [
    face("Noto Sans JP", 0x3040, 0x30ff), // 0: かな
    face("Noto Sans JP", 0x4e00, 0x4fff), // 1: 漢字
    face("Noto Sans KR", 0xac00, 0xd7a3), // 2: ハングル
    face("Noto Sans KR", 0x4e00, 0x4fff), // 3: 漢字（KR にもある）
    face("Noto Sans KR", 0x3040, 0x30ff, "700"), // 4: 太字のかな（太字の JP は無い）
    face("Other", 0x4e00, 0x4fff), // 5: 並びに無い字体
  ]
  const used = codePointsOf("あ一가")
  const jpFirst = familyOrder('"Noto Sans JP", "Noto Sans KR", sans-serif')
  expect(facesToCopy(faces, used, jpFirst)).toEqual([true, true, true, false, true, true])
  const krFirst = familyOrder("'Noto Sans KR', 'Noto Sans JP', sans-serif")
  expect(facesToCopy(faces, used, krFirst)).toEqual([true, false, true, true, true, true])
})

test("組んだ文書は、外を読まない CSP にスクリプトのハッシュを入れ、タブが 2 つ以上のときだけタブを出す", () => {
  const base = {
    title: "ブック <1>",
    lang: "ja",
    htmlAttributes: [["data-skin", "a"]] as const,
    css: ".s { color: red }",
    fonts: "",
    worldStyle: "--theme-paper: #fff",
    flow: "column" as const,
    labels: { zoomOut: "縮小", zoomIn: "拡大", fitWidth: "幅に合わせる", fitAll: "全体", tabs: "ページ" },
    script: viewerScript(exportViewer),
    scriptHash: "HASH",
  }
  const two = exportDocumentHtml({
    ...base,
    tabs: [
      { title: "概要", sheets: ["<div>1</div>"] },
      { title: "手順", sheets: ["<div>2</div>"] },
    ],
  })
  expect(two).toContain("script-src 'sha256-HASH'")
  expect(two).toContain("default-src 'none'")
  expect(two).toContain("<title>ブック &lt;1&gt;</title>")
  expect(two).toContain('data-skin="a"')
  expect(two).toContain('role="tab" data-tab="1">手順</button>')
  expect(two).toContain('<section class="mz-tab mz-flow-column" data-tab="1" hidden>')
  const one = exportDocumentHtml({ ...base, tabs: [{ title: "概要", sheets: ["<div>1</div>"] }] })
  expect(one).not.toContain('class="mz-tabs"')
  // 窓の html の言語と字体の並びは写さず、ほかの style は写す
  const html = (htmlAttributes: readonly (readonly [string, string])[]) =>
    /<html[^>]*>/.exec(exportDocumentHtml({ ...base, htmlAttributes, tabs: [{ title: "概要", sheets: [] }] }))?.[0] ??
    ""
  expect(html([["style", '--page-font: "Noto Sans KR", sans-serif;']])).not.toContain("style=")
  const kept = html([
    ["style", '--page-font: "Noto Sans KR"; --skin-lang-font: "A"'],
    ["lang", "ko"],
  ])
  expect(kept).toContain("--skin-lang-font")
  expect(kept).not.toContain("--page-font")
  expect(kept).toContain('lang="ja"')
})

const binder = (id: string, title: string, pages: string[]) =>
  ({ kind: "binder", id, title, lineup: pages.map(p => ({ kind: "page", id: p, title: p })) }) as never
const page = (id: string, title: string) => ({ kind: "page", id, title }) as never

test("ページタブは並べるエントリ 1 つに 1 つで、バインダは中のページをまとめて 1 つ", () => {
  expect(exportTabsOf({ lineup: [page("p1", "概要"), binder("b1", "手順", ["p2", "p3"])] })).toEqual([
    { title: "概要", pages: ["p1"] },
    { title: "手順", pages: ["p2", "p3"] },
  ])
})

test("紙は並びの順にタブへ分け、紙を落とさず、紙の無いタブは出さない", () => {
  const tabs = [
    { title: "A", pages: ["p1"] },
    { title: "空", pages: ["p9"] },
    { title: "B", pages: ["p2", "p1"] },
  ]
  // 同じページ p1 が A と B にあり、ページの無い紙（""）は今のタブに入る
  const sheets = ["p1", "p1", "", "p2", "p1"].map((p, i) => ({ page: p, html: `${i}` }))
  expect(sheetsByTab(tabs, sheets)).toEqual([
    { title: "A", sheets: ["0", "1", "2"] },
    { title: "B", sheets: ["3", "4"] },
  ])
  // タブが無ければ紙を落とすので投げる
  expect(() => sheetsByTab([], sheets)).toThrow()
})
